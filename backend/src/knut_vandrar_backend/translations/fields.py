"""Registry of managed text fields and their content stores."""

import hashlib
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Literal, cast
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.location import (
    AchievementTranslation,
    HikeAchievement,
    HikeGeographicLabel,
    HikeGeographicLabelTranslation,
    HikingLocation,
    LocationTranslation,
)
from knut_vandrar_backend.models.location_photo import LocationPhoto, LocationPhotoTranslation
from knut_vandrar_backend.models.photo import Photo, PhotoTranslation
from knut_vandrar_backend.models.tag import Tag, TagTranslation

SOURCE = "cs"
PUBLIC_DEFAULT_LOCALE = "en"
TargetLocale = Literal["en", "sv"]
TARGETS: tuple[TargetLocale, ...] = ("en", "sv")
# The whitespace recognized by Python's Unicode str.strip(), independent of SQL collation.
WHITESPACE = "\t\n\v\f\r\x1c\x1d\x1e\x1f \x85\xa0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000"


@dataclass(frozen=True)
class TextField:
    owner: str
    name: str
    label: str
    limit: int | None = None
    long: bool = False
    empty: str | None = None
    searchable: bool = False
    identity_required: bool = False
    normalize_space: bool = False
    manual_default: bool = False
    publication_required: bool = True

    @property
    def key(self) -> str:
        return f"{self.owner}.{self.name}"

    def clean(self, value: str | None) -> str | None:
        if not present(value):
            return self.empty

        assert value is not None
        if self.normalize_space:
            value = " ".join(value.split())
        if self.limit is not None and len(value) > self.limit:
            raise ValueError(f"{self.label} must be at most {self.limit} characters")

        return value


@dataclass(frozen=True)
class ContentStore:
    owner: type[Any]
    row: type[Any]
    owner_key: str
    entity: str
    directory: str
    identity_fields: tuple[str, ...]
    hike_scope: Literal["self", "location", "independent", "child"]
    identity_store: str | None = None
    projected_search_name: bool = False
    parent_section: str | None = None

    def read(self, db: Session, owner_id: UUID, locale: str) -> Any:
        return db.scalar(
            select(self.row)
            .where(getattr(self.row, self.owner_key) == owner_id, self.row.locale_code == locale)
            .execution_options(populate_existing=True)
        )

    def title(self, db: Session, owner_id: UUID, fallback: str) -> str:
        row = self.read(db, owner_id, SOURCE)

        return next(
            (
                value
                for name in self.identity_fields
                if isinstance(value := getattr(row, name, None), str) and present(value)
            ),
            fallback,
        )

    @property
    def editor_owner(self) -> type[Any]:
        if self.identity_store:
            return STORES[self.identity_store].owner

        return self.owner

    def hike_id(self, entity: Any) -> UUID | None:
        if self.hike_scope == "self":
            return cast(UUID, entity.id)

        if self.hike_scope == "child":
            return cast(UUID | None, entity.hike_id)

        return None

    def search_name(self) -> Any:
        first, fallback = (getattr(self.row, name) for name in self.identity_fields)

        return func.coalesce(
            func.nullif(func.trim(first), ""), func.substr(func.trim(fallback), 1, 160)
        )


@dataclass(frozen=True)
class TranslationOwner:
    entity: str
    id: UUID
    title: str
    hike_id: UUID | None
    path: str


STORES = {
    "hike": ContentStore(Hike, HikeTranslation, "hike_id", "hike", "hikes", ("title",), "self"),
    "hike_geographic_label": ContentStore(
        HikeGeographicLabel,
        HikeGeographicLabelTranslation,
        "label_id",
        "hike",
        "hikes",
        ("title",),
        "self",
        "hike",
    ),
    "location": ContentStore(
        HikingLocation,
        LocationTranslation,
        "location_id",
        "location",
        "locations",
        ("name",),
        "location",
    ),
    "tag": ContentStore(Tag, TagTranslation, "tag_id", "tag", "tags", ("name",), "independent"),
    "location_photo": ContentStore(
        LocationPhoto,
        LocationPhotoTranslation,
        "photo_id",
        "photo",
        "locations",
        ("alt", "caption"),
        "independent",
    ),
    "photo": ContentStore(
        Photo,
        PhotoTranslation,
        "photo_id",
        "photo",
        "photos",
        ("alt", "caption"),
        "child",
        projected_search_name=True,
        parent_section="gallery",
    ),
    "achievement": ContentStore(
        HikeAchievement,
        AchievementTranslation,
        "achievement_id",
        "achievement",
        "achievements",
        ("title",),
        "child",
        parent_section="achievements",
    ),
}

