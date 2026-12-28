"""Public location collection, destination and recommendations, with separate draft access."""

import logging
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import ColumnElement, and_, func, select
from sqlalchemy.orm import Session, defer, joinedload, selectinload

from knut_vandrar_backend.api.auth import require_admin_auth
from knut_vandrar_backend.api.location_photos import photo_read
from knut_vandrar_backend.api.location_reads import read_locations
from knut_vandrar_backend.api.locations import DatabaseSession, require_location
from knut_vandrar_backend.api.schemas.destination import (
    AreaGeometry,
    AssociatedHike,
    Destination,
    Locale,
    LocationAvailability,
    LocationCollectionFilters,
    LocationFilters,
    Recommendations,
    TrailGeometry,
)
from knut_vandrar_backend.locations.classification import TERRAIN, WAYMARKING, Terrain
from knut_vandrar_backend.locations.discovery import failures, recommendations
from knut_vandrar_backend.locations.publication import available_covers, usable_photo
from knut_vandrar_backend.maps.geometry import TrackSegment, segments, track_bytes
from knut_vandrar_backend.media.photos import REQUIRED_VARIANTS
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.location import HikingLocation, LocationTranslation
from knut_vandrar_backend.models.location_photo import (
    LocationPhoto,
    LocationPhotoPosition,
    LocationPhotoTranslation,
)
from knut_vandrar_backend.models.photo import Photo
from knut_vandrar_backend.models.reference import Language
from knut_vandrar_backend.models.track import TrackRoute
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.translations.fields import SOURCE
from knut_vandrar_backend.translations.public import location_missing, public_hike

router = APIRouter(prefix="/api/locations", tags=["locations"])


def visible_locations(db: Session, locale: Locale) -> ColumnElement[bool]:
    enabled = select(Language.code).where(Language.code == locale, Language.enabled).exists()
    return and_(HikingLocation.published, enabled, ~location_missing(db, HikingLocation.id, locale))


def attach_covers(
    db: Session, items: dict[UUID, Destination], locale: str, *, preview: bool = False
) -> None:
    for key, photo_id in available_covers(db, items.keys(), allow_drafts=preview).items():
        items[key].cover_id = photo_id
        items[key].cover_url = f"/api/locations/{key}/cover-image?locale={locale}"


def attach_photos(
    db: Session, items: dict[UUID, Destination], locale: str, *, preview: bool = False
) -> None:
    visible = LocationPhoto.location_id.in_(items.keys()) & usable_photo(allow_drafts=preview)
    counts = (
        select(LocationPhoto.location_id, func.count())
        .where(visible)
        .group_by(LocationPhoto.location_id)
    )
    for key, count in db.execute(counts):
        items[key].gallery_count = count
    attach_covers(db, items, locale, preview=preview)
    # Featured slots have their own presentation order but report the same public
    # gallery indices as /photos. Rank only eligible rows so hidden slots stay private.
    positions = (
        select(
            LocationPhoto.id,
            (
                func.row_number().over(
                    partition_by=LocationPhoto.location_id,
                    order_by=func.coalesce(
                        LocationPhotoPosition.sort_order, LocationPhoto.sort_order
                    ),
                )
                - 1
            ).label("position"),
        )
        .outerjoin(
            LocationPhotoPosition,
            and_(
                LocationPhotoPosition.location_id == LocationPhoto.location_id,
                LocationPhotoPosition.source_id == LocationPhoto.source_id,
            ),
        )
        .where(visible)
        .subquery()
    )
    featured = (
        select(LocationPhoto, LocationPhotoTranslation, positions.c.position)
        .join(positions, positions.c.id == LocationPhoto.id)
        .outerjoin(
            LocationPhotoTranslation,
            and_(
                LocationPhotoTranslation.photo_id == LocationPhoto.id,
                LocationPhotoTranslation.locale_code == locale,
            ),
        )
        .where(LocationPhoto.featured_slot.is_not(None))
        .options(
            selectinload(LocationPhoto.derivatives),
            joinedload(LocationPhoto.source).selectinload(Photo.derivatives),
        )
        .order_by(LocationPhoto.featured_slot)
    )
    for photo, translation, position in db.execute(featured):
        media = photo.source or photo
        if not REQUIRED_VARIANTS.issubset(media.derivatives):
            logging.getLogger(__name__).warning(
                "Location %s featured photo %s lacks required derivative metadata. Restore from a verified backup.",
                photo.location_id,
                photo.id,
            )
            continue
        items[photo.location_id].featured.append(
            photo_read(photo.location_id, photo, media, translation, locale, position=position)
        )


