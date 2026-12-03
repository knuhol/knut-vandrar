"""Field policies for localized public values and publication eligibility."""

from types import SimpleNamespace
from typing import Any
from uuid import UUID

from sqlalchemy import ColumnElement, and_, false, or_, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.location import LocationRegion
from knut_vandrar_backend.models.translation import TranslationFieldPolicy
from knut_vandrar_backend.translations.editorial import has_text
from knut_vandrar_backend.translations.fields import (
    FIELDS_BY_OWNER,
    SOURCE,
    STORES,
    TextField,
    present,
)


def policies(db: Session) -> dict[str, str]:
    cached = db.info.get("translation_missing_policies")
    if cached is None:
        cached = {
            key: missing
            for key, missing in db.execute(
                select(TranslationFieldPolicy.field_type, TranslationFieldPolicy.missing)
            )
        }
        db.info["translation_missing_policies"] = cached
    return cached


def project_row(kind: str, source: Any, target: Any, locale: str, rules: dict[str, str]) -> Any:
    if locale == SOURCE:
        return (
            source
            if source is not None
            else SimpleNamespace(**{field.name: field.empty for field in FIELDS_BY_OWNER[kind]})
        )
    values = {}
    for field in FIELDS_BY_OWNER[kind]:
        english = getattr(source, field.name, None)
        translation = getattr(target, field.name, None)
        if present(english) and present(translation):
            value = translation
        elif present(english) and rules[field.key] == "fallback":
            value = english
        else:
            value = field.empty
        values[field.name] = value
    return SimpleNamespace(**values)


def localized_content(
    db: Session, kind: str, entity_id: UUID, locale: str
) -> tuple[Any, dict[str, Any]]:
    store = STORES[kind]
    source = store.read(db, entity_id, SOURCE)
    target = store.read(db, entity_id, locale) if locale != SOURCE else None
    text = project_row(kind, source, target, locale, policies(db))
    selected = target or source
    metadata = {
        "locale": selected.locale_code if selected else SOURCE,
    }
    return text, metadata


def missing_sql(db: Session, field: TextField, locale: str, owner: Any) -> ColumnElement[bool]:
    store = STORES[field.owner]
    source = store.row.__table__.alias()
    target = store.row.__table__.alias()
    dialect = db.get_bind().dialect.name
    shared_owner = getattr(source.c, store.owner_key)
    target_exists = (
        select(1)
        .select_from(target)
        .where(
            getattr(target.c, store.owner_key) == shared_owner,
            target.c.locale_code == locale,
            has_text(getattr(target.c, field.name), dialect),
        )
        .correlate(source)
        .exists()
    )
    return (
        select(1)
        .select_from(source)
        .where(
            owner(shared_owner),
            source.c.locale_code == SOURCE,
            has_text(getattr(source.c, field.name), dialect),
            ~target_exists,
        )
        .correlate_except(source)
        .exists()
    )


def missing_for_owner(db: Session, kind: str, owner_id: Any, locale: str) -> ColumnElement[bool]:
    if locale == SOURCE:
        return false()
    rules = policies(db)
    return or_(
        false(),
        *(
            missing_sql(db, field, locale, lambda key: key == owner_id)
            for field in FIELDS_BY_OWNER[kind]
            if rules[field.key] == "required"
        ),
    )


def hike_blockers(
    db: Session, locale: str, hike_id: Any, location_id: Any
) -> dict[str, ColumnElement[bool]]:
    if locale == SOURCE:
        return {}
    rules = policies(db)
    checks = {}

    def belongs_to_hike(kind: str, key: Any) -> Any:
        match kind:
            case "hike" | "hike_geographic_label":
                return key == hike_id
            case "location":
                return key == location_id
            case "region":
                link = LocationRegion.__table__
                return key.in_(
                    select(link.c.region_id)
                    .where(link.c.location_id == location_id)
                    .correlate(Hike.__table__)
                )
            case _:
                child = STORES[kind].owner.__table__
                return key.in_(
                    select(child.c.id).where(child.c.hike_id == hike_id).correlate(Hike.__table__)
                )

    for kind, fields in FIELDS_BY_OWNER.items():
        for field in fields:
            if rules[field.key] == "required":
                checks[field.key] = missing_sql(
                    db, field, locale, lambda key, owner_kind=kind: belongs_to_hike(owner_kind, key)
                )
    return checks


def available_hike_locale(db: Session, locale: str, hike: Hike) -> bool:
    checks = hike_blockers(db, locale, hike.id, hike.location_id)
    return not checks or not db.scalar(select(or_(*checks.values())))


def publication_translation_blockers(db: Session, hike: Hike) -> dict[str, list[str]]:
    from knut_vandrar_backend.translations.fields import TARGETS

    blockers: dict[str, list[str]] = {}
    for locale in TARGETS:
        checks = hike_blockers(db, locale, hike.id, hike.location_id)
        if checks:
            row = (
                db.execute(select(*(check.label(key) for key, check in checks.items())))
                .mappings()
                .one()
            )
            missing = [key for key, value in row.items() if value]
            if missing:
                blockers[locale] = missing
    return blockers


def hike_locale_row_condition(db: Session, locale: str) -> ColumnElement[bool]:
    if locale == SOURCE:
        return HikeTranslation.locale_code == SOURCE
    available = (
        select(HikeTranslation.hike_id).where(HikeTranslation.locale_code == locale).correlate(None)
    )
    missing = hike_blockers(db, locale, Hike.id, Hike.location_id)
    locale_matches = or_(
        HikeTranslation.locale_code == locale,
        and_(HikeTranslation.locale_code == SOURCE, Hike.id.not_in(available)),
    )
    if not missing:
        return locale_matches
    return and_(locale_matches, or_(Hike.published.is_(False), ~or_(*missing.values())))


def localized_hike_slug(row: HikeTranslation, locale: str, *, published: bool) -> str:
    if published and locale != row.locale_code:
        return fallback_hike_slug(row.hike_id, row.slug)
    return row.slug


def fallback_hike_slug(hike_id: UUID, english_slug: str) -> str:
    # Stored localized slugs win. The owner suffix keeps derived fallback URLs unique.
    return f"{english_slug}--{hike_id.hex}"