FIELDS = {
    field.key: field
    for field in (
        TextField(
            "hike",
            "title",
            "Hike title",
            240,
            empty="",
            searchable=True,
            identity_required=True,
            manual_default=True,
        ),
        TextField(
            "hike",
            "hiking_locality",
            "Hiking locality",
            160,
            normalize_space=True,
            publication_required=False,
        ),
        TextField("hike", "tagline", "Hike tagline", 500, manual_default=True),
        TextField(
            "hike",
            "summary_markdown",
            "Hike summary",
            long=True,
            empty="",
            manual_default=True,
        ),
        TextField(
            "hike",
            "description_markdown",
            "Hike article",
            long=True,
            manual_default=True,
        ),
        TextField(
            "hike_geographic_label",
            "geographic_label",
            "Hike geographic label",
            160,
            normalize_space=True,
        ),
        TextField(
            "location",
            "name",
            "Location name",
            200,
            empty="",
            searchable=True,
            identity_required=True,
        ),
        TextField(
            "location",
            "description_markdown",
            "Location description",
            long=True,
            publication_required=False,
        ),
        TextField(
            "location_photo",
            "alt",
            "Location photo alt text",
            1000,
            empty="",
            publication_required=False,
        ),
        TextField(
            "location_photo", "caption", "Location photo caption", 5000, publication_required=False
        ),
        TextField("location", "season_note", "Location season note", long=True),
        TextField(
            "location", "overnight_restrictions_note", "Location overnight restrictions", long=True
        ),
        TextField(
            "tag",
            "name",
            "Tag name",
            200,
            empty="",
            searchable=True,
            normalize_space=True,
            identity_required=True,
        ),
        TextField("photo", "alt", "Photo alt text", 1000, empty="", searchable=True),
        TextField("photo", "caption", "Photo caption", 5000, searchable=True),
        TextField(
            "achievement",
            "title",
            "Achievement title",
            200,
            empty="",
            searchable=True,
            identity_required=True,
        ),
        TextField("achievement", "description", "Achievement description"),
    )
}
FIELDS_BY_OWNER = {
    owner: tuple(field for field in FIELDS.values() if field.owner == owner) for owner in STORES
}


def source_schema(*owners: str) -> Callable[[dict[str, Any]], None]:
    """Describe registered fields on a Czech input schema for generic admin editors."""

    def annotate(schema: dict[str, Any]) -> None:
        for owner in owners:
            for field in FIELDS_BY_OWNER[owner]:
                schema["properties"][field.name]["x-managed-translation"] = {
                    "field_type": field.key,
                    "long": field.long,
                    "max_length": field.limit,
                }

    return annotate


def describe_owner(db: Session, field: TextField, owner_id: UUID) -> TranslationOwner | None:
    store = STORES[field.owner]
    entity = db.get(store.editor_owner, owner_id)
    if entity is None:
        return None

    hike_id = store.hike_id(entity)
    section = store.parent_section
    identity = STORES[store.identity_store or field.owner]
    fragment = ""
    if isinstance(entity, LocationPhoto):
        identity, owner_id = STORES["location"], entity.location_id
        entity = db.get_one(HikingLocation, owner_id)
        fragment = "#gallery"
    if section and hike_id:
        identity, owner_id = STORES["hike"], hike_id
        fragment = f"#{section}"

    title = identity.title(db, owner_id, field.label)
    path = f"/admin/{identity.directory}/{owner_id}{fragment}"

    entity_type = identity.entity
    if isinstance(entity, HikingLocation):
        if entity.kind == "area":
            entity_type = "hikingArea"
        else:
            entity_type = "trail"

    return TranslationOwner(entity_type, owner_id, title, hike_id, path)


def present(value: str | None) -> bool:
    return bool(value and value.strip(WHITESPACE))


def nonblank(value: str) -> str:
    if not present(value):
        raise ValueError("Enter nonblank text")

    return value


def has_text(column: Any, dialect: str) -> Any:
    if dialect == "sqlite":
        return func.field_fingerprint(column).is_not(None)

    return func.translate(column, WHITESPACE, "") != ""


def fingerprint(value: str | None) -> str | None:
    if value is not None and present(value):
        return hashlib.sha256(value.encode()).hexdigest()

    return None
