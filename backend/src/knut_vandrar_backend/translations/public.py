"""Field policies for localized public values and publication eligibility."""

from collections.abc import Callable
from types import SimpleNamespace
from typing import Any
from uuid import UUID

from sqlalchemy import ColumnElement, and_, false, func, or_, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.reference import Language
from knut_vandrar_backend.models.tracking import HikeReplay
from knut_vandrar_backend.models.translation import TranslationFieldPolicy
from knut_vandrar_backend.translations.core import INVALID_SLUG_CHARACTERS, usable_slug
from knut_vandrar_backend.translations.fields import (
    FIELDS,
    FIELDS_BY_OWNER,
    SOURCE,
    STORES,
    TARGETS,
    TextField,
    describe_owner,
    has_text,
    present,
)


def policies(db: Session) -> dict[str, str]:
    cached = db.info.get("translation_missing_policies")
    if cached is None:
        configured = {
            key: value
            for key, value in db.execute(
                select(TranslationFieldPolicy.field_type, TranslationFieldPolicy.missing)
            )
        }
        cached = {key: field.missing(configured.get(key)) for key, field in FIELDS.items()}
        db.info["translation_missing_policies"] = cached

    return cached


def project_value(
    field: TextField,
    english: str | None,
    translation: str | None,
    locale: str,
    rules: dict[str, str],
) -> str | None:
    if not present(english):
        return field.empty

    if locale == SOURCE:
        return english
    if present(translation):
        return translation
    if rules[field.key] == "fallback":
        return english

    return field.empty


def project_row(kind: str, source: Any, target: Any, locale: str, rules: dict[str, str]) -> Any:
    values = {
        field.name: project_value(
            field,
            getattr(source, field.name, None),
            getattr(target, field.name, None),
            locale,
            rules,
        )
        for field in FIELDS_BY_OWNER[kind]
    }

    return SimpleNamespace(**values)


def localized_content(
    db: Session, kind: str, entity_id: UUID, locale: str
) -> tuple[Any, dict[str, Any]]:
    store = STORES[kind]
    source = store.read(db, entity_id, SOURCE)

    target = None
    if locale != SOURCE:
        target = store.read(db, entity_id, locale)

    text = project_row(kind, source, target, locale, policies(db))
    selected = target or source
    selected_locale = SOURCE
    if selected:
        selected_locale = selected.locale_code

    metadata = {"locale": selected_locale}

    return text, metadata


def missing_owners(db: Session, field: TextField, locale: str, owner: Any) -> Any:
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
        select(shared_owner)
        .select_from(source)
        .where(
            owner(shared_owner),
            source.c.locale_code == SOURCE,
            has_text(getattr(source.c, field.name), dialect),
            ~target_exists,
        )
        .correlate_except(source)
    )


def missing_for_owner(db: Session, kind: str, owner_id: Any, locale: str) -> ColumnElement[bool]:
    if locale == SOURCE:
        return false()

    rules = policies(db)

    return or_(
        false(),
        *(
            missing_owners(db, field, locale, lambda key: key == owner_id).exists()
            for field in FIELDS_BY_OWNER[kind]
            if rules[field.key] == "required"
        ),
    )


def missing_for_location(db: Session, location_id: Any, locale: str) -> ColumnElement[bool]:
    return missing_for_owner(db, "location", location_id, locale)


def enabled_translation_locales(db: Session) -> set[str]:
    enabled: set[str] | None = db.info.get("enabled_translation_locales")
    if enabled is None:
        enabled = set(
            db.scalars(select(Language.code).where(Language.enabled, Language.code.in_(TARGETS)))
        )
        db.info["enabled_translation_locales"] = enabled

    return enabled


def has_missing_optional_translations(db: Session, kind: str, owner: Callable[[Any], Any]) -> bool:
    rules = policies(db)
    enabled = enabled_translation_locales(db)
    checks = (
        missing_owners(db, field, locale, owner).exists()
        for field in FIELDS_BY_OWNER[kind]
        if rules[field.key] != "required"
        for locale in TARGETS
        if locale in enabled
    )

    return bool(db.scalar(select(or_(false(), *checks))))


