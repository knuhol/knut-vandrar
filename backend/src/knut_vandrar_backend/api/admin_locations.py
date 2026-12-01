"""Location directory and on-demand, directly owned relationships."""

from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.auth import require_admin_auth
from knut_vandrar_backend.api.schemas.pagination import Limit, Offset, Page
from knut_vandrar_backend.database.dependencies import get_db
from knut_vandrar_backend.models.enums import LocationKind
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.location import (
    HikingLocation,
    LocationCountry,
    LocationRegion,
    LocationTranslation,
    RegionTranslation,
)
from knut_vandrar_backend.models.track import TrackCollection
from knut_vandrar_backend.translations.core import SOURCE_LOCALE

router = APIRouter(
    prefix="/api/admin-listings/locations",
    tags=["admin"],
    dependencies=[Depends(require_admin_auth)],
)
DatabaseSession = Annotated[Session, Depends(get_db)]


class NamedLocationLink(BaseModel):
    id: UUID
    name: str | None


class AdminLocationRow(NamedLocationLink):
    kind: LocationKind
    country_codes: list[str] = Field(default_factory=list)
    regions: list[NamedLocationLink] = Field(default_factory=list)
    hike_count: int = 0
    track_collection_count: int = 0


@router.get("/directory", openapi_extra={"x-admin-only": True})
def location_directory(
    db: DatabaseSession, limit: Limit = 100, offset: Offset = 0, entity_id: UUID | None = None
) -> Page[AdminLocationRow]:
    query = (
        select(HikingLocation.id, HikingLocation.kind, LocationTranslation.name)
        .outerjoin(
            LocationTranslation,
            and_(
                LocationTranslation.location_id == HikingLocation.id,
                LocationTranslation.locale_code == SOURCE_LOCALE,
            ),
        )
        .order_by(func.lower(LocationTranslation.name).nulls_last(), HikingLocation.id)
        .limit(limit)
        .offset(offset)
    )
    count_query = select(func.count()).select_from(HikingLocation)
    if entity_id is not None:
        query = query.where(HikingLocation.id == entity_id)
        count_query = count_query.where(HikingLocation.id == entity_id)
    total = db.scalar(count_query) or 0
    rows = {row.id: AdminLocationRow.model_validate(row) for row in db.execute(query).mappings()}
    if rows:
        ids = list(rows)
        for location_id, code in db.execute(
            select(LocationCountry.location_id, LocationCountry.country_code)
            .where(LocationCountry.location_id.in_(ids))
            .order_by(LocationCountry.country_code)
        ):
            rows[location_id].country_codes.append(code)
        for location_id, region_id, name in db.execute(
            select(LocationRegion.location_id, LocationRegion.region_id, RegionTranslation.name)
            .outerjoin(
                RegionTranslation,
                and_(
                    RegionTranslation.region_id == LocationRegion.region_id,
                    RegionTranslation.locale_code == SOURCE_LOCALE,
                ),
            )
            .where(LocationRegion.location_id.in_(ids))
            .order_by(func.lower(RegionTranslation.name).nulls_last(), LocationRegion.region_id)
        ):
            rows[location_id].regions.append(NamedLocationLink(id=region_id, name=name))
        for owner_id, count in db.execute(
            select(Hike.location_id, func.count())
            .where(Hike.location_id.in_(ids))
            .group_by(Hike.location_id)
        ):
            if owner_id is not None:
                rows[owner_id].hike_count = count
        for owner_id, count in db.execute(
            select(TrackCollection.location_id, func.count())
            .where(TrackCollection.location_id.in_(ids))
            .group_by(TrackCollection.location_id)
        ):
            if owner_id is not None:
                rows[owner_id].track_collection_count = count
    return Page(items=list(rows.values()), total=total, offset=offset, limit=limit)


@router.get("/{location_id}/{relation}", openapi_extra={"x-admin-only": True})
def location_links(
    db: DatabaseSession,
    location_id: UUID,
    relation: Literal["hikes", "track-collections"],
    limit: Limit = 100,
    offset: Offset = 0,
) -> Page[NamedLocationLink]:
    if relation == "hikes":
        query = (
            select(Hike.id, HikeTranslation.title.label("name"))
            .outerjoin(
                HikeTranslation,
                and_(
                    HikeTranslation.hike_id == Hike.id, HikeTranslation.locale_code == SOURCE_LOCALE
                ),
            )
            .where(Hike.location_id == location_id)
        )
    else:
        query = select(TrackCollection.id, TrackCollection.name.label("name")).where(
            TrackCollection.location_id == location_id
        )
    links = query.subquery()
    total = db.scalar(select(func.count()).select_from(links)) or 0
    page = (
        select(links)
        .order_by(func.lower(links.c.name).nulls_last(), links.c.id)
        .limit(limit)
        .offset(offset)
    )
    return Page(
        items=[NamedLocationLink.model_validate(row) for row in db.execute(page).mappings()],
        total=total,
        offset=offset,
        limit=limit,
    )
