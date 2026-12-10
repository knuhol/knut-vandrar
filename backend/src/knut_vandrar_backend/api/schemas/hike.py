"""Request and response schemas for hikes and optional information cards."""

from datetime import datetime
from typing import Annotated, Any, Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    HttpUrl,
    field_validator,
    model_validator,
)

from knut_vandrar_backend.api.editing import FieldProblem
from knut_vandrar_backend.api.schemas.location import (
    AchievementRead,
    IdentityText,
    LocationRead,
    TranslationMetadata,
)
from knut_vandrar_backend.api.schemas.photo import PhotoGalleryPage
from knut_vandrar_backend.api.schemas.tag import PublishedTag
from knut_vandrar_backend.api.schemas.translation import TranslatedSectionRead, TranslationBlocker
from knut_vandrar_backend.hikes.collection import HikeCategory
from knut_vandrar_backend.models.enums import (
    AccommodationType,
    HikeStatus,
    RouteDirection,
)
from knut_vandrar_backend.settings import DEFAULT_HIKE_TIME_ZONE
from knut_vandrar_backend.translations.fields import FIELDS, source_schema


class StrictCardModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class RouteCard(StrictCardModel):
    type: Literal["route"]
    url: HttpUrl


class GpxCollectionCard(StrictCardModel):
    type: Literal["gpx_collection"]
    url: HttpUrl


class ProgressCard(StrictCardModel):
    type: Literal["progress"]
    url: HttpUrl


class EquipmentCard(StrictCardModel):
    type: Literal["equipment"]
    url: HttpUrl


class SocialFeedCard(StrictCardModel):
    type: Literal["social_feed"]
    url: HttpUrl


class YouTubeVideoCard(StrictCardModel):
    type: Literal["youtube_video"]
    url: HttpUrl

    @field_validator("url")
    @classmethod
    def require_youtube_url(cls, value: HttpUrl) -> HttpUrl:
        if value.host not in {"youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"}:
            raise ValueError("The video URL must be hosted on YouTube")
        return value


InfoCard = Annotated[
    RouteCard
    | GpxCollectionCard
    | ProgressCard
    | EquipmentCard
    | SocialFeedCard
    | YouTubeVideoCard,
    Field(discriminator="type"),
]


class HikeGeographicLabelContent(BaseModel):
    model_config = ConfigDict(json_schema_extra=source_schema("hike_geographic_label"))
    geographic_label: str | None = Field(default=None, max_length=160)

    @field_validator("geographic_label", mode="before")
    @classmethod
    def normalize_geographic_label(cls, value: object) -> object:
        if isinstance(value, str):
            return FIELDS["hike_geographic_label.geographic_label"].clean(value)
        return value


class HikeGeographicLabelRead(HikeGeographicLabelContent):
    id: UUID
    translation: TranslationMetadata


class HikeEnglishContent(HikeGeographicLabelContent):
    model_config = ConfigDict(json_schema_extra=source_schema("hike", "hike_geographic_label"))
    title: IdentityText = Field(min_length=1, max_length=240)
    tagline: str | None = Field(default=None, max_length=500)
    summary_markdown: str = ""
    description_markdown: str | None = None


class OvernightTotal(BaseModel):
    accommodation_type: AccommodationType
    night_count: int = Field(gt=0)


