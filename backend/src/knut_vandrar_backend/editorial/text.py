"""Read and update a single field across explicitly supplied editions."""

from typing import Any, Literal
from uuid import UUID

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from knut_vandrar_backend.editorial.schemas import TranslationMode
from knut_vandrar_backend.hikes.editing import update_hike_source
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import HikeAchievement, HikingLocation
from knut_vandrar_backend.models.location_photo import LocationPhoto
from knut_vandrar_backend.models.photo import Photo
from knut_vandrar_backend.translations.configuration import policy_for
from knut_vandrar_backend.translations.content import set_source
from knut_vandrar_backend.translations.editing import (
    SectionTranslationChange,
    apply_translations,
    prepare_translations,
)
from knut_vandrar_backend.translations.fields import (
    FIELDS,
    SOURCE,
    TARGETS,
    TargetLocale,
    TextField,
    present,
)
from knut_vandrar_backend.translations.lifecycle import ArticleSource, normalize_text, read_unit

Locale = Literal["cs", "en", "sv"]
HikeField = Literal[
    "title", "hiking_locality", "tagline", "summary_markdown", "description_markdown"
]


class TextChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    values: dict[Locale, str | None] = Field(min_length=1)
    article_source: dict[TargetLocale, ArticleSource] = Field(default_factory=dict)
    confirm_removal: dict[TargetLocale, UUID] = Field(default_factory=dict)


def translation_mode(db: Session, field: TextField) -> TranslationMode:
    if policy_for(db, field).configuration_id is None:
        return "manual"

    return "automatic"


def text_item(
    db: Session, kind: str, owner_id: UUID, name: str, *, inherited_from: UUID | None = None
) -> dict[str, Any]:
    field = FIELDS[f"{kind}.{name}"]
    targets = {}
    values = {}
    for locale in TARGETS:
        if inherited_from:
            unit = read_unit(db, FIELDS[f"photo.{name}"], inherited_from, locale)
        else:
            unit = read_unit(db, field, owner_id, locale)
        values[SOURCE] = unit.source
        values[locale] = unit.target
        targets[locale] = dict(
            current=unit.current,
            source_review_required=unit.source_review_required,
            retranslation_requested=unit.retranslation_requested,
            revision=unit.revision,
            source_revision=unit.source_revision,
            protected=unit.protected,
            approved=unit.approved,
            article_source=unit.article_source,
        )

    return dict(
        id=owner_id,
        configuration=translation_mode(db, field),
        field=name,
        values=values,
        targets=targets,
    )


def change_text(
    db: Session,
    kind: str,
    owner: Hike | HikeAchievement | Photo | HikingLocation | LocationPhoto,
    name: str,
    body: TextChange,
) -> UUID:
    field = FIELDS[f"{kind}.{name}"]
    if (body.values.keys() & set(TARGETS) or body.confirm_removal) and policy_for(
        db, field, lock=True
    ).configuration_id is not None:
        raise HTTPException(403, "Automatic translations are read-only.")
    if body.article_source and (
        field.key != "hike.description_markdown"
        or not body.article_source.keys() <= body.values.keys()
    ):
        raise HTTPException(422, "Supply article origin only for a supplied article translation.")
    changes_source = "cs" in body.values
    source = None
    if changes_source:
        source = normalize_text(field, body.values["cs"])
    clears_source = changes_source and not present(source)
    if clears_source and field.identity_required:
        raise HTTPException(422, "This Czech identity field requires a value.")
    changes = []
    removals: dict[str, UUID] = {}
    for locale in TARGETS:
        unit = read_unit(db, field, owner.id, locale)
        if clears_source:
            if locale not in body.values and present(unit.target):
                raise HTTPException(
                    422, f"Include a null {locale.upper()} value to clear it with Czech."
                )
            if present(normalize_text(field, body.values.get(locale))):
                raise HTTPException(422, "A translation cannot be retained when clearing Czech.")
        acknowledged = body.confirm_removal.get(locale)
        if acknowledged:
            if acknowledged != unit.revision:
                raise HTTPException(412, "The protected translation changed.")
            removals[locale] = acknowledged
        if locale in body.values:
            changes.append(
                SectionTranslationChange(
                    field_type=field.key,
                    locale=locale,
                    source_revision=unit.source_revision,
                    source_fingerprint=unit.source_fingerprint,
                    target_revision=unit.revision,
                    text=body.values[locale],
                    article_source=body.article_source.get(locale),
                    confirm_protected_removal=bool(acknowledged),
                )
            )
    prepared = prepare_translations(db, owner.id, changes, kind)
    if changes_source:
        if isinstance(owner, Hike):
            values = {name: source}
            if name == "summary_markdown" and source is None:
                values[name] = ""
            if not any(row.locale_code == SOURCE for row in owner.translations):
                if name != "title":
                    raise HTTPException(422, "Set the Czech hike title before other source fields.")
                values["summary_markdown"] = ""
            update_hike_source(db, owner, values, {field.key: removals})
        else:
            set_source(db, kind, owner, {name: source}, {field.key: removals})
    apply_translations(db, owner.id, prepared)

    return owner.id
