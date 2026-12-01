"""Compact, paginated entity discovery for the authenticated admin workspaces."""

from collections.abc import Callable
from datetime import UTC, datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, field_validator
from sqlalchemy import Select, String, and_, case, cast, func, or_, select
from sqlalchemy.orm import Session
from sqlalchemy.sql import ColumnElement

from knut_vandrar_backend.api.auth import require_admin_auth
from knut_vandrar_backend.api.listing_relations import ListingRelation, listing_relations
from knut_vandrar_backend.api.schemas.pagination import Limit, Offset, Page
from knut_vandrar_backend.database.dependencies import get_db, location_is_public
from knut_vandrar_backend.models.hike import Hike, HikeCoverAsset, HikeCoverImage, HikeTranslation
from knut_vandrar_backend.models.location import (
    AchievementTranslation,
    HikeAchievement,
    HikingLocation,
    LocationLogo,
    LocationTranslation,
    Region,
    RegionTranslation,
)
from knut_vandrar_backend.models.page import PageLocale
from knut_vandrar_backend.models.photo import Photo, PhotoTranslation
from knut_vandrar_backend.models.stage import StageCompletion
from knut_vandrar_backend.models.track import TrackCollection, TrackRoute
from knut_vandrar_backend.tracks.selection import collection_attachment
from knut_vandrar_backend.translations.core import SOURCE_LOCALE

ListingResource = Literal[
    "hikes", "locations", "regions", "achievements", "photos", "page-locales", "track-collections"
]
ListingQuery = Select[*tuple[Any, ...]]
ListingSort = Literal["title-asc", "title-desc", "recent"]

router = APIRouter(
    prefix="/api/admin-listings", tags=["admin"], dependencies=[Depends(require_admin_auth)]
)
DatabaseSession = Annotated[Session, Depends(get_db)]


class AdminListItem(BaseModel):
    id: UUID
    title: str | None
    context: str | None = None
    status: str | None = None
    published: bool | None = None
    start_at: datetime | None = None
    end_at: datetime | None = None
    relations: list[ListingRelation] = []
    time_zone: str | None = None
    distance_km: float | None = None
    direction: str | None = None
    thumbnail_url: str | None = None

    @field_validator("start_at", "end_at")
    @classmethod
    def assume_utc(cls, value: datetime | None) -> datetime | None:
        # SQLite returns naive values for timestamp columns. Stored naive values are UTC.
        return value.replace(tzinfo=UTC) if value is not None and value.tzinfo is None else value


def _hike_title(hike_id: Any) -> ColumnElement[bool]:
    return and_(HikeTranslation.hike_id == hike_id, HikeTranslation.locale_code == SOURCE_LOCALE)


def _location_name(location_id: Any) -> ColumnElement[bool]:
    return and_(
        LocationTranslation.location_id == location_id,
        LocationTranslation.locale_code == SOURCE_LOCALE,
    )


def _hikes() -> ListingQuery:
    return (
        select(
            Hike.id,
            HikeTranslation.title,
            HikeTranslation.slug.label("search_text"),
            LocationTranslation.name.label("context"),
            Hike.status,
            Hike.published,
            func.coalesce(Hike.actual_start_at, Hike.planned_start_at).label("start_at"),
            func.coalesce(Hike.actual_end_at, Hike.planned_end_at).label("end_at"),
            Hike.time_zone,
            Hike.distance_km,
            HikeCoverImage.sha256.label("cover_hash"),
            HikeCoverAsset.sha256.label("card_hash"),
        )
        .select_from(Hike)
        .outerjoin(HikeTranslation, _hike_title(Hike.id))
        .outerjoin(LocationTranslation, _location_name(Hike.location_id))
        .outerjoin(HikeCoverImage, HikeCoverImage.hike_id == Hike.id)
        .outerjoin(
            HikeCoverAsset, and_(HikeCoverAsset.hike_id == Hike.id, HikeCoverAsset.kind == "card")
        )
    )


def _locations() -> ListingQuery:
    return (
        select(
            HikingLocation.id,
            LocationTranslation.name.label("title"),
            HikingLocation.kind.label("status"),
            location_is_public(HikingLocation.id).label("published"),
            LocationLogo.sha256.label("logo_hash"),
        )
        .select_from(HikingLocation)
        .outerjoin(LocationTranslation, _location_name(HikingLocation.id))
        .outerjoin(LocationLogo, LocationLogo.location_id == HikingLocation.id)
    )


def _regions() -> ListingQuery:
    return (
        select(Region.id, RegionTranslation.name.label("title"))
        .select_from(Region)
        .outerjoin(
            RegionTranslation,
            and_(
                RegionTranslation.region_id == Region.id,
                RegionTranslation.locale_code == SOURCE_LOCALE,
            ),
        )
    )


