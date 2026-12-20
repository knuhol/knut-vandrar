"""Validated values and presence information for hike editorial commands."""

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    HttpUrl,
    field_validator,
    model_validator,
)

from knut_vandrar_backend.hikes.automation import HIKE_GROUPS
from knut_vandrar_backend.hikes.time_zones import IANA_ZONE_NAMES
from knut_vandrar_backend.models.enums import HikeStatus, RouteDirection
from knut_vandrar_backend.settings import DEFAULT_HIKE_TIME_ZONE
from knut_vandrar_backend.translations.fields import FIELDS, source_schema
from knut_vandrar_backend.validation import FieldProblem, IdentityText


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


class HikeSourceContent(HikeGeographicLabelContent):
    model_config = ConfigDict(json_schema_extra=source_schema("hike", "hike_geographic_label"))
    title: IdentityText = Field(min_length=1, max_length=240)
    hiking_locality: str | None = Field(default=None, max_length=160)
    tagline: str | None = Field(default=None, max_length=500)
    summary_markdown: str = ""
    description_markdown: str | None = None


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
            right_missing = getattr(self, right) is None
            if left_missing == right_missing:
                continue

            if left_missing:
                raise FieldProblem(left, "Coordinates must be supplied as pairs")

            raise FieldProblem(right, "Coordinates must be supplied as pairs")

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
        if value is not None and value not in IANA_ZONE_NAMES:
            raise ValueError("Enter a valid time zone, such as Europe/Stockholm.")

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
    source: HikeSourceContent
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
        windows = (
            ("planned_end_at", self.planned_start_at, self.planned_end_at),
            ("actual_end_at", self.actual_start_at, self.actual_end_at),
        )
        for end_field, start, end in windows:
            if (start is not None and start.tzinfo is None) or (
                end is not None and end.tzinfo is None
            ):
                raise ValueError("Hike timestamps must include a timezone")
            if start is not None and end is not None and end <= start:
                raise FieldProblem(
                    end_field,
                    "End time must be after start time.",
                )

        return self


class DraftHikeSource(HikeSourceContent):
    title: str = Field(default="", max_length=240)


class DraftHikeWrite(HikeWrite):
    source: DraftHikeSource


class WandChange(BaseModel):
    enabled: bool | None = None
    source: str | None = None
    expected: str | None = None


class HikeAutomationEdits(BaseModel):
    expected: str
    choices: dict[str, WandChange] = Field(min_length=1, max_length=len(HIKE_GROUPS))


class DatasetOutcome(BaseModel):
    points: int
    duplicates: int
    excluded: int
    removed: bool
