"""Named directory relationships, fetched in batches for one page of owners."""

from collections import defaultdict
from typing import Literal
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy import and_, literal, select, union_all
from sqlalchemy.orm import Session

from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.location import (
    HikingLocation,
    LocationCountry,
    LocationRegion,
    LocationTranslation,
)
from knut_vandrar_backend.models.stage import StageCompletion
from knut_vandrar_backend.models.track import TrackCollection, TrackRoute
from knut_vandrar_backend.translations.core import SOURCE_LOCALE


class ListingRelation(BaseModel):
    id: UUID
    name: str | None
    entity: Literal["hike", "trail", "hikingArea", "trackCollection"]
    role: Literal["location", "owner", "selected", "stages", "member", "owned"]
    parent_id: UUID | None = None
    countries: list[str] = []


_location_name = and_(
    LocationTranslation.location_id == HikingLocation.id,
    LocationTranslation.locale_code == SOURCE_LOCALE,
)
_hike_title = and_(HikeTranslation.hike_id == Hike.id, HikeTranslation.locale_code == SOURCE_LOCALE)


def _region_members(db: Session, ids: list[UUID], links: dict[UUID, list[ListingRelation]]) -> None:
    membership = (
        select(
            LocationRegion.region_id,
            HikingLocation.id,
            HikingLocation.kind,
            LocationTranslation.name,
        )
        .join_from(LocationRegion, HikingLocation, LocationRegion.location_id == HikingLocation.id)
        .outerjoin(LocationTranslation, _location_name)
        .where(LocationRegion.region_id.in_(ids))
    )
    countries: dict[UUID, list[str]] = defaultdict(list)
    for location, code in db.execute(
        select(LocationCountry.location_id, LocationCountry.country_code)
        .where(
            LocationCountry.location_id.in_(
                select(LocationRegion.location_id).where(LocationRegion.region_id.in_(ids))
            )
        )
        .order_by(LocationCountry.country_code)
    ):
        countries[location].append(code)
    for region, location, kind, name in db.execute(membership):
        links[region].append(
            ListingRelation(
                id=location,
                name=name,
                entity="trail" if kind == "trail" else "hikingArea",
                role="member",
                countries=countries[location],
            )
        )
    for region, location, hike, title in db.execute(
        select(LocationRegion.region_id, LocationRegion.location_id, Hike.id, HikeTranslation.title)
        .join_from(LocationRegion, Hike, Hike.location_id == LocationRegion.location_id)
        .outerjoin(HikeTranslation, _hike_title)
        .where(LocationRegion.region_id.in_(ids))
    ):
        links[region].append(
            ListingRelation(id=hike, name=title, entity="hike", role="member", parent_id=location)
        )


def _track_relationships(
    db: Session, ids: list[UUID], links: dict[UUID, list[ListingRelation]], *, by_hike: bool
) -> None:
    owner = Hike if by_hike else TrackCollection
    for key, location, kind, name in db.execute(
        select(owner.id, HikingLocation.id, HikingLocation.kind, LocationTranslation.name)
        .join_from(owner, HikingLocation, owner.location_id == HikingLocation.id)
        .outerjoin(LocationTranslation, _location_name)
        .where(owner.id.in_(ids))
    ):
        links[key].append(
            ListingRelation(
                id=location,
                name=name,
                entity="trail" if kind == "trail" else "hikingArea",
                role="location" if by_hike else "owner",
            )
        )
    # Restrict each role to the current page before joining names. Distinct
    # stage pairs keep a hike using several stages from appearing repeatedly.
    owned = select(
        TrackCollection.hike_id.label("hike"),
        TrackCollection.id.label("track"),
        literal("owned" if by_hike else "owner").label("role"),
    ).where(
        TrackCollection.hike_id.is_not(None),
        (TrackCollection.hike_id if by_hike else TrackCollection.id).in_(ids),
    )
    selected = select(Hike.id, Hike.track_collection_id, literal("selected")).where(
        Hike.track_collection_id.is_not(None),
        (Hike.id if by_hike else Hike.track_collection_id).in_(ids),
    )
    stages = (
        select(StageCompletion.hike_id, TrackRoute.collection_id, literal("stages"))
        .join(TrackRoute, StageCompletion.track_id == TrackRoute.id)
        .where((StageCompletion.hike_id if by_hike else TrackRoute.collection_id).in_(ids))
        .distinct()
    )
    pairs = union_all(owned, selected, stages).subquery()
    if by_hike:
        related = select(
            pairs.c.hike, TrackCollection.id, TrackCollection.name, pairs.c.role
        ).join_from(pairs, TrackCollection, TrackCollection.id == pairs.c.track)
    else:
        related = (
            select(pairs.c.track, Hike.id, HikeTranslation.title, pairs.c.role)
            .join_from(pairs, Hike, Hike.id == pairs.c.hike)
            .outerjoin(HikeTranslation, _hike_title)
        )
    for key, entity_id, name, role in db.execute(related):
        links[key].append(
            ListingRelation(
                id=entity_id,
                name=name,
                entity="trackCollection" if by_hike else "hike",
                role=role,
            )
        )


def listing_relations(
    db: Session, resource: str, ids: list[UUID]
) -> dict[UUID, list[ListingRelation]]:
    links: dict[UUID, list[ListingRelation]] = defaultdict(list)
    if not ids or resource not in {"hikes", "regions", "track-collections"}:
        return links
    if resource == "regions":
        _region_members(db, ids, links)
    else:
        _track_relationships(db, ids, links, by_hike=resource == "hikes")
    for group in links.values():
        group.sort(key=lambda link: ((link.name or "").casefold(), link.id, link.role))
    return links
