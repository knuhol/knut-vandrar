"""Authenticated discovery across named entities and their direct relationships."""

from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import RowMapping, String, and_, case, cast, func, literal, or_, select, union_all
from sqlalchemy.sql import ColumnElement

from knut_vandrar_backend.api.admin_listings import DatabaseSession, ListingQuery, listings
from knut_vandrar_backend.api.auth import require_admin_auth
from knut_vandrar_backend.api.schemas.tag import TagUsageSummary
from knut_vandrar_backend.api.tag_registry import usage_summaries
from knut_vandrar_backend.database.search_text import search_text, search_text_column
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import HikeAchievement
from knut_vandrar_backend.models.photo import Photo
from knut_vandrar_backend.models.stage import StageCompletion
from knut_vandrar_backend.models.tag import HikeTag, LocationTag, TagTranslation
from knut_vandrar_backend.models.track import TrackCollection, TrackRoute
from knut_vandrar_backend.translations.fields import FIELDS_BY_OWNER, SOURCE, STORES, TARGETS

router = APIRouter(
    prefix="/api/admin-search", tags=["admin"], dependencies=[Depends(require_admin_auth)]
)
Entity = Literal[
    "hike", "trail", "hikingArea", "tag", "trackCollection", "page", "photo", "achievement"
]


class SearchLink(BaseModel):
    entity: Entity
    id: UUID
    title: str | None
    hike_id: UUID | None
    matched_text: str | None = None
    matched_locale: str | None = None


class SearchHit(SearchLink):
    locale: str | None
    name_match: bool
    related: SearchLink | None
    tag_usage: list[TagUsageSummary] = Field(default_factory=list)


def _nodes() -> ListingQuery:
    identities = {
        "hikes": "hike",
        "track-collections": "trackCollection",
        "photos": "photo",
        "achievements": "achievement",
        "page-locales": "page",
    }
    queries = []
    for resource, listing in listings.items():
        row = listing().subquery()

        entity: ColumnElement[str]
        if resource == "locations":
            entity = case((row.c.status == "area", "hikingArea"), else_="trail")
        else:
            entity = literal(identities[resource])

        if resource == "page-locales":
            locale = row.c.status
        else:
            locale = literal(None, String)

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

    queries.append(
        select(
            TagTranslation.tag_id,
            TagTranslation.name,
            literal("tags"),
            literal("tag"),
            cast(None, Hike.id.type),
            literal(None, String),
        ).where(TagTranslation.locale_code == SOURCE)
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
        select(literal("hikes"), HikeTag.hike_id, literal("tags"), HikeTag.tag_id),
        select(literal("locations"), LocationTag.location_id, literal("tags"), LocationTag.tag_id),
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


def _matching_names(nodes: Any, term: str, dialect: str) -> Any:
    names = [
        select(
            nodes.c.resource,
            nodes.c.id,
            nodes.c.title.label("name"),
            literal(None, String).label("language"),
        )
    ]
    for kind, store in STORES.items():
        eligible = [field for field in FIELDS_BY_OWNER[kind] if field.searchable]

        if store.projected_search_name:
            expressions = [store.search_name()]
        else:
            expressions = [getattr(store.row, field.name) for field in eligible]

        for expression in expressions:
            names.append(
                select(
                    literal(store.directory),
                    getattr(store.row, store.owner_key),
                    expression,
                    case((store.row.locale_code == SOURCE, None), else_=store.row.locale_code),
                ).where(store.row.locale_code.in_((SOURCE, *TARGETS)))
            )

    texts = union_all(*names).subquery("searchable_names")
    normalized = search_text_column(texts.c.name, dialect)
    exact = normalized == term
    ranked = (
        select(
            texts,
            exact.label("exact"),
            func.row_number()
            .over(
                partition_by=(texts.c.resource, texts.c.id),
                order_by=(
                    case((exact, 0), else_=1),
                    case((texts.c.language.is_(None), 0), (texts.c.language == "sv", 1), else_=2),
                    texts.c.name,
                ),
            )
            .label("choice"),
        )
        .where(normalized.contains(term, autoescape=True))
        .subquery()
    )

    return select(ranked).where(ranked.c.choice == 1).cte("matched_names")


@router.get("", response_model=list[SearchHit], openapi_extra={"x-admin-only": True})
def search(
    db: DatabaseSession,
    q: Annotated[str, Query(min_length=1, max_length=120)],
    limit: Annotated[int, Query(ge=1, le=25)] = 8,
) -> list[SearchHit]:
    term = search_text(q).strip()
    if not term:
        return []

    nodes = _nodes().cte("nodes")
    matches = _matching_names(nodes, term, db.get_bind().dialect.name)
    edges = _edges().cte("edges")
    other = nodes.alias("related")
    relationship_match = matches.alias("related_match")
    own = matches.c.id.is_not(None)
    linked = relationship_match.c.id.is_not(None)
    children = ("photo", "achievement")
    match_rank = case((matches.c.exact, 0), (own, 1), (relationship_match.c.exact, 2), else_=3)
    # Hike children are discoverable by their own names. Keep the parent as
    # context, without expanding a matching hike into its entire gallery.
    candidates = (
        select(
            nodes,
            own.label("name_match"),
            matches.c.name.label("matched_text"),
            matches.c.language.label("matched_locale"),
            relationship_match.c.name.label("rel_match_text"),
            relationship_match.c.language.label("rel_match_locale"),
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
        .outerjoin(
            matches, and_(matches.c.resource == nodes.c.resource, matches.c.id == nodes.c.id)
        )
        .outerjoin(edges, and_(edges.c.src == nodes.c.resource, edges.c.src_id == nodes.c.id))
        .outerjoin(
            relationship_match,
            and_(
                relationship_match.c.resource == edges.c.dst,
                relationship_match.c.id == edges.c.dst_id,
            ),
        )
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
                ("hike", "trail", "hikingArea", "trackCollection", "tag", "page", *children)
            )
        },
        value=ranked.c.entity,
        else_=9,
    )
    page = (
        select(ranked)
        .where(ranked.c.rank <= limit)
        .order_by(ranked.c.relevance, group_priority, ranked.c.rank)
    )
    hits = [_search_hit(row) for row in db.execute(page).mappings()]

    summaries = usage_summaries(db, [hit.id for hit in hits if hit.entity == "tag"])
    for hit in hits:
        if hit.id in summaries and hit.entity == "tag":
            hit.tag_usage = summaries[hit.id]

    return hits


def _search_hit(row: RowMapping) -> SearchHit:
    matched_text = None
    if row["matched_locale"]:
        matched_text = row["matched_text"]

    return SearchHit(
        entity=row["entity"],
        id=row["id"],
        title=row["title"],
        hike_id=row["hike_id"],
        locale=row["locale"],
        name_match=bool(row["name_match"]),
        matched_text=matched_text,
        matched_locale=row["matched_locale"],
        related=_related_match(row),
    )


def _related_match(row: RowMapping) -> SearchLink | None:
    if not row["rel_id"] or not row["rel_title"]:
        return None

    # A direct name match only needs context for an item owned by a hike.
    if row["name_match"] and not row["hike_id"]:
        return None

    matched_text = None
    if row["rel_match_locale"]:
        matched_text = row["rel_match_text"]

    return SearchLink(
        entity=row["rel_entity"],
        id=row["rel_id"],
        title=row["rel_title"],
        hike_id=row["rel_hike_id"],
        matched_text=matched_text,
        matched_locale=row["rel_match_locale"],
    )
