"""Conditional editorial translation writes inside the owning content transaction."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from uuid import UUID

from pydantic import BaseModel, ConfigDict
from sqlalchemy.orm import Session

from knut_vandrar_backend.translations.errors import InvalidTranslation, TranslationConflict
from knut_vandrar_backend.translations.fields import (
    FIELDS,
    STORES,
    TargetLocale,
    TextField,
    present,
)
from knut_vandrar_backend.translations.lifecycle import (
    Action,
    ArticleSource,
    Unit,
    apply_action,
    normalize_text,
    read_unit,
    write_target,
)


class SectionTranslationChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    field_type: str
    locale: TargetLocale
    source_revision: UUID | None
    source_fingerprint: str | None
    target_revision: UUID | None
    text: str | None
    confirm_protected_removal: bool = False
    article_source: ArticleSource | None = None


class FieldTranslationWrite(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Action
    source_fingerprint: str
    source_revision: UUID | None
    target_revision: UUID | None
    text: str | None = None
    confirm_protected_removal: bool = False
    article_source: ArticleSource | None = None


@dataclass(frozen=True)
class PreparedTranslation:
    field: TextField
    locale: TargetLocale
    text: str | None
    source_fingerprint: str | None
    article_source: ArticleSource | None


def section_field(key: str, kinds: Sequence[str]) -> TextField:
    field = FIELDS.get(key)
    if field is None or field.owner not in kinds:
        raise InvalidTranslation("Translation field is outside this editor")

    return field


def acknowledge_creation(
    db: Session, owner_id: UUID, changes: Sequence[SectionTranslationChange], kind: str
) -> list[Unit]:
    units = []
    for change in changes:
        field = section_field(change.field_type, (kind,))
        unit = read_unit(db, field, owner_id, change.locale)
        expected = normalize_text(field, change.text)
        if expected != unit.target and (present(expected) or present(unit.target)):
            raise TranslationConflict(
                "This creation request already saved different translations. Reopen the saved record."
            )
        units.append(unit)

    return units


def prepare_translations(
    db: Session, owner_id: UUID, changes: Sequence[SectionTranslationChange], *kinds: str
) -> list[PreparedTranslation]:
    """Lock fields and validate every saved context before changing the Czech source."""
    prepared: dict[tuple[str, TargetLocale], PreparedTranslation] = {}
    for change in changes:
        field = section_field(change.field_type, kinds)
        key = field.key, change.locale
        if key in prepared:
            raise InvalidTranslation("Each translation can appear only once per save")
        db.get(STORES[field.owner].owner, owner_id, with_for_update=True)
        unit = read_unit(db, field, owner_id, change.locale)
        unit.require_context(
            change.source_revision, change.source_fingerprint, change.target_revision
        )
        value = normalize_text(field, change.text)
        if unit.protected and not present(value) and not change.confirm_protected_removal:
            raise TranslationConflict(
                {"code": "protected_target_removal", "field": field.key, "locale": unit.locale}
            )
        prepared[key] = PreparedTranslation(
            field, change.locale, value, unit.source_fingerprint, change.article_source
        )

    return list(prepared.values())


def apply_translations(
    db: Session, owner_id: UUID, prepared: Sequence[PreparedTranslation]
) -> list[Unit]:
    # Autoflush is disabled. Read source text and revision after the content write.
    db.flush()
    units = []
    for change in prepared:
        unit = read_unit(db, change.field, owner_id, change.locale)
        if present(unit.source) or present(change.text):
            rebase = (
                change.text == unit.target and unit.source_fingerprint != change.source_fingerprint
            )
            apply_action(
                db,
                unit,
                "save",
                change.text,
                rebase_source=rebase,
                article_source=change.article_source,
            )
        elif present(unit.target):
            # Legacy targets can exist without a Czech source. Preparation checked removal.
            write_target(db, unit, change.text, action="manual")
        units.append(read_unit(db, change.field, owner_id, change.locale))

    return units


def apply_field_changes(
    db: Session,
    field: TextField,
    owner_id: UUID,
    changes: Mapping[TargetLocale, FieldTranslationWrite],
) -> None:
    """Apply a standalone editorial action to one or more locales under the owner lock."""
    units = [
        (read_unit(db, field, owner_id, locale), payload) for locale, payload in changes.items()
    ]
    for unit, payload in units:
        unit.require_context(
            payload.source_revision, payload.source_fingerprint, payload.target_revision
        )
        if (
            payload.action == "save"
            and not present(normalize_text(field, payload.text))
            and unit.protected
            and not payload.confirm_protected_removal
        ):
            raise TranslationConflict({"code": "protected_translation_removal", "field": field.key})
    for unit, payload in units:
        apply_action(db, unit, payload.action, payload.text, article_source=payload.article_source)
    db.flush()
