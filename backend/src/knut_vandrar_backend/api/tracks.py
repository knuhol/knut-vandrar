"""Admin endpoints for reviewing, managing, and selecting track collections."""

import copy
import hashlib
import json
import logging
import shutil
from pathlib import Path
from typing import Annotated, Any, Literal
from uuid import UUID, uuid4
from xml.etree.ElementTree import ParseError

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, false, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.auth import require_admin_auth
from knut_vandrar_backend.api.editing import SectionPatch
from knut_vandrar_backend.api.listing_relations import ListingRelation, listing_relations
from knut_vandrar_backend.api.schemas.pagination import Limit, Offset, Page
from knut_vandrar_backend.database.dependencies import get_db
from knut_vandrar_backend.models.enums import LocationKind
from knut_vandrar_backend.models.location import HikingLocation
from knut_vandrar_backend.models.track import TrackCollection, TrackDraft, TrackRoute
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracks.admin_bundle import review_bundle
from knut_vandrar_backend.tracks.gpx import normalize, store, track_path
from knut_vandrar_backend.tracks.import_zip import MAX_ARCHIVE_BYTES
from knut_vandrar_backend.tracks.selection import (
    collection_attachment,
    collection_deletable,
    lock_template_routes,
)
from knut_vandrar_backend.tracks.service import FIELDS, MissingStagedRoute, publish

logger = logging.getLogger(__name__)

DatabaseSession = Annotated[Session, Depends(get_db)]

router = APIRouter(
    prefix="/api/track-collections", tags=["tracks"], dependencies=[Depends(require_admin_auth)]
)


class TrackCollectionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    name: str
    source_id: str
    direction: str | None
    location_id: UUID | None
    hike_id: UUID | None


@router.get("", response_model=Page[TrackCollectionRead], openapi_extra={"x-admin-only": True})
def list_collections(
    db: Annotated[Session, Depends(get_db)],
    location_id: UUID | None = None,
    hike_id: UUID | None = None,
    unattached: bool = False,
    attachment: Literal["unattached", "trail", "hike"] | None = None,
    limit: Limit = 20,
    offset: Offset = 0,
) -> Page[TrackCollectionRead]:
    query = select(TrackCollection)
    if attachment:
        query = query.where(collection_attachment(attachment))
    elif unattached:
        query = query.where(
            TrackCollection.location_id.is_(None), TrackCollection.hike_id.is_(None)
        )
    elif location_id and not hike_id:
        query = query.where(TrackCollection.location_id == location_id)
    elif location_id or hike_id:
        query = query.where(
            or_(
                TrackCollection.location_id == location_id if location_id else false(),
                TrackCollection.hike_id == hike_id if hike_id else false(),
                TrackCollection.location_id.is_(None) & TrackCollection.hike_id.is_(None),
            )
        )
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    return Page(
        items=[
            TrackCollectionRead.model_validate(row)
            for row in db.scalars(
                query.order_by(TrackCollection.name, TrackCollection.id).limit(limit).offset(offset)
            )
        ],
        total=total,
        limit=limit,
        offset=offset,
    )


class TrailFileRead(BaseModel):
    id: UUID
    name: str


@router.get(
    "/{collection_id}/routes",
    response_model=Page[TrailFileRead],
    openapi_extra={"x-admin-only": True},
)
def trail_files(
    collection_id: UUID,
    db: Annotated[Session, Depends(get_db)],
    limit: Limit = 20,
    offset: Offset = 0,
) -> Page[TrailFileRead]:
    query = select(TrackRoute).where(TrackRoute.collection_id == collection_id)
    count = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    routes = db.scalars(
        query.order_by(TrackRoute.details["source_order"].as_integer(), TrackRoute.id)
        .offset(offset)
        .limit(limit)
    )
    return Page(
        items=[
            TrailFileRead(
                id=route.id,
                name=route.overrides.get("name") or route.details.get("name") or route.source_id,
            )
            for route in routes
        ],
        total=count,
        limit=limit,
        offset=offset,
    )


class StageReview(BaseModel):
    source_id: str
    position: int
    name: str
    stage: str
    start: str | None = None
    end: str | None = None
    reviewed: bool = False