def attach_hikes(db: Session, items: dict[UUID, Destination], locale: str) -> None:
    query = (
        select(
            Hike.location_id,
            Hike.id,
            Hike.status,
            Hike.actual_end_at,
            Hike.time_zone,
            HikeTranslation.title,
            HikeTranslation.slug,
        )
        .join(HikeTranslation, HikeTranslation.hike_id == Hike.id)
        .where(
            Hike.location_id.in_(items.keys()),
            public_hike(locale),
            HikeTranslation.locale_code == locale,
        )
        .order_by(Hike.actual_end_at.desc().nulls_last(), Hike.id)
    )
    for row in db.execute(query):
        if row.location_id:
            items[row.location_id].hikes.append(
                AssociatedHike.model_validate(row, from_attributes=True)
            )


def attach_routes(db: Session, items: dict[UUID, Destination]) -> None:
    routes = {
        item.location.main_template_id: item
        for item in items.values()
        if item.location.main_template_id
    }
    for key, geometry in trail_geometries(db, set(routes)).items():
        routes[key].geometry = geometry


def trail_geometries(db: Session, template_ids: set[UUID]) -> dict[UUID, TrailGeometry]:
    if not template_ids:
        return {}
    lines: dict[UUID, list[TrackSegment]] = {}
    stages = (
        select(TrackRoute)
        .where(TrackRoute.collection_id.in_(template_ids))
        .order_by(TrackRoute.position)
    )
    unavailable = set()
    for stage in db.scalars(stages):
        if stage.collection_id in unavailable:
            continue
        try:
            parts = segments(track_bytes(settings.media_root, stage.digest))
            if not parts:
                raise ValueError("Empty route stage")
        except (ValueError, OSError):
            logging.getLogger(__name__).warning(
                "Trail template %s has unavailable GPX media at stage %s",
                stage.collection_id,
                stage.id,
            )
            unavailable.add(stage.collection_id)
            lines.pop(stage.collection_id, None)
            continue
        if stage.reverse_geometry:
            parts.reverse()
            for part in parts:
                part.reverse()
        lines.setdefault(stage.collection_id, []).extend(parts)

    return {key: TrailGeometry(coordinates=coordinates) for key, coordinates in lines.items()}


def destinations(
    db: Session,
    request: Request,
    criteria: LocationFilters,
    location_id: UUID | None = None,
    *,
    preview: bool = False,
    view: Literal["full", "cards", "seasonal"] = "full",
) -> list[Destination]:
    locale = criteria.locale
    query = select(HikingLocation)
    if view != "full":
        query = query.options(defer(HikingLocation.polygon, raiseload=True))
    if location_id:
        query = query.where(HikingLocation.id == location_id)
    if not preview:
        query = query.where(visible_locations(db, locale))
    entities = db.scalars(query).all()
    if not entities:
        if location_id:
            raise HTTPException(404, "Location not found")
        return []
    locations = read_locations(db, entities, request, [locale])
    items = {}
    for entity in entities:
        key = entity.id
        location = locations[key, locale]
        terrain = next((TERRAIN[tag.id] for tag in location.tags if tag.id in TERRAIN), None)
        waymarking = next(
            (WAYMARKING[tag.id] for tag in location.tags if tag.id in WAYMARKING), None
        )
        fallback = terrain or Terrain.LOWLAND
        item = Destination(
            location=location,
            terrain=terrain,
            waymarking=waymarking,
            gallery_url=f"/api/locations/{key}/photos?locale={locale}",
            cover_url=f"/api/hikes/fallback/cover-image?terrain={fallback}",
            area_m2=entity.area_m2,
        )
        if view == "full" and entity.polygon:
            item.geometry = AreaGeometry.model_validate(entity.polygon)
        item.failures = failures(item, criteria)
        item.matches = not item.failures
        items[key] = item
    if view == "full":
        attach_photos(db, items, locale, preview=preview)
        attach_hikes(db, items, locale)
        attach_routes(db, items)
    elif view == "cards":
        attach_covers(db, items, locale)

    return sorted(
        items.values(), key=lambda item: (item.location.name.casefold(), item.location.id)
    )


