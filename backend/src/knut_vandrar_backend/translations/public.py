"""Field policies for localized public values and publication eligibility."""

from collections.abc import Callable
from types import SimpleNamespace
from typing import Any
from uuid import UUID

from sqlalchemy import ColumnElement, and_, false, func, or_, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.reference import Language
from knut_vandrar_backend.models.tag import HikeTag, LocationTag
from knut_vandrar_backend.models.tracking import HikeReplay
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


def project_row(kind: str, row: Any) -> Any:
    values = {}
    for field in FIELDS_BY_OWNER[kind]:
        value = getattr(row, field.name, None)
        if not present(value):
            value = field.empty

        values[field.name] = value

    return SimpleNamespace(**values)


def localized_content(
    db: Session, kind: str, entity_id: UUID, locale: str
) -> tuple[Any, dict[str, Any]]:
    row = STORES[kind].read(db, entity_id, locale)

    return project_row(kind, row), {"locale": locale}


def missing_owners(db: Session, field: TextField, locale: str, owner: Any) -> Any:
    store = STORES[field.owner]
    entity = store.owner.__table__.alias()
    text = store.row.__table__.alias()
    owner_id = entity.c.id
    dialect = db.get_bind().dialect.name
    with_text = (
        select(1)
        .select_from(text)
        .where(
            getattr(text.c, store.owner_key) == owner_id,
            has_text(getattr(text.c, field.name), dialect),
        )
        .correlate(entity)
    )
    missing = (
        select(owner_id)
        .where(owner(owner_id), ~with_text.where(text.c.locale_code == locale).exists())
        .correlate_except(entity)
    )
    if not field.identity_required:
        missing = missing.where(
            with_text.where(text.c.locale_code.in_((SOURCE, *TARGETS))).exists()
        )

    return missing


def missing_for_owner(db: Session, kind: str, owner_id: Any, locale: str) -> ColumnElement[bool]:
    return or_(
        false(),
        *(
            missing_owners(db, field, locale, lambda key: key == owner_id).exists()
            for field in FIELDS_BY_OWNER[kind]
        ),
    )


def location_tag_ids(location_id: Any) -> Any:
    # A provisional hike can depend on a draft location. Check its tags even when
    # the public ORM loader hides the location itself from the response.
    links = LocationTag.__table__

    return select(links.c.tag_id).where(links.c.location_id == location_id).correlate_except(links)


def location_missing(db: Session, location_id: Any, locale: str) -> ColumnElement[bool]:
    tag = FIELDS["tag.name"]
    tags = missing_owners(db, tag, locale, lambda key: key.in_(location_tag_ids(location_id)))

    return or_(missing_for_owner(db, "location", location_id, locale), tags.exists())


def enabled_translation_locales(db: Session) -> set[str]:
    enabled: set[str] | None = db.info.get("enabled_translation_locales")
    if enabled is None:
        enabled = set(
            db.scalars(select(Language.code).where(Language.enabled, Language.code.in_(TARGETS)))
        )
        db.info["enabled_translation_locales"] = enabled

    return enabled


def has_missing_translations(db: Session, kind: str, owner: Callable[[Any], Any]) -> bool:
    checks = (
        missing_owners(db, field, locale, owner).exists()
        for field in FIELDS_BY_OWNER[kind]
        for locale in (SOURCE, *TARGETS)
    )

    return bool(db.scalar(select(or_(false(), *checks))))


def hike_dependency_blockers(
    db: Session, locale: str, hike_id: Any, location_id: Any
) -> dict[str, Any]:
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
            case "independent":
                tags = select(HikeTag.tag_id).where(HikeTag.hike_id == hike_id).correlate(Hike)
                return or_(key.in_(tags), key.in_(location_tag_ids(location_id)))
        raise ValueError(f"Unknown hike relationship for {kind}")

    return {
        field.key: missing_owners(
            db, field, locale, lambda key, owner_kind=field.owner: belongs_to_hike(owner_kind, key)
        )
        for field in FIELDS.values()
        if field.key != "hike.title"
    }


