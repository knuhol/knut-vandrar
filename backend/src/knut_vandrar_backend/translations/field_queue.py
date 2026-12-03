"""Explicit model submissions and per-field active-job deduplication."""

from typing import cast
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.models.translation import TranslationConfiguration, TranslationJob
from knut_vandrar_backend.translations.configuration import (
    configuration_fingerprint,
    policy_for,
    request_configuration,
)
from knut_vandrar_backend.translations.editorial import editorial_items
from knut_vandrar_backend.translations.fields import FIELDS, TargetLocale, TextField
from knut_vandrar_backend.translations.lifecycle import ACTIVE, Unit, lock_owner, read_unit


def eligible(unit: Unit) -> bool:
    return bool(unit.source_fingerprint and not unit.protected and not unit.current)


def enqueue(
    db: Session,
    field: TextField,
    owner_id: UUID,
    locale: TargetLocale,
    model: str,
    *,
    retry_of: UUID | None = None,
) -> bool:
    if lock_owner(db, field, owner_id) is None:
        return False
    unit = read_unit(db, field, owner_id, locale)
    if not eligible(unit):
        return False
    policy = policy_for(db, field, lock=True)
    if policy.configuration_id is None:
        return False
    configuration = db.get(
        TranslationConfiguration, policy.configuration_id, populate_existing=True
    )
    if configuration is None or configuration.model != model:
        return False
    if db.scalar(
        select(TranslationJob.id).where(
            TranslationJob.field_type == field.key,
            TranslationJob.entity_id == owner_id,
            TranslationJob.target_locale == locale,
            TranslationJob.status.in_(ACTIVE),
        )
    ):
        return False
    snapshot = request_configuration(configuration, locale)
    db.add(
        TranslationJob(
            field_type=field.key,
            entity_type=field.owner,
            entity_id=owner_id,
            target_locale=locale,
            source_token=unit.source_revision,
            source_fingerprint=unit.source_fingerprint,
            target_token=unit.revision,
            reason="explicit_retry" if retry_of else "explicit_request",
            profile_fingerprint=configuration_fingerprint(snapshot),
            configuration=snapshot,
            model=model,
            retry_of=retry_of,
            status="queued",
        )
    )
    db.flush()
    return True


def enqueue_model(db: Session, model: str) -> tuple[int, int]:
    items = editorial_items(db.get_bind().dialect.name)
    query = (
        select(items)
        .where(items.c.queue == "ai", items.c.model == model)
        .order_by(
            items.c.field_type,
            items.c.owner_id,
            items.c.locale,
        )
    )
    # SQL filters to the confirmed model. Revalidate under each owner lock.
    queued = skipped = 0
    for row in db.execute(query.execution_options(yield_per=100)):
        if enqueue(db, FIELDS[row.field_type], row.owner_id, cast(TargetLocale, row.locale), model):
            queued += 1
        else:
            skipped += 1
    return queued, skipped