def _achievements() -> ListingQuery:
    return (
        select(
            HikeAchievement.id,
            HikeAchievement.hike_id,
            AchievementTranslation.title,
            HikeTranslation.title.label("context"),
        )
        .select_from(HikeAchievement)
        .outerjoin(
            AchievementTranslation,
            and_(
                AchievementTranslation.achievement_id == HikeAchievement.id,
                AchievementTranslation.locale_code == SOURCE_LOCALE,
            ),
        )
        .outerjoin(HikeTranslation, _hike_title(HikeAchievement.hike_id))
    )


def _photos() -> ListingQuery:
    return (
        select(
            Photo.id,
            Photo.hike_id,
            func.coalesce(
                func.nullif(func.trim(PhotoTranslation.alt), ""),
                func.substr(func.trim(PhotoTranslation.caption), 1, 160),
            ).label("title"),
            PhotoTranslation.caption.label("search_text"),
            HikeTranslation.title.label("context"),
            Photo.digest.label("photo_hash"),
        )
        .select_from(Photo)
        .outerjoin(
            PhotoTranslation,
            and_(
                PhotoTranslation.photo_id == Photo.id, PhotoTranslation.locale_code == SOURCE_LOCALE
            ),
        )
        .outerjoin(HikeTranslation, _hike_title(Photo.hike_id))
    )


def _pages() -> ListingQuery:
    return select(
        PageLocale.id,
        PageLocale.content["title"].as_string().label("title"),
        PageLocale.page_key.label("context"),
        PageLocale.locale.label("status"),
        PageLocale.published,
    )


def _tracks() -> ListingQuery:
    stage_use = (
        select(StageCompletion.hike_id)
        .join(TrackRoute, StageCompletion.track_id == TrackRoute.id)
        .where(TrackRoute.collection_id == TrackCollection.id)
        .correlate(TrackCollection)
        .exists()
    )
    return select(
        TrackCollection.id,
        TrackCollection.name.label("title"),
        case(
            (collection_attachment("trail"), "trail"),
            (or_(collection_attachment("hike"), stage_use), "hike"),
            else_="unattached",
        ).label("status"),
        TrackCollection.direction,
    )


listings: dict[ListingResource, Callable[[], ListingQuery]] = {
    "hikes": _hikes,
    "locations": _locations,
    "regions": _regions,
    "achievements": _achievements,
    "photos": _photos,
    "page-locales": _pages,
    "track-collections": _tracks,
}


def _thumbnail(request: Request, row: dict[str, Any]) -> str | None:
    entity_id = str(row["id"])
    if cover_hash := row.get("cover_hash"):
        url = request.url_for("get_hike_cover_image", hike_id=entity_id)
        card_hash = row.get("card_hash")
        url = (
            url.include_query_params(variant="card", v=card_hash)
            if card_hash
            else url.include_query_params(v=cover_hash)
        )
        return f"{url.path}?{url.query}"
    if row.get("logo_hash"):
        return request.url_for("get_location_logo", location_id=entity_id).path
    if digest := row.get("photo_hash"):
        return request.url_for(
            "get_image", photo_id=entity_id, variant="thumbnail", digest=digest
        ).path
    return None


@router.get("/{resource}", response_model=Page[AdminListItem], openapi_extra={"x-admin-only": True})
def list_entities(
    request: Request,
    db: DatabaseSession,
    resource: ListingResource,
    q: Annotated[str, Query(max_length=120)] = "",
    sort: ListingSort = "title-asc",
    status: Annotated[str | None, Query(max_length=32)] = None,
    limit: Limit = 20,
    offset: Offset = 0,
    grouped: bool = False,
    entity_id: UUID | None = None,
) -> Page[AdminListItem]:
    listing = listings[resource]().subquery()
    columns = listing.c
    query = select(listing)
    if entity_id is not None:
        query = query.where(columns.id == entity_id)
    search_columns = [columns[key] for key in ("title", "context", "search_text") if key in columns]
    for term in q.split():
        query = query.where(
            or_(*(column.icontains(term, autoescape=True) for column in search_columns))
        )
    if status is not None and "status" in columns:
        query = query.where(cast(columns.status, String) == status)

    title = func.lower(func.nullif(func.trim(columns.title), ""))
    order = [title.desc().nulls_last() if sort == "title-desc" else title.asc().nulls_last()]
    if sort == "recent" and "start_at" in columns:
        order.insert(0, columns.start_at.desc().nulls_last())
    if grouped and resource == "hikes":
        order.insert(
            0,
            case((columns.status == "ongoing", 0), (columns.status == "planned", 1), else_=2).asc(),
        )
    if grouped and resource == "track-collections":
        order.insert(
            0, case((columns.status == "trail", 0), (columns.status == "hike", 1), else_=2).asc()
        )
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    items = []
    for result in db.execute(
        query.order_by(*order, columns.id).limit(limit).offset(offset)
    ).mappings():
        row = dict(result)
        row["thumbnail_url"] = _thumbnail(request, row)
        items.append(AdminListItem.model_validate(row))
    links = listing_relations(db, resource, [item.id for item in items])
    for item in items:
        item.relations = links.get(item.id, [])
    return Page(items=items, total=total, limit=limit, offset=offset)
