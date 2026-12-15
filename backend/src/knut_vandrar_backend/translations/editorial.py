"""Project mutually exclusive editorial queues directly from field state."""

from typing import Any, Literal

from sqlalchemy import String, and_, case, func, literal, or_, select, union_all
from sqlalchemy.orm import aliased
from sqlalchemy.sql.selectable import Subquery

from knut_vandrar_backend.models.reference import Language
from knut_vandrar_backend.models.translation import (
    FieldTranslation,
    TranslationConfiguration,
    TranslationFieldPolicy,
    TranslationJob,
)
from knut_vandrar_backend.translations.fields import FIELDS, SOURCE, STORES, TARGETS, has_text
from knut_vandrar_backend.translations.lifecycle import ACTIVE, UNRESOLVED_OUTCOMES

Queue = Literal["ai", "manual", "review"]


def hash_column(column: Any, dialect: str) -> Any:
    if dialect == "sqlite":
        return func.field_fingerprint(column)
    return func.encode(func.sha256(func.convert_to(column, "UTF8")), "hex")


def editorial_items(dialect: str) -> Subquery:
    projections = []
    for field in FIELDS.values():
        store = STORES[field.owner]
        source = aliased(store.row)
        target = aliased(store.row)
        owner_id = getattr(source, store.owner_key)
        value = getattr(source, field.name)
        target_value = getattr(target, field.name)
        missing = or_(target_value.is_(None), ~has_text(target_value, dialect))
        needs_translation = or_(
            missing,
            FieldTranslation.source_fingerprint.is_distinct_from(hash_column(value, dialect)),
            FieldTranslation.retranslation_requested.is_(True),
            FieldTranslation.source_review_required.is_(True),
        )
        protected = func.coalesce(FieldTranslation.protected, False) & ~missing
        approved = func.coalesce(FieldTranslation.approved, False)
        active = (
            select(TranslationJob.id)
            .where(
                TranslationJob.field_type == field.key,
                TranslationJob.entity_id == owner_id,
                TranslationJob.target_locale == Language.code,
                TranslationJob.status.in_(ACTIVE),
            )
            .exists()
        )
        uncertain = (
            select(TranslationJob.id)
            .where(
                TranslationJob.field_type == field.key,
                TranslationJob.entity_id == owner_id,
                TranslationJob.target_locale == Language.code,
                TranslationJob.provider_outcome.in_(UNRESOLVED_OUTCOMES),
                TranslationJob.source_fingerprint == hash_column(value, dialect),
                TranslationJob.target_content_token.is_not_distinct_from(
                    FieldTranslation.content_revision
                ),
            )
            .exists()
        )
        manual = TranslationFieldPolicy.configuration_id.is_(
            None
        ) | FieldTranslation.source_review_required.is_(True)
        queue = case(
            (and_(needs_translation, or_(manual, protected)), "manual"),
            (and_(needs_translation, ~manual, ~active, ~uncertain), "ai"),
            (and_(~needs_translation, ~approved), "review"),
            else_=None,
        )
        projections.append(
            select(
                literal(field.key, String).label("field_type"),
                owner_id.label("owner_id"),
                Language.code.label("locale"),
                queue.label("queue"),
                TranslationConfiguration.model,
            )
            .select_from(source)
            .join(Language, and_(Language.code.in_(TARGETS), Language.enabled))
            .join(TranslationFieldPolicy, TranslationFieldPolicy.field_type == field.key)
            .outerjoin(
                TranslationConfiguration,
                TranslationConfiguration.id == TranslationFieldPolicy.configuration_id,
            )
            .outerjoin(
                target,
                and_(
                    getattr(target, store.owner_key) == owner_id,
                    target.locale_code == Language.code,
                ),
            )
            .outerjoin(
                FieldTranslation,
                and_(
                    FieldTranslation.field_type == field.key,
                    FieldTranslation.owner_id == owner_id,
                    FieldTranslation.target_locale == Language.code,
                ),
            )
            .where(source.locale_code == SOURCE, has_text(value, dialect))
        )

    return union_all(*projections).subquery("editorial_items")


def editorial_instances(items: Subquery) -> Subquery:
    """Group human work by field within each queue, retaining one locale to open."""
    return (
        select(
            items.c.queue,
            items.c.field_type,
            items.c.owner_id,
            func.min(items.c.locale).label("locale"),
        )
        .where(items.c.queue.in_(("manual", "review")))
        .group_by(items.c.queue, items.c.field_type, items.c.owner_id)
        .subquery("editorial_instances")
    )