class HikeExtra(BaseModel):
    stop_latitude: float | None = Field(
        default=None,
        ge=-90,
        le=90,
        allow_inf_nan=False,
        description="Stopping latitude for an aborted hike. Clear both stopping coordinates to remove it.",
    )
    stop_longitude: float | None = Field(
        default=None,
        ge=-180,
        le=180,
        allow_inf_nan=False,
        description="Stopping longitude; projected onto the selected GPX route during generation.",
    )
    stop_stage: UUID | None = Field(
        default=None, description="Stable ID of a stopping stage in the selected itinerary."
    )
    start_latitude: float | None = Field(default=None, ge=-90, le=90)
    start_longitude: float | None = Field(default=None, ge=-180, le=180)
    end_latitude: float | None = Field(default=None, ge=-90, le=90)
    end_longitude: float | None = Field(default=None, ge=-180, le=180)
    named_route_name: str | None = Field(default=None, min_length=1, max_length=200)
    named_route_url: HttpUrl | None = Field(default=None, max_length=2048)
    start_stage: UUID | None = None
    end_stage: UUID | None = None
    route_direction: RouteDirection | None = None

    @model_validator(mode="after")
    def validate_pairs(self) -> "HikeExtra":
        for left, right in [
            ("stop_latitude", "stop_longitude"),
            ("start_latitude", "start_longitude"),
            ("end_latitude", "end_longitude"),
        ]:
            left_missing = getattr(self, left) is None
            if left_missing != (getattr(self, right) is None):
                raise FieldProblem(
                    left if left_missing else right,
                    "Coordinates must be supplied as pairs",
                )
        if (self.start_stage is None) != (self.end_stage is None):
            if self.start_stage is None:
                raise FieldProblem("start_stage", "Enter a start stage or clear the end stage.")
            raise FieldProblem("end_stage", "Enter an end stage or clear the start stage.")
        return self


class HikeWrite(HikeExtra):
    time_zone: str | None = Field(default=DEFAULT_HIKE_TIME_ZONE, min_length=1, max_length=64)

    @field_validator("time_zone")
    @classmethod
    def validate_time_zone(cls, value: str | None) -> str | None:
        if value is None:
            return None
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise ValueError("Enter a valid time zone, such as Europe/Stockholm.") from exc
        return value

    track_collection_id: UUID | None = None
    tag_ids: list[UUID] = Field(default_factory=list)
    location_id: UUID | None = None
    status: HikeStatus = HikeStatus.PLANNED
    tracking_start_at: AwareDatetime | None = None
    tracking_end_at: AwareDatetime | None = None
    planned_start_at: datetime | None = None
    planned_end_at: datetime | None = None
    actual_start_at: datetime | None = None
    actual_end_at: datetime | None = None
    distance_km: float | None = Field(default=None, ge=0, le=999999.99)
    ascent_m: int | None = Field(default=None, ge=0)
    start_point: str | None = Field(default=None, max_length=300)
    end_point: str | None = Field(default=None, max_length=300)
    english: HikeEnglishContent
    cards: list[InfoCard] = Field(
        default_factory=list,
        description="At most one information card of each type per hike.",
        json_schema_extra={"x-unique-by": "type"},
    )

    @field_validator("cards")
    @classmethod
    def validate_card_types(cls, cards: list[InfoCard]) -> list[InfoCard]:
        seen: set[str] = set()
        for card in cards:
            if card.type in seen:
                raise ValueError(f"Only one information card of each type is allowed: {card.type}")
            seen.add(card.type)
        return cards

    @model_validator(mode="after")
    def validate_timestamps(self) -> "HikeWrite":
        timestamp_pairs = (
            (self.planned_start_at, self.planned_end_at),
            (self.actual_start_at, self.actual_end_at),
        )
        for index, (start, end) in enumerate(timestamp_pairs):
            if (start is not None and start.tzinfo is None) or (
                end is not None and end.tzinfo is None
            ):
                raise ValueError("Hike timestamps must include a timezone")
            if start is not None and end is not None and end <= start:
                raise FieldProblem(
                    "planned_end_at" if index == 0 else "actual_end_at",
                    "End time must be after start time.",
                )
        return self


class DraftHikeEnglish(HikeEnglishContent):
    title: str = Field(default="", max_length=240)


class DraftHikeWrite(HikeWrite):
    english: DraftHikeEnglish


class HikeLocalizedRead(BaseModel):
    locale: str
    title: str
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


class WandChange(BaseModel):
    enabled: bool | None = None
    source: str | None = None
    expected: str | None = None


class DatasetOutcome(BaseModel):
    points: int
    duplicates: int
    excluded: int
    removed: bool


class HikeRead(HikeExtra, TranslatedSectionRead):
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
    has_geographic_label: bool = False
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
