"""Authenticated discovery across named entities and their direct relationships."""

from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import String, and_, case, cast, func, literal, or_, select, union_all

from knut_vandrar_backend.api.admin_listings import DatabaseSession, ListingQuery, listings
from knut_vandrar_backend.api.auth import require_admin_auth
from knut_vandrar_backend.database.search_text import search_text, search_text_column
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
    # Primary entities link in both directions. Multiple completed stages can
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
        pairs.c.dst_id.is_not(None), pairs.c.src.not_in(("photos", "achievements"))
    )
    return select(forward.union(reverse).subquery())


@router.get("", response_model=list[SearchHit])
def search(
    db: DatabaseSession,
    q: Annotated[str, Query(min_length=1, max_length=120)],
    limit: Annotated[int, Query(ge=1, le=25)] = 8,
) -> list[SearchHit]:
    term = search_text(q).strip()
    if not term:
        return []
    directory = _nodes().subquery()
    key = search_text_column(directory.c.title, db.get_bind().dialect.name)
    nodes = select(directory, key.label("search_key")).cte("nodes")
    edges = _edges().cte("edges")
    other = nodes.alias("related")
    own = nodes.c.search_key.contains(term, autoescape=True)
    linked = other.c.search_key.contains(term, autoescape=True)
    children = ("photo", "achievement")
    match_rank = case(
        (nodes.c.search_key == term, 0),
        (own, 1),
        (other.c.search_key == term, 2),
        else_=3,
    )
    # Hike children are discoverable by their own names. Keep the parent as
    # context, without expanding a matching hike into its entire gallery.
    candidates = (
        select(
            nodes,
            own.label("name_match"),
            match_rank.label("relevance"),
            other.c.entity.label("rel_entity"),
            other.c.id.label("rel_id"),
            other.c.title.label("rel_title"),
            other.c.hike_id.label("rel_hike_id"),
            func.row_number()
            .over(
                partition_by=(nodes.c.resource, nodes.c.id),
                order_by=(
                    match_rank,
                    case((linked, 0), else_=1),
                    func.lower(other.c.title),
                    other.c.id,
                ),
            )
            .label("choice"),
        )
        .select_from(nodes)
        .outerjoin(edges, and_(edges.c.src == nodes.c.resource, edges.c.src_id == nodes.c.id))
        .outerjoin(
            other,
            and_(
                other.c.resource == edges.c.dst,
                other.c.id == edges.c.dst_id,
            ),
        )
        .where(or_(own, and_(nodes.c.entity.not_in(children), linked)))
        .subquery()
    )
    ordering = (
        candidates.c.relevance,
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
    # Resolve equally relevant groups in workspace order. The first result
    # determines the position of each group in the UI.
    group_priority = case(
        {
            name: index
            for index, name in enumerate(
                ("hike", "trail", "hikingArea", "trackCollection", "region", "page", *children)
            )
        },
        value=ranked.c.entity,
        else_=8,
    )
    hits = []
    for row in db.execute(
        select(ranked)
        .where(ranked.c.rank <= limit)
        .order_by(ranked.c.relevance, group_priority, ranked.c.rank)
    ).mappings():
        related = (
            SearchLink(
                entity=row["rel_entity"],
                id=row["rel_id"],
                title=row["rel_title"],
                hike_id=row["rel_hike_id"],
            )
            if row["rel_id"] and row["rel_title"] and (not row["name_match"] or row["hike_id"])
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
