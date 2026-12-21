"""Request and response schemas for hikes and optional information cards."""

from datetime import datetime
from typing import Annotated, Any
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
)

from knut_vandrar_backend.api.schemas.location import (
    AchievementRead,
    LocationRead,
    TranslationMetadata,
)
from knut_vandrar_backend.api.schemas.photo import PhotoGalleryPage
from knut_vandrar_backend.api.schemas.tag import PublishedTag
from knut_vandrar_backend.api.schemas.translation import TranslatedSectionRead, TranslationBlocker
from knut_vandrar_backend.hikes.collection import HikeCategory
from knut_vandrar_backend.hikes.values import (
    DatasetOutcome,
    HikeExtra,
    HikeGeographicLabelContent,
    InfoCard,
)
from knut_vandrar_backend.models.enums import (
    AccommodationType,
    HikeStatus,
)


class HikeGeographicLabelRead(HikeGeographicLabelContent):
    id: UUID
    translation: TranslationMetadata


class OvernightTotal(BaseModel):
    accommodation_type: AccommodationType
    night_count: int = Field(gt=0)


class HikeLocalizedRead(BaseModel):
    locale: str
    title: str
    hiking_locality: str | None = None
    tagline: str | None
    summary_markdown: str
    description_markdown: str | None
    geographic_label: str | None = None
    slug: str


class HikeSlugRead(BaseModel):
    locale: str
    slug: str


class HikeDiscoveryRead(BaseModel):
    id: UUID
    translations: list[HikeSlugRead]


class HikeNeighborRead(BaseModel):
    id: UUID
    title: str
    slug: str


class HikeNeighborsRead(BaseModel):
    previous: HikeNeighborRead | None
    next: HikeNeighborRead | None


class HikePageContentRead(BaseModel):
    gallery: PhotoGalleryPage
    neighbors: HikeNeighborsRead


class HikeCoverSources(BaseModel):
    full: str
    desktop: str | None = None
    wide: str | None = None
    mobile: str
    card: str
    thumbnail: str | None = None
    responsive: dict[int, str] = Field(default_factory=dict)


class HikeAnnouncementRead(BaseModel):
    title: str
    geographic_label: str | None
    cover_sources: HikeCoverSources | None
    private_cover: bool


class OngoingHikeRead(HikeSlugRead):
    id: UUID
    awaiting_departure: bool = False
    announcement: HikeAnnouncementRead | None = None


class BulkWandChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool


class HikeRead(HikeExtra, TranslatedSectionRead):
    category: HikeCategory | None = None
    page_content: HikePageContentRead | None = None
    awaiting_departure: bool = False
    final_mapshare_error: str | None = None
    dataset_outcomes: dict[str, DatasetOutcome] | None = None
    initial_status: HikeStatus | None = None
    provisional: bool = False
    tracking_start_at: datetime | None = None
    tracking_end_at: datetime | None = None
    duration_minutes: int | None = None
    publication_blockers: list[dict[str, object]] = Field(default_factory=list)
    automation: dict[str, dict[str, object]] = Field(default_factory=dict)
    automation_conflicts: list[dict[str, object]] = Field(default_factory=list)
    first_stage_number: str | None = None
    last_stage_number: str | None = None
    translation_blockers: list[TranslationBlocker] = Field(default_factory=list)
    publication_revision: str | None = None
    published: bool = True
    time_zone: str | None
    overnights_applicable: bool | None = None
    overnights: list[OvernightTotal] = Field(default_factory=list)
    track_collection_id: UUID | None = None
    id: UUID
    tags: list[PublishedTag] = Field(default_factory=list)
    english_title: str | None
    source_title: str | None = None
    article_source_locale: str | None = None
    has_geographic_label: bool = False
    location: LocationRead | None
    location_is_mountain: bool = False
    status: HikeStatus
    planned_start_at: datetime | None
    planned_end_at: datetime | None
    actual_start_at: datetime | None
    actual_end_at: datetime | None
    distance_km: float | None
    ascent_m: int | None
    start_point: str | None
    end_point: str | None
    duration_days: int | None
    cover_photo_id: UUID | None = None
    cover_image_url: str | None
    cover_sources: HikeCoverSources | None = None
    translation: HikeLocalizedRead
    available_translations: list[HikeSlugRead]
    cards: list[InfoCard]
    achievements: list[AchievementRead]
    created_at: datetime
    updated_at: datetime


class HikeSummaryRead(BaseModel):
    duration_minutes: int | None = None
    time_zone: str | None = None
    published: bool = True
    id: UUID
    location: LocationRead | None
    status: HikeStatus
    planned_start_at: datetime | None
    planned_end_at: datetime | None
    actual_start_at: datetime | None
    actual_end_at: datetime | None
    distance_km: float | None
    ascent_m: int | None
    start_point: str | None
    end_point: str | None
    duration_days: int | None
    cover_image_url: str | None
    cover_sources: HikeCoverSources | None = None
    translation: HikeLocalizedRead


class CollectionHikeRead(BaseModel):
    id: UUID
    published: bool
    status: HikeStatus
    category: HikeCategory | None
    title: str
    slug: str
    geographic_label: str | None
    location_name: str | None
    location_is_mountain: bool = Field(default=False, exclude_if=lambda value: not value)
    hiking_locality: str | None = None
    country_codes: list[str]
    start: Annotated[list[float], Field(min_length=2, max_length=2)] | None
    end: Annotated[list[float], Field(min_length=2, max_length=2)] | None
    start_name: str | None
    end_name: str | None
    start_at: datetime | None
    end_at: datetime | None
    actual_end_at: datetime | None
    time_zone: str | None
    distance_km: float | None
    duration_minutes: int | None
    cover_sources: HikeCoverSources | None


class CollectionMapRead(BaseModel):
    style: dict[str, Any]
    tokens: dict[str, str]
