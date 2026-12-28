"""Versioned response projections shared by the server and client contract."""

from datetime import datetime
from decimal import Decimal
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel

from knut_vandrar_backend.editorial.credentials import Permission


class ContextRead(BaseModel):
    environment: str
    issuer: str
    credential_id: UUID
    permissions: list[Permission]
    locales: list[str]


class TranslationState(BaseModel):
    current: bool
    retranslation_requested: bool
    source_review_required: bool
    revision: UUID | None
    source_revision: UUID | None
    protected: bool
    approved: bool
    article_source: str | None


TranslationMode = Literal["manual", "automatic"]


class FieldRead(BaseModel):
    id: UUID
    field: str
    configuration: TranslationMode
    values: dict[str, str | None]
    targets: dict[str, TranslationState]


class HikeSummary(BaseModel):
    id: UUID
    titles: dict[str, str]
    slugs: dict[str, str]
    location_id: UUID | None
    published: bool
    status: str
    planned_start_at: datetime | None
    planned_end_at: datetime | None
    actual_start_at: datetime | None
    actual_end_at: datetime | None


class HikeDetail(HikeSummary):
    distance_km: Decimal | None
    ascent_m: int | None
    time_zone: str | None
    route_template_id: UUID | None
    fields: dict[str, FieldRead]


class DeliveryReceipt(BaseModel):
    environment: str
    issuer: str
    hike_id: UUID | None = None
    location_id: UUID | None = None
    item_id: UUID | None
    field: str | None
    locales: list[str]
    operation: str
    operation_id: str
    request_id: UUID
    outcome: Literal["committed"]
    revision: str | None
    replayed: bool


class GallerySelection(BaseModel):
    ids: list[UUID]
    digests: list[str]
    featured: list[UUID]
    cover: UUID | None


class PhotoItem(BaseModel):
    id: UUID
    digest: str
    width: int
    height: int
    type: str
    position: int
    featured_slot: int | None
    cover: bool
    variants: dict[str, str]
    caption: FieldRead
    alt: FieldRead


class AchievementItem(BaseModel):
    id: UUID
    icon: str
    sort_order: int
    title: FieldRead
    description: FieldRead


class Page[T](BaseModel):
    items: list[T]
    total: int
    offset: int
    limit: int


class AchievementPage(Page[AchievementItem]):
    configuration: dict[str, TranslationMode]


class TrackPart(BaseModel):
    kind: Literal["planned", "recorded", "mapshare"]
    part: int
    filename: str | None = None
    origin: str | None = None


class LinkedLocation(BaseModel):
    id: UUID
    names: dict[str, str]


class LinkedTemplate(BaseModel):
    id: UUID
    name: str
    stages: list[UUID]
    direction: str | None
    start_stage: UUID | None
    end_stage: UUID | None


class Card(BaseModel):
    type: str
    order: int
    data: dict[str, Any]


class MetadataRead(BaseModel):
    id: UUID
    location: LinkedLocation | None
    route_template: LinkedTemplate | None
    tracks: list[TrackPart]
    cards: list[Card]
    planned_start_at: datetime | None
    planned_end_at: datetime | None
    actual_start_at: datetime | None
    actual_end_at: datetime | None
    distance_km: Decimal | None
    ascent_m: int | None
    time_zone: str | None