def available_hike_locale(db: Session, locale: str, hike: Hike) -> bool:
    return bool(db.scalar(select(Hike.id).where(Hike.id == hike.id, public_hike(db, locale))))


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

    return and_(_public_hike_record(), enabled, _public_editorial_locale(db, locale))


def _public_editorial_locale(db: Session, locale: str) -> ColumnElement[bool]:
    other_locales = (code for code in (SOURCE, *TARGETS) if code != locale)
    provisional_ready = or_(
        Hike.provisional.is_(False),
        and_(*(available_hike_locale_sql(db, code) for code in other_locales)),
    )

    return and_(available_hike_locale_sql(db, locale), provisional_ready)


def editor_locale_row(locale: str) -> ColumnElement[bool]:
    if locale == SOURCE:
        return HikeTranslation.locale_code == SOURCE

    has_locale = (
        select(HikeTranslation.hike_id).where(HikeTranslation.locale_code == locale).correlate(None)
    )

    return or_(
        HikeTranslation.locale_code == locale,
        and_(HikeTranslation.locale_code == SOURCE, Hike.id.not_in(has_locale)),
    )


def hike_locale_row_condition(
    db: Session, locale: str, *, preview: bool = False
) -> ColumnElement[bool]:
    public = and_(HikeTranslation.locale_code == locale, public_hike(db, locale))
    if not preview:
        return public

    return or_(public, and_(~Hike.published, editor_locale_row(locale)))


def owner_supports_public_hike(db: Session, kind: str, owner_id: UUID) -> bool:
    """Check linked content before the edit so an incomplete discovery can still be repaired."""
    if kind == "location":
        linked = Hike.location_id == owner_id
    elif kind == "tag":
        locations = select(LocationTag.location_id).where(LocationTag.tag_id == owner_id)
        linked = Hike.location_id.in_(locations)
    else:
        return False

    return bool(
        db.scalar(
            select(Hike.id)
            .where(linked, or_(*(public_hike(db, locale) for locale in (SOURCE, *TARGETS))))
            .limit(1)
        )
    )


def owner_is_published(db: Session, kind: str, owner_id: UUID) -> bool:
    if kind == "location":
        owner = db.get(STORES[kind].owner, owner_id)
        return bool(owner and owner.published)
    if kind == "tag":
        hikes = select(HikeTag.tag_id).join(Hike).where(Hike.published, HikeTag.tag_id == owner_id)
        location = STORES["location"].owner
        locations = (
            select(LocationTag.tag_id)
            .join(location)
            .where(location.published, LocationTag.tag_id == owner_id)
        )

        return bool(db.scalar(select(or_(hikes.exists(), locations.exists()))))

    owner = db.get(STORES[kind].owner, owner_id)
    if owner is None:
        return False

    hike_id = STORES[kind].hike_id(owner)
    if hike_id is None:
        return False

    hike = db.get(Hike, hike_id)

    return bool(hike and hike.published)


def owner_translation_gaps(db: Session, kind: str, owner_id: UUID) -> list[dict[str, Any]]:
    sections: dict[str, str] = dict.fromkeys(TARGETS, "translation_blockers")
    sections[SOURCE] = "source"
    checks = []
    for locale in (SOURCE, *TARGETS):
        for field in FIELDS_BY_OWNER[kind]:
            checks.append(
                (field, locale, missing_owners(db, field, locale, lambda key: key == owner_id))
            )
        if kind == "location":
            tag = FIELDS["tag.name"]
            checks.append(
                (
                    tag,
                    locale,
                    missing_owners(
                        db, tag, locale, lambda key: key.in_(location_tag_ids(owner_id))
                    ),
                )
            )

    return [
        {
            "loc": [sections[locale], locale, field.key],
            "msg": f"{field.label} is required for publication ({locale}).",
            "owner_id": str(missing_id),
        }
        for field, locale, query in checks
        for missing_id in db.scalars(query)
    ]
