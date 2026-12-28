"""Public location contracts. Numeric rating filters use the stored half-star scale."""

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from knut_vandrar_backend.api.schemas.location import LocationRead
from knut_vandrar_backend.api.schemas.photo import LocationPhotoRead
from knut_vandrar_backend.locations.classification import Terrain, Waymarking
from knut_vandrar_backend.models.enums import (
    AccommodationType,
    HikeStatus,
    LocationKind,
    WaterSourceType,
)

Locale = Literal["cs", "en", "sv"]
Season = Literal["winter", "spring", "summer", "autumn"]
Rating = Annotated[int, Field(ge=0, le=10)]


class LocationFilters(BaseModel):
    model_config = ConfigDict(extra="forbid")
    locale: Locale = "en"
    country: list[str] = []
    kind: list[LocationKind] = []
    terrain: list[Terrain] = []
    waymarking: list[Waymarking] = []
    min_public_transport: Rating | None = None
    min_facilities: Rating | None = None
    min_maintenance: Rating | None = None
    min_resupplies: Rating | None = None
    max_difficulty: Rating | None = None
    overnight_options: list[AccommodationType] = []
    water_sources: list[WaterSourceType] = []
    hiking_months: list[Annotated[int, Field(ge=1, le=12)]] = []


class LocationCollectionFilters(LocationFilters):
    cards_only: bool = False


class FailedCriterion(BaseModel):
    criterion: Literal[
        "country",
        "kind",
        "terrain",
        "waymarking",
        "public_transport",
        "facilities",
        "maintenance",
        "resupplies",
        "difficulty",
        "overnight_options",
        "water_sources",
        "hiking_months",
    ]
    reason: Literal[
        "unknown", "not_applicable", "unrated", "unavailable", "outside_range", "not_selected"
    ]
    missing: list[int | str] = []


class AreaGeometry(BaseModel):
    type: Literal["Polygon"] = "Polygon"
    coordinates: list[list[list[float]]]


class TrailGeometry(BaseModel):
    type: Literal["MultiLineString"] = "MultiLineString"
    coordinates: list[list[list[float]]]


class AssociatedHike(BaseModel):
    id: UUID
    title: str
    slug: str
    status: HikeStatus
    actual_end_at: datetime | None
    time_zone: str | None


class Destination(BaseModel):
    location: LocationRead
    terrain: Terrain | None
    waymarking: Waymarking | None
    cover_id: UUID | None = None
    cover_url: str
    featured: list[LocationPhotoRead] = []
    gallery_url: str
    gallery_count: int = 0
    hikes: list[AssociatedHike] = []
    geometry: AreaGeometry | TrailGeometry | None = None
    area_m2: float | None
    matches: bool = True
    failures: list[FailedCriterion] = []


class Recommendations(BaseModel):
    season: Season
    locations: list[Destination]


class LocationAvailability(BaseModel):
    id: UUID
    published: bool
    public_locales: list[Locale]
    preview_locales: list[Locale]
