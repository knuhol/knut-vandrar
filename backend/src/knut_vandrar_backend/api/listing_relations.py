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
    LocationTranslation,
)
from knut_vandrar_backend.models.track import TrackCollection
from knut_vandrar_backend.translations.core import SOURCE_LOCALE


class ListingRelation(BaseModel):
    id: UUID
    name: str | None
    entity: Literal["hike", "trail", "hikingArea", "trackCollection"]
    role: Literal["location", "owner", "selected", "owned"]
    countries: list[str] = []


_location_name = and_(
    LocationTranslation.location_id == HikingLocation.id,
    LocationTranslation.locale_code == SOURCE_LOCALE,
)
_hike_title = and_(HikeTranslation.hike_id == Hike.id, HikeTranslation.locale_code == SOURCE_LOCALE)


def listing_relations(
    db: Session, resource: str, ids: list[UUID]
) -> dict[UUID, list[ListingRelation]]:
    links: dict[UUID, list[ListingRelation]] = defaultdict(list)
    if not ids or resource not in {"hikes", "track-collections"}:
        return links

    by_hike = resource == "hikes"
    _location_links(db, ids, links, by_hike=by_hike)
    _track_links(db, ids, links, by_hike=by_hike)

    for group in links.values():
        group.sort(key=lambda link: ((link.name or "").casefold(), link.id, link.role))

    return links


def _location_links(
    db: Session, ids: list[UUID], links: dict[UUID, list[ListingRelation]], *, by_hike: bool
) -> None:
    owner: type[Hike] | type[TrackCollection]
    location_role: Literal["location", "owner"]
    if by_hike:
        owner = Hike
        location_role = "location"
    else:
        owner = TrackCollection
        location_role = "owner"

    location_kind: Literal["trail", "hikingArea"]
    for key, location, kind, name in db.execute(
        select(owner.id, HikingLocation.id, HikingLocation.kind, LocationTranslation.name)
        .join_from(owner, HikingLocation, owner.location_id == HikingLocation.id)
        .outerjoin(LocationTranslation, _location_name)
        .where(owner.id.in_(ids))
    ):
        if kind == "trail":
            location_kind = "trail"
        else:
            location_kind = "hikingArea"

        links[key].append(
            ListingRelation(
                id=location,
                name=name,
                entity=location_kind,
                role=location_role,
            )
        )


def _track_links(
    db: Session, ids: list[UUID], links: dict[UUID, list[ListingRelation]], *, by_hike: bool
) -> None:
    """Restrict each role to the page before joining names, including both roles for one pair."""
    related_type: Literal["trackCollection", "hike"]
    if by_hike:
        owned_on_page = selected_on_page = Hike.id.in_(ids)
        ownership = "owned"
        related_type = "trackCollection"
    else:
        owned_on_page = TrackCollection.id.in_(ids)
        selected_on_page = Hike.track_collection_id.in_(ids)
        ownership = "owner"
        related_type = "hike"

    owned = (
        select(
            TrackCollection.hike_id.label("hike"),
            TrackCollection.id.label("track"),
            literal(ownership).label("role"),
        )
        .join(Hike, Hike.id == TrackCollection.hike_id)
        .where(owned_on_page)
    )
    selected = select(Hike.id, Hike.track_collection_id, literal("selected")).where(
        Hike.track_collection_id.is_not(None),
        selected_on_page,
    )
    pairs = union_all(owned, selected).subquery()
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
                entity=related_type,
                role=role,
            )
        )