@router.get("/collection")
def collection(
    request: Request, db: DatabaseSession, criteria: Annotated[LocationCollectionFilters, Query()]
) -> list[Destination]:
    if criteria.cards_only:
        return destinations(db, request, criteria, view="cards")

    return destinations(db, request, criteria)


@router.get("/collection-geometry")
def collection_geometry(
    db: DatabaseSession, locale: Locale = "en"
) -> dict[UUID, AreaGeometry | TrailGeometry]:
    rows = db.execute(
        select(HikingLocation.id, HikingLocation.polygon, HikingLocation.main_template_id).where(
            visible_locations(db, locale)
        )
    ).all()
    templates = {row.main_template_id for row in rows if row.main_template_id is not None}
    trails = trail_geometries(db, templates)
    geometries: dict[UUID, AreaGeometry | TrailGeometry] = {}
    for key, polygon, template_id in rows:
        if template_id is not None and template_id in trails:
            geometries[key] = trails[template_id]
        elif polygon:
            geometries[key] = AreaGeometry.model_validate(polygon)

    return geometries


@router.get("/recommendations")
def recommended_locations(
    request: Request, db: DatabaseSession, locale: Locale = "en"
) -> Recommendations:
    items = destinations(db, request, LocationFilters(locale=locale), view="seasonal")
    titles = {
        key: name
        for key, name in db.execute(
            select(LocationTranslation.location_id, LocationTranslation.name)
            .join(HikingLocation)
            .where(HikingLocation.published, LocationTranslation.locale_code == SOURCE)
        )
    }
    month = datetime.now(ZoneInfo("Europe/Stockholm")).month
    season, selected = recommendations(items, month, titles)
    if selected:
        chosen = {item.location.id: item for item in selected}
        attach_photos(db, chosen, locale)
        attach_hikes(db, chosen, locale)

    return Recommendations(season=season, locations=selected)


@router.get("/{location_id}/destination")
def destination(
    location_id: UUID, request: Request, db: DatabaseSession, locale: Locale = "en"
) -> Destination:
    return destinations(db, request, LocationFilters(locale=locale), location_id)[0]


@router.get(
    "/{location_id}/preview",
    dependencies=[Depends(require_admin_auth)],
    openapi_extra={"x-admin-only": True},
)
def preview_destination(
    location_id: UUID, request: Request, db: DatabaseSession, locale: Locale = "en"
) -> Destination:
    return destinations(db, request, LocationFilters(locale=locale), location_id, preview=True)[0]


@router.get(
    "/{location_id}/availability",
    dependencies=[Depends(require_admin_auth)],
    openapi_extra={"x-admin-only": True},
)
def availability(location_id: UUID, db: DatabaseSession) -> LocationAvailability:
    location = require_location(db, location_id)
    locales: tuple[Locale, ...] = ("cs", "en", "sv")
    enabled = set(db.scalars(select(Language.code).where(Language.enabled)))
    preview = [
        locale
        for locale in locales
        if not db.scalar(select(location_missing(db, location_id, locale)))
    ]

    return LocationAvailability(
        id=location_id,
        published=location.published,
        preview_locales=preview,
        public_locales=[locale for locale in preview if location.published and locale in enabled],
    )
