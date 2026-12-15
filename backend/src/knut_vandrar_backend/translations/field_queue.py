"""Explicit model submissions and per-field active-job deduplication."""

from collections.abc import Mapping
from datetime import UTC, date, datetime
from typing import cast
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.models.translation import TranslationConfiguration, TranslationJob
from knut_vandrar_backend.translations import model_catalog
from knut_vandrar_backend.translations.configuration import (
    configuration_fingerprint,
    policy_for,
    request_configuration,
)
from knut_vandrar_backend.translations.editorial import editorial_items
from knut_vandrar_backend.translations.fields import FIELDS, SOURCE, STORES, TargetLocale, TextField
from knut_vandrar_backend.translations.lifecycle import (
    UNRESOLVED_OUTCOMES,
    Unit,
    active_unit,
    lock_owner,
    read_unit,
)


def eligible(unit: Unit) -> bool:
    return bool(
        unit.source_fingerprint
        and not unit.protected
        and not unit.source_review_required
        and (not unit.current or unit.retranslation_requested)
    )


class WorkloadExpanded(ValueError):
    def __init__(self, count: int):
        super().__init__(f"Confirm the revised workload of {count} translations before submitting.")
        self.count = count


def enqueue(
    db: Session,
    field: TextField,
    owner_id: UUID,
    locale: TargetLocale,
    model: str,
    *,
    retry_of: UUID | None = None,
    submission_id: UUID | None = None,
    owner_locked: bool = False,
    inventory: Mapping[str, date | None] | None = None,
) -> bool:
    if not owner_locked and lock_owner(db, field, owner_id) is None:
        return False

    unit = read_unit(db, field, owner_id, locale)
    if not eligible(unit):
        return False

    policy = policy_for(db, field, lock=True)
    if policy.configuration_id is None:
        return False

    configuration = db.get(
        TranslationConfiguration,
        policy.configuration_id,
        populate_existing=True,
        with_for_update={"read": True},
    )
    if configuration is None or configuration.model != model:
        return False
    if inventory is not None:
        model_catalog.require_model(model, inventory, configuration.reasoning_effort)
    if active_unit(db, unit):
        return False

    previous = select(TranslationJob.id).where(
        TranslationJob.field_type == field.key,
        TranslationJob.entity_id == owner_id,
        TranslationJob.target_locale == locale,
    )
    unresolved = previous.where(
        TranslationJob.source_fingerprint == unit.source_fingerprint,
        TranslationJob.target_content_token.is_not_distinct_from(unit.content_revision),
        TranslationJob.provider_outcome.in_(UNRESOLVED_OUTCOMES),
    )
    if retry_of is not None:
        previous = previous.where(TranslationJob.retry_of == retry_of)
        if db.scalar(unresolved.where(TranslationJob.provider_outcome == "pending").limit(1)):
            return False
    else:
        previous = unresolved
    if db.scalar(previous.limit(1)) is not None:
        return False

    snapshot = request_configuration(configuration, locale)
    if retry_of:
        reason = "explicit_retry"
    else:
        reason = "explicit_request"

    db.add(
        TranslationJob(
            field_type=field.key,
            entity_type=field.owner,
            entity_id=owner_id,
            target_locale=locale,
            source_locale=SOURCE,
            source_token=unit.source_revision,
            source_fingerprint=unit.source_fingerprint,
            target_token=unit.revision,
            target_content_token=unit.content_revision,
            reason=reason,
            profile_fingerprint=configuration_fingerprint(snapshot),
            configuration=snapshot,
            configuration_id=configuration.id,
            submission_id=submission_id or uuid4(),
            created_at=datetime.now(UTC),
            model=model,
            retry_of=retry_of,
            status="queued",
        )
    )
    db.flush()

    return True


def enqueue_model(db: Session, model: str, authorized_count: int) -> tuple[int, int]:
    inventory, _ = model_catalog.model_inventory()
    model_catalog.require_model(model, inventory)
    items = editorial_items(db.get_bind().dialect.name)
    query = select(items).where(items.c.queue == "ai", items.c.model == model)
    rows = db.execute(query).all()
    if len(rows) > authorized_count:
        raise WorkloadExpanded(len(rows))

    def owner_order(field_key: str, owner_id: UUID) -> tuple[bool, str, UUID]:
        store = STORES[FIELDS[field_key].owner]

        return (
            store.entity != "hike" or store.identity_store is not None,
            store.owner.__tablename__,
            owner_id,
        )

    # Acquire owner locks in the same table/identity order for every model, with parent hikes first.
    owners = {owner_order(row.field_type, row.owner_id): row.field_type for row in rows}
    available = {
        key for key in sorted(owners) if lock_owner(db, FIELDS[owners[key]], key[2]) is not None
    }
    submission_id = uuid4()
    queued = skipped = 0
    for row in sorted(rows, key=lambda row: (row.field_type, row.owner_id, row.locale)):
        if owner_order(row.field_type, row.owner_id) in available and enqueue(
            db,
            FIELDS[row.field_type],
            row.owner_id,
            cast(TargetLocale, row.locale),
            model,
            submission_id=submission_id,
            owner_locked=True,
            inventory=inventory,
        ):
            queued += 1
        else:
            skipped += 1

    return queued, skipped
