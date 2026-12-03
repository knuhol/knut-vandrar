"""Registry of managed text fields and their content stores."""

import hashlib
from dataclasses import dataclass
from typing import Any, Literal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.location import (
    AchievementTranslation,
    HikeAchievement,
    HikeGeographicLabel,
    HikeGeographicLabelTranslation,
    HikingLocation,
    LocationTranslation,
    Region,
    RegionTranslation,
)
from knut_vandrar_backend.models.photo import Photo, PhotoTranslation

SOURCE = "en"
TargetLocale = Literal["sv", "cs"]
TARGETS: tuple[TargetLocale, ...] = ("sv", "cs")


@dataclass(frozen=True)
class TextField:
    owner: str
    name: str
    label: str
    limit: int | None = None
    long: bool = False
    empty: str | None = None
    searchable: bool = False

    @property
    def key(self) -> str:
        return f"{self.owner}.{self.name}"

    def clean(self, value: str | None) -> str | None:
        if not present(value):
            return self.empty
        assert value is not None
        if self.key == "hike_geographic_label.geographic_label":
            value = " ".join(value.split())
        if self.limit is not None and len(value) > self.limit:
            raise ValueError(f"{self.label} must be at most {self.limit} characters")
        return value


@dataclass(frozen=True)
class ContentStore:
    owner: type[Any]
    row: type[Any]
    owner_key: str
    directory: str | None = None

    def read(self, db: Session, owner_id: UUID, locale: str) -> Any:
        return db.scalar(
            select(self.row)
            .where(getattr(self.row, self.owner_key) == owner_id, self.row.locale_code == locale)
            .execution_options(populate_existing=True)
        )


STORES = {
    "hike": ContentStore(Hike, HikeTranslation, "hike_id", "hikes"),
    "hike_geographic_label": ContentStore(
        HikeGeographicLabel, HikeGeographicLabelTranslation, "label_id"
    ),
    "location": ContentStore(HikingLocation, LocationTranslation, "location_id", "locations"),
    "region": ContentStore(Region, RegionTranslation, "region_id", "regions"),
    "photo": ContentStore(Photo, PhotoTranslation, "photo_id", "photos"),
    "achievement": ContentStore(
        HikeAchievement, AchievementTranslation, "achievement_id", "achievements"
    ),
}

FIELDS = {
    field.key: field
    for field in (
        TextField("hike", "title", "Hike title", 240, empty="", searchable=True),
        TextField("hike", "tagline", "Hike tagline", 500),
        TextField("hike", "summary_markdown", "Hike summary", long=True, empty=""),
        TextField("hike", "description_markdown", "Hike article", long=True),
        TextField("hike_geographic_label", "geographic_label", "Hike geographic label", 160),
        TextField("location", "name", "Location name", 200, empty="", searchable=True),
        TextField("location", "season_note", "Location season note", long=True),
        TextField(
            "location", "overnight_restrictions_note", "Location overnight restrictions", long=True
        ),
        TextField("region", "name", "Region name", 200, empty="", searchable=True),
        TextField("photo", "alt", "Photo alt text", 1000, empty="", searchable=True),
        TextField("photo", "caption", "Photo caption", 5000, long=True, searchable=True),
        TextField("achievement", "title", "Achievement title", 200, empty="", searchable=True),
        TextField("achievement", "description", "Achievement description", long=True),
    )
}
FIELDS_BY_OWNER = {
    owner: tuple(field for field in FIELDS.values() if field.owner == owner) for owner in STORES
}


def present(value: str | None) -> bool:
    return bool(value and value.strip())


def fingerprint(value: str | None) -> str | None:
    return (
        hashlib.sha256(value.encode()).hexdigest() if value is not None and present(value) else None
    )
