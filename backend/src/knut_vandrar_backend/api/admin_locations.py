"""Location directory and on-demand, directly owned relationships."""

from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import ColumnElement, and_, func, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.auth import require_admin_auth
from knut_vandrar_backend.api.schemas.pagination import Limit, Offset, Page
from knut_vandrar_backend.database.dependencies import (
    get_db,
    has_published_hikes,
    location_is_public,
)
from knut_vandrar_backend.models.enums import LocationKind
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.location import (
    HikingLocation,
    LocationCountry,
    LocationTranslation,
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
    published: bool
    country_codes: list[str] = Field(default_factory=list)
    has_published_hikes: bool
    hike_count: int = 0
    track_collection_count: int = 0
    single_hike: NamedLocationLink | None = None
    single_track_collection: NamedLocationLink | None = None


@router.get("/directory", openapi_extra={"x-admin-only": True})
def location_directory(
    db: DatabaseSession, limit: Limit = 100, offset: Offset = 0, entity_id: UUID | None = None
) -> Page[AdminLocationRow]:
    query = (
        select(
            HikingLocation.id,
            HikingLocation.kind,
            LocationTranslation.name,
            location_is_public(HikingLocation.id).label("published"),
            has_published_hikes(HikingLocation.id).label("has_published_hikes"),
        )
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
        # Load the directly navigable cards in bounded batches. Larger collections stay on demand.
        for owner_id, ident, name in db.execute(
            select(Hike.location_id, Hike.id, HikeTranslation.title)
            .outerjoin(HikeTranslation, hike_name_join())
            .where(Hike.location_id.in_([key for key, row in rows.items() if row.hike_count == 1]))
        ):
            if owner_id is not None:
                rows[owner_id].single_hike = NamedLocationLink(id=ident, name=name)
        for owner_id, ident, name in db.execute(
            select(TrackCollection.location_id, TrackCollection.id, TrackCollection.name).where(
                TrackCollection.location_id.in_(
                    [key for key, row in rows.items() if row.track_collection_count == 1]
                )
            )
        ):
            if owner_id is not None:
                rows[owner_id].single_track_collection = NamedLocationLink(id=ident, name=name)

    return Page(items=list(rows.values()), total=total, offset=offset, limit=limit)


def hike_name_join() -> ColumnElement[bool]:
    return and_(HikeTranslation.hike_id == Hike.id, HikeTranslation.locale_code == SOURCE_LOCALE)


@router.get("/{location_id}/{relation}", openapi_extra={"x-admin-only": True})
def location_links(
    db: DatabaseSession,
    location_id: UUID,
    relation: Literal["hikes", "track-collections"],
    limit: Limit = 100,
    offset: Offset = 0,
    query: str = "",
) -> Page[NamedLocationLink]:
    if relation == "hikes":
        rows = (
            select(Hike.id, HikeTranslation.title.label("name"))
            .outerjoin(HikeTranslation, hike_name_join())
            .where(Hike.location_id == location_id)
        )
    else:
        rows = select(TrackCollection.id, TrackCollection.name.label("name")).where(
            TrackCollection.location_id == location_id
        )
    links = rows.subquery()
    if term := query.strip():
        links = select(links).where(links.c.name.icontains(term, autoescape=True)).subquery()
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
