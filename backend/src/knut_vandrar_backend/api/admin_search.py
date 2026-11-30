"""Authenticated discovery across named entities and their direct relationships."""

from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import String, and_, case, cast, func, literal, or_, select, union_all

from knut_vandrar_backend.api.admin_listings import DatabaseSession, ListingQuery, listings
from knut_vandrar_backend.api.auth import require_admin_auth
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import HikeAchievement, LocationRegion
from knut_vandrar_backend.models.photo import Photo
from knut_vandrar_backend.models.stage import StageCompletion
from knut_vandrar_backend.models.track import TrackCollection, TrackRoute

router = APIRouter(
    prefix="/api/admin-search", tags=["admin"], dependencies=[Depends(require_admin_auth)]
)
Entity = Literal[
    "hike", "trail", "hikingArea", "region", "trackCollection", "page", "photo", "achievement"
]


class SearchLink(BaseModel):
    entity: Entity
    id: UUID
    title: str | None
    hike_id: UUID | None


class SearchHit(SearchLink):
    locale: str | None
    name_match: bool
    related: SearchLink | None


def _nodes() -> ListingQuery:
    identities = {
        "hikes": "hike",
        "regions": "region",
        "track-collections": "trackCollection",
        "photos": "photo",
        "achievements": "achievement",
        "page-locales": "page",
    }
    queries = []
    for resource, listing in listings.items():
        row = listing().subquery()
        entity = (
            case((row.c.status == "area", "hikingArea"), else_="trail")
            if resource == "locations"
            else literal(identities[resource])
        )
        locale = row.c.status if resource == "page-locales" else literal(None, String)
        owner = row.c.get("hike_id", cast(None, Hike.id.type))
        queries.append(
            select(
                row.c.id,
                row.c.title,
                literal(resource).label("resource"),
                entity.label("entity"),
                owner.label("hike_id"),
                locale.label("locale"),
            )
        )
    return select(union_all(*queries).subquery())


def _edges() -> ListingQuery:
    # Each edge is traversable in both directions. Multiple completed stages can
    # refer to the same template, so collapse duplicate pairs before joining names.
    pairs = union_all(
        select(
            literal("hikes").label("src"),
            Hike.id.label("src_id"),
            literal("locations").label("dst"),
            Hike.location_id.label("dst_id"),
        ),
        select(
            literal("locations"),
            LocationRegion.location_id,
            literal("regions"),
            LocationRegion.region_id,
        ),
        select(
            literal("track-collections"),
            TrackCollection.id,
            literal("locations"),
            TrackCollection.location_id,
        ),
        select(
            literal("track-collections"),
            TrackCollection.id,
            literal("hikes"),
            TrackCollection.hike_id,
        ),
        select(literal("hikes"), Hike.id, literal("track-collections"), Hike.track_collection_id),
        select(
            literal("hikes"),
            StageCompletion.hike_id,
            literal("track-collections"),
            TrackRoute.collection_id,
        ).join(TrackRoute, StageCompletion.track_id == TrackRoute.id),
        select(literal("photos"), Photo.id, literal("hikes"), Photo.hike_id),
        select(
            literal("achievements"), HikeAchievement.id, literal("hikes"), HikeAchievement.hike_id
        ),
    ).cte("pairs")
    forward = select(pairs).where(pairs.c.dst_id.is_not(None))
    reverse = select(pairs.c.dst, pairs.c.dst_id, pairs.c.src, pairs.c.src_id).where(
        pairs.c.dst_id.is_not(None)
    )
    return select(forward.union(reverse).subquery())


@router.get("", response_model=list[SearchHit])
def search(
    db: DatabaseSession,
    q: Annotated[str, Query(min_length=1, max_length=120)],
    limit: Annotated[int, Query(ge=1, le=25)] = 8,
) -> list[SearchHit]:
    term = q.strip().lower()
    if not term:
        return []
    nodes = _nodes().cte("nodes")
    edges = _edges().cte("edges")
    other = nodes.alias("related")
    own = func.lower(nodes.c.title).contains(term, autoescape=True)
    linked = func.lower(other.c.title).contains(term, autoescape=True)
    # Keep one representative named relationship, preferring the one that matched.
    candidates = (
        select(
            nodes,
            own.label("name_match"),
            other.c.entity.label("rel_entity"),
            other.c.id.label("rel_id"),
            other.c.title.label("rel_title"),
            other.c.hike_id.label("rel_hike_id"),
            func.row_number()
            .over(
                partition_by=(nodes.c.resource, nodes.c.id),
                order_by=(case((linked, 0), else_=1), func.lower(other.c.title), other.c.id),
            )
            .label("choice"),
        )
        .select_from(nodes)
        .outerjoin(edges, and_(edges.c.src == nodes.c.resource, edges.c.src_id == nodes.c.id))
        .outerjoin(other, and_(other.c.resource == edges.c.dst, other.c.id == edges.c.dst_id))
        .where(or_(own, linked))
        .subquery()
    )
    ordering = (
        case((candidates.c.name_match, 0), else_=1),
        func.lower(candidates.c.title),
        candidates.c.id,
    )
    ranked = (
        select(
            candidates,
            func.row_number()
            .over(partition_by=candidates.c.entity, order_by=ordering)
            .label("rank"),
        )
        .where(candidates.c.choice == 1)
        .subquery()
    )
    hits = []
    for row in db.execute(
        select(ranked).where(ranked.c.rank <= limit).order_by(ranked.c.entity, ranked.c.rank)
    ).mappings():
        related = (
            SearchLink(
                entity=row["rel_entity"],
                id=row["rel_id"],
                title=row["rel_title"],
                hike_id=row["rel_hike_id"],
            )
            if row["rel_id"] and row["rel_title"]
            else None
        )
        hits.append(
            SearchHit(
                entity=row["entity"],
                id=row["id"],
                title=row["title"],
                hike_id=row["hike_id"],
                locale=row["locale"],
                name_match=bool(row["name_match"]),
                related=related,
            )
        )
    return hits