class CollectionReview(BaseModel):
    revision: str
    source_revision: str
    id: UUID
    name: str
    direction: Literal["forward", "backward"]
    staged: bool
    stages: list[StageReview]
    errors: list[str]


class ReviewWrite(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=300)
    direction: Literal["forward", "backward"] | None = None
    stage: StageReview | None = None
    accept_all: bool = False
    expected: CollectionReview | None = None


class StageRename(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: UUID
    name: str = Field(min_length=1, max_length=300)


class TrackCollectionWrite(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=300)
    stages: list[StageRename] = Field(default_factory=list)
    attach_trail_id: UUID | None = None


class CollectionStage(BaseModel):
    id: UUID
    name: str
    stage: str
    start: str | None
    end: str | None


class TrackCollectionDetail(TrackCollectionRead):
    unattached: bool
    can_delete: bool
    relations: list[ListingRelation]
    staged: bool
    stages: list[CollectionStage]


def is_unattached(db: Session, collection_id: UUID) -> bool:
    return (
        db.scalar(
            select(TrackCollection.id).where(
                TrackCollection.id == collection_id, collection_attachment("unattached")
            )
        )
        is not None
    )


def collection_detail(db: Session, collection: TrackCollection) -> TrackCollectionDetail:
    routes = db.scalars(
        select(TrackRoute)
        .where(TrackRoute.collection_id == collection.id)
        .order_by(TrackRoute.details["source_order"].as_integer(), TrackRoute.id)
    )
    stages = []
    for route in routes:
        fields = {**route.details, **route.overrides}
        stages.append(
            CollectionStage(
                id=route.id,
                name=str(fields.get("name") or route.source_id),
                stage=str(fields.get("stage") or ""),
                start=fields.get("start"),
                end=fields.get("end"),
            )
        )
    return TrackCollectionDetail(
        **TrackCollectionRead.model_validate(collection).model_dump(),
        unattached=is_unattached(db, collection.id),
        can_delete=bool(
            db.scalar(select(collection_deletable()).where(TrackCollection.id == collection.id))
        ),
        relations=listing_relations(db, "track-collections", [collection.id]).get(
            collection.id, []
        ),
        staged=len(stages) > 1 and collection.details.get("staged", True),
        stages=stages,
    )


def review_detail(draft: TrackDraft) -> CollectionReview:
    data = draft.data
    stages = []
    for identifier, route in sorted(
        data["routes"].items(), key=lambda item: item[1]["details"]["source_order"]
    ):
        fields = {**route["details"], **route["overrides"]}
        stages.append(
            StageReview(
                source_id=identifier,
                position=fields["source_order"] + 1,
                name=fields["name"],
                stage=fields["stage"],
                start=fields["start"],
                end=fields["end"],
                reviewed=route["reviewed"],
            )
        )
    return CollectionReview(
        revision=hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest(),
        source_revision=hashlib.sha256(
            json.dumps(
                {
                    key: [
                        route["details"].get("source_digest", route["digest"]),
                        route["details"]["source_order"],
                    ]
                    for key, route in data["routes"].items()
                },
                sort_keys=True,
            ).encode()
        ).hexdigest(),
        id=draft.id,
        name=data["name"],
        direction=data["direction"],
        stages=stages,
        staged=data.get("expected", len(stages)) > 1,
        errors=list(data["errors"].values()),
    )


def require_review(db: Session, draft_id: UUID, *, lock: bool = False) -> TrackDraft:
    draft = db.get(TrackDraft, draft_id, with_for_update=lock)
    if not draft or not draft.data.get("admin_library"):
        raise HTTPException(404, "Import review not found")
    return draft


def staging_root(draft: TrackDraft) -> Path:
    return settings.media_root / ".track-drafts" / str(draft.id)


def clean_review_staging(staging: Path, draft_id: UUID) -> None:
    if not staging.parent.is_symlink() and not staging.is_symlink():
        try:
            shutil.rmtree(staging)
        except FileNotFoundError:
            pass
        except OSError:
            logger.warning("Could not clean up GPX staging for review %s", draft_id, exc_info=True)


def collection_conflict(error: IntegrityError) -> HTTPException:
    constraint = getattr(getattr(error.orig, "diag", None), "constraint_name", None)
    if (
        constraint == "uq_track_collection_name"
        or "UNIQUE constraint failed: track_collections.name" in str(error.orig)
    ):
        return HTTPException(
            409, [{"loc": ["name"], "msg": "A route template with this name already exists"}]
        )
    if constraint == "track_collections_location_id_source_id_key" or (
        "UNIQUE constraint failed: track_collections.location_id, track_collections.source_id"
        in str(error.orig)
    ):
        return HTTPException(
            409,
            [
                {
                    "loc": ["attach_trail_id"],
                    "msg": "This location already has a template from the same source",
                }
            ],
        )
    raise error


def commit_collection(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise collection_conflict(error) from error


class ReviewSummary(BaseModel):
    id: UUID
    name: str


@router.get("/reviews", openapi_extra={"x-admin-only": True})
def list_reviews(db: DatabaseSession, limit: Limit = 20, offset: Offset = 0) -> Page[ReviewSummary]:
    query = select(TrackDraft).where(TrackDraft.data["admin_library"].as_boolean().is_(True))
    count = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    reviews = db.scalars(
        query.order_by(TrackDraft.data["name"].as_string(), TrackDraft.id)
        .offset(offset)
        .limit(limit)
    )
    return Page(
        items=[ReviewSummary(id=draft.id, name=draft.data["name"]) for draft in reviews],
        total=count,
        limit=limit,
        offset=offset,
    )


@router.get("/reviews/{draft_id}", openapi_extra={"x-admin-only": True})
def get_review(draft_id: UUID, db: DatabaseSession) -> CollectionReview:
    return review_detail(require_review(db, draft_id))


@router.post("/reviews")
async def upload_review(
    request: Request, db: DatabaseSession, draft_id: UUID | None = None, expected: str | None = None
) -> CollectionReview:
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > MAX_ARCHIVE_BYTES:
            raise HTTPException(413, "Route template ZIP exceeds 35 MB")
        raw.extend(chunk)
    draft = (
        require_review(db, draft_id, lock=True)
        if draft_id
        else TrackDraft(id=uuid4(), source_id="", data={})
    )
    if draft_id and expected is not None and review_detail(draft).revision != expected:
        raise HTTPException(412, {"code": "context_changed"})
    data = copy.deepcopy(draft.data) or {
        "admin_library": True,
        "routes": {},
        "direction": "forward",
    }
    previous_suggestion = data.get("source_name", "")[:300]
    try:
        draft.source_id = review_bundle(bytes(raw), data, staging_root(draft))
    except (ValueError, ParseError) as error:
        if draft_id is None:
            clean_review_staging(staging_root(draft), draft.id)
        raise HTTPException(422, str(error)) from error
    if "name" not in data or data["name"] == previous_suggestion:
        data["name"] = data["source_name"][:300]
    draft.data = data
    db.add(draft)
    db.commit()
    return review_detail(draft)


@router.patch("/reviews/{draft_id}", response_model=CollectionReview)
def patch_review(draft_id: UUID, patch: SectionPatch, db: DatabaseSession) -> CollectionReview:
    draft = require_review(db, draft_id, lock=True)
    review = review_detail(draft)
    stages = {stage.source_id: stage for stage in review.stages}
    current = {
        "name": review.name,
        "direction": review.direction,
        "stages": {key: stage.model_dump(include=set(FIELDS)) for key, stage in stages.items()},
    }
    for change in patch.changes:
        if change.path[0] == "stages" and (len(change.path) != 3 or change.path[1] not in stages):
            raise HTTPException(412, {"code": "structure_changed"})
    expected_context = (
        {"source_revision": review.source_revision}
        if any(change.path[0] == "stages" for change in patch.changes)
        else {}
    )
    values = patch.apply(current, context=expected_context)
    metadata = patch.validate_values(
        ReviewWrite, {key: values[key] for key in ("name", "direction")}
    )
    data = copy.deepcopy(draft.data)
    if not metadata.name or not metadata.name.strip():
        raise HTTPException(422, [{"loc": ["name"], "msg": "Enter a route template name"}])
    data["name"] = checked_name(metadata.name, ["name"])
    data["direction"] = metadata.direction
    for identifier in {c.path[1] for c in patch.changes if c.path[0] == "stages"}:
        stage = patch.validate_values(
            StageReview,
            {**stages[identifier].model_dump(), **values["stages"][identifier]},
            path_prefix=("stages", identifier),
        )
        if not stage.name.strip() or len(stage.name.strip()) > 300:
            raise HTTPException(
                422,
                [
                    {
                        "loc": ["stages", identifier, "name"],
                        "msg": "Enter a stage name of 1 to 300 characters",
                    }
                ],
            )
        write_review_stage(data, stage)
    draft.data = data
    db.commit()
    return review_detail(draft)


def write_review_stage(data: dict[str, Any], stage: StageReview) -> None:
    route = data["routes"].get(stage.source_id)
    if not route:
        raise HTTPException(404, "Stage not found")
    route["overrides"] = {field: getattr(stage, field) for field in FIELDS}
    route["overrides"]["name"] = checked_name(stage.name, ["stages", stage.source_id, "name"])
    if data.get("expected", len(data["routes"])) == 1:
        route["overrides"]["stage"] = ""
    route["reviewed"] = stage.reviewed


@router.put("/reviews/{draft_id}")
def save_review(draft_id: UUID, payload: ReviewWrite, db: DatabaseSession) -> CollectionReview:
    draft = require_review(db, draft_id, lock=True)
    data = copy.deepcopy(draft.data)
    if payload.expected is not None and review_detail(draft) != payload.expected:
        raise HTTPException(412, {"code": "context_changed"})
    if payload.name is not None:
        data["name"] = checked_name(payload.name, ["name"])
    if payload.direction:
        data["direction"] = payload.direction
    if payload.stage:
        write_review_stage(data, payload.stage)
    if payload.accept_all:
        for identifier, route in data["routes"].items():
            if identifier not in data["errors"]:
                route["reviewed"] = True
    draft.data = data
    db.commit()
    return review_detail(draft)


def checked_name(value: str, path: list[str]) -> str:
    name = value.strip()
    if not name or len(name) > 300:
        raise HTTPException(422, [{"loc": path, "msg": "Enter a name of 1 to 300 characters"}])
    return name


@router.delete("/reviews/{draft_id}", status_code=204)
def delete_review(draft_id: UUID, expected: str, db: DatabaseSession) -> Response:
    draft = require_review(db, draft_id, lock=True)
    if review_detail(draft).revision != expected:
        raise HTTPException(412, {"code": "context_changed"})
    staging = staging_root(draft)
    db.delete(draft)
    db.commit()
    clean_review_staging(staging, draft_id)
    return Response(status_code=204)


@router.post("/reviews/{draft_id}/finish", status_code=201)
def finish_review(
    draft_id: UUID, db: DatabaseSession, expected: CollectionReview | None = None
) -> TrackCollectionDetail:
    draft = require_review(db, draft_id, lock=True)
    if expected is not None and review_detail(draft) != expected:
        raise HTTPException(412, {"code": "context_changed"})
    if draft.data["errors"] or not draft.data.get("membership_complete"):
        raise HTTPException(422, "Resolve the missing or invalid stages before saving")
    draft.data = {**draft.data, "name": checked_name(draft.data["name"], ["name"])}
    try:
        collection = publish(db, draft, staging_root(draft), settings.media_root)
    except MissingStagedRoute as error:
        raise HTTPException(
            409,
            "A staged GPX file is missing. Upload the original ZIP again to restore the files and keep your review.",
        ) from error
    except ValueError as error:
        raise HTTPException(422, str(error)) from error
    except IntegrityError as error:
        db.rollback()
        raise collection_conflict(error) from error
    commit_collection(db)
    clean_review_staging(staging_root(draft), draft_id)
    return collection_detail(db, collection)


@router.get("/{collection_id}", openapi_extra={"x-admin-only": True})
def get_collection(collection_id: UUID, db: DatabaseSession) -> TrackCollectionDetail:
    collection = db.get(TrackCollection, collection_id)
    if not collection:
        raise HTTPException(404, "Route template not found")
    return collection_detail(db, collection)


@router.patch("/{collection_id}", response_model=TrackCollectionDetail)
def patch_collection(
    collection_id: UUID, patch: SectionPatch, db: DatabaseSession
) -> TrackCollectionDetail:
    collection = db.get(TrackCollection, collection_id, with_for_update=True)
    if collection is None:
        raise HTTPException(404, "Route template not found")
    detail = collection_detail(db, collection)
    current = {
        "name": detail.name,
        "stages": {str(stage.id): {"name": stage.name} for stage in detail.stages},
        "attach_trail_id": str(collection.location_id) if collection.location_id else None,
    }
    for change in patch.changes:
        if change.path[0] == "stages" and len(change.path) != 3:
            raise HTTPException(422, "Edit a stage by ID")
    values = patch.apply(current)
    stage_ids = list(values["stages"])

    def stage_path(path: list[str | int]) -> list[str | int]:
        if len(path) >= 2 and path[0] == "stages" and isinstance(path[1], int):
            return ["stages", stage_ids[path[1]], *path[2:]]
        return path

    payload = patch.validate_values(
        TrackCollectionWrite,
        {
            "name": values["name"],
            **(
                {"attach_trail_id": values["attach_trail_id"]}
                if any(c.path == ["attach_trail_id"] for c in patch.changes)
                else {}
            ),
            "stages": [{"id": key, **stage} for key, stage in values["stages"].items()],
        },
        map_path=stage_path,
    )
    return edit_collection(collection_id, payload, db)


@router.put("/{collection_id}")
def edit_collection(
    collection_id: UUID, payload: TrackCollectionWrite, db: DatabaseSession
) -> TrackCollectionDetail:
    collection = db.get(TrackCollection, collection_id, with_for_update=True)
    if not collection:
        raise HTTPException(404, "Route template not found")
    collection.name = checked_name(payload.name, ["name"])
    if "attach_trail_id" in payload.model_fields_set and payload.attach_trail_id is None:
        collection.location_id = None
    elif payload.attach_trail_id:
        trail = db.get(
            HikingLocation,
            payload.attach_trail_id,
            with_for_update={"read": True, "key_share": True},
        )
        if (
            not trail
            or trail.kind != LocationKind.TRAIL
            or collection.location_id
            or collection.hike_id
            or not collection.direction
        ):
            raise HTTPException(
                422,
                [
                    {
                        "loc": ["attach_trail_id"],
                        "msg": "Only an unattached route template can be assigned to an existing trail",
                    }
                ],
            )
        collection.location_id = trail.id
    for stage in payload.stages:
        row = db.get(TrackRoute, stage.id)
        if not row or row.collection_id != collection.id:
            raise HTTPException(
                422,
                [
                    {
                        "loc": ["stages", str(stage.id), "name"],
                        "msg": "Stage does not belong to this route template",
                    }
                ],
            )
        name = checked_name(stage.name, ["stages", str(stage.id), "name"])
        if name != (row.overrides.get("name") or row.details.get("name")):
            raw = track_path(settings.media_root, row.digest).read_bytes()
            content, _ = normalize(raw, name)
            row.digest = store(settings.media_root, content)
            row.overrides = {**row.overrides, "name": name}
    commit_collection(db)
    return collection_detail(db, collection)


@router.delete("/{collection_id}", status_code=204)
def delete_collection(collection_id: UUID, db: DatabaseSession) -> Response:
    collection = db.get(TrackCollection, collection_id, with_for_update=True)
    if not collection:
        raise HTTPException(404, "Route template not found")
    lock_template_routes(db, [collection_id])
    if not db.scalar(select(collection_deletable()).where(TrackCollection.id == collection_id)):
        raise HTTPException(
            409,
            "Remove the location assignment and resolve current selections or saved stage results before deleting this route template.",
        )
    db.execute(delete(TrackRoute).where(TrackRoute.collection_id == collection_id))
    db.delete(collection)
    db.commit()
    return Response(status_code=204)