def hike_dependency_blockers(
    db: Session, locale: str, hike_id: Any, location_id: Any
) -> dict[str, Any]:
    if locale == SOURCE:
        return {}

    rules = policies(db)
    checks = {}

    def belongs_to_hike(kind: str, key: Any) -> Any:
        match STORES[kind].hike_scope:
            case "self":
                return key == hike_id
            case "location":
                return key == location_id
            case "child":
                child = STORES[kind].owner.__table__

                return key.in_(
                    select(child.c.id).where(child.c.hike_id == hike_id).correlate(Hike.__table__)
                )
        raise ValueError(f"Unknown hike relationship for {kind}")

    for kind, fields in FIELDS_BY_OWNER.items():
        if STORES[kind].hike_scope == "independent":
            continue

        for field in fields:
            if field.key != "hike.title" and rules[field.key] == "required":
                checks[field.key] = missing_owners(
                    db, field, locale, lambda key, owner_kind=kind: belongs_to_hike(owner_kind, key)
                )

    return checks


def available_hike_locale(db: Session, locale: str, hike: Hike) -> bool:
    return bool(
        db.scalar(select(Hike.id).where(Hike.id == hike.id, available_hike_locale_sql(db, locale)))
    )


def publication_translation_blockers(db: Session, hike: Hike) -> list[dict[str, Any]]:
    blockers: list[dict[str, Any]] = []

    def add(key: str, owner_id: UUID, locale: str, reason: str) -> None:
        field = FIELDS[key]
        owner = describe_owner(db, field, owner_id)
        if owner is None:
            return

        nested_title = None
        if owner.id != owner_id:
            nested_title = STORES[field.owner].title(db, owner_id, field.label)

        blockers.append(
            dict(
                owner=owner,
                owner_id=owner_id,
                nested_title=nested_title,
                field_type=key,
                field_label=field.label,
                locale=locale,
                reason=reason,
            )
        )

    titles = {row.locale_code: row for row in hike.translations}
    for locale in (SOURCE, *TARGETS):
        row = titles.get(locale)
        if row is None or not present(row.title):
            add("hike.title", hike.id, locale, "missing_text")
        if row is None or not usable_slug(row.slug):
            add("hike.title", hike.id, locale, "invalid_slug")

        for key, query in hike_dependency_blockers(db, locale, hike.id, hike.location_id).items():
            for owner_id in db.scalars(query.order_by(query.selected_columns[0])):
                add(key, owner_id, locale, "missing_text")

    return blockers


def available_hike_locale_sql(db: Session, locale: str) -> ColumnElement[bool]:
    row = HikeTranslation.__table__.alias()
    dialect = db.get_bind().dialect.name

    slug_valid: ColumnElement[bool]
    if dialect == "sqlite":
        slug_valid = func.usable_slug(row.c.slug)
    else:
        slug_valid = and_(
            row.c.slug.not_in(("", ".", "..")),
            func.translate(row.c.slug, INVALID_SLUG_CHARACTERS, "") == row.c.slug,
        )

    identity = (
        select(1)
        .where(
            row.c.hike_id == Hike.id,
            row.c.locale_code == locale,
            has_text(row.c.title, dialect),
            slug_valid,
        )
        .correlate(Hike)
        .exists()
    )
    missing = hike_dependency_blockers(db, locale, Hike.id, Hike.location_id)

    return and_(identity, ~(or_(false(), *(query.exists() for query in missing.values()))))


def _public_hike_record() -> ColumnElement[bool]:
    replay = select(HikeReplay.hike_id).where(HikeReplay.hike_id == Hike.id).correlate(Hike)

    return and_(Hike.published.is_(True), ~replay.exists())


def public_hike(db: Session, locale: str) -> ColumnElement[bool]:
    enabled = select(Language.code).where(Language.code == locale, Language.enabled).exists()

    return and_(_public_hike_record(), enabled, available_hike_locale_sql(db, locale))


def hike_locale_row_condition(
    db: Session, locale: str, *, preview: bool = False
) -> ColumnElement[bool]:
    public = and_(HikeTranslation.locale_code == locale, available_hike_locale_sql(db, locale))
    if not preview:
        return and_(_public_hike_record(), public)

    has_draft_locale = (
        select(HikeTranslation.hike_id).where(HikeTranslation.locale_code == locale).correlate(None)
    )
    draft = or_(
        HikeTranslation.locale_code == locale,
        and_(HikeTranslation.locale_code == SOURCE, Hike.id.not_in(has_draft_locale)),
    )

    return or_(and_(Hike.published.is_(True), public), and_(Hike.published.is_(False), draft))
