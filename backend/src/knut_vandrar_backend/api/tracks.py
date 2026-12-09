"""Admin endpoints for route templates and independently ordered stages."""

import base64
import binascii
import hashlib
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import false, func, or_, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.auth import require_admin_auth
from knut_vandrar_backend.api.editing import FieldChange, SectionPatch
from knut_vandrar_backend.api.listing_relations import ListingRelation, listing_relations
from knut_vandrar_backend.api.schemas.pagination import Limit, Offset, Page
from knut_vandrar_backend.database.dependencies import get_db
from knut_vandrar_backend.hikes.publication import normalize_discoveries
from knut_vandrar_backend.hikes.reconcile import reconcile_route_names, selected_route
from knut_vandrar_backend.maps.geometry import segments
from knut_vandrar_backend.media.transactions import protect_transaction
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import HikingLocation
from knut_vandrar_backend.models.track import TrackCollection, TrackRoute
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking.discovery import lock_tracking
from knut_vandrar_backend.tracks.gpx import store
from knut_vandrar_backend.tracks.metadata import stage_label
from knut_vandrar_backend.tracks.selection import template_has_dependents
from knut_vandrar_backend.tracks.service import (
    StageUpload,
    TemplateNameError,
    add_stage,
    can_edit_structure,
    check_template_name,
    duplicate_template_name,
    itinerary_version,
    new_template,
    readiness_issues,
    set_itinerary_order,
    stage_fields,
    stages_for,
    used_by_hike,
)
from knut_vandrar_backend.tracks.source_metrics import (
    SOURCE_GEOMETRY_DIGEST,
    source_geometry_digest,
)
from knut_vandrar_backend.tracks.uploads import Orientation, prepare_template, stage_from_gpx

DatabaseSession = Annotated[Session, Depends(get_db)]
router = APIRouter(
    prefix="/api/track-collections", tags=["tracks"], dependencies=[Depends(require_admin_auth)]
)


class TrackCollectionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    name: str
    published: bool
    location_id: UUID | None
    hike_id: UUID | None


class CollectionStage(BaseModel):
    id: UUID
    position: int
    route_name: str | None
    label: str | None
    reverse_label: str | None
    stage: str | None
    start: str | None
    end: str | None


class TrackCollectionDetail(TrackCollectionRead):
    can_delete: bool
    can_unpublish: bool
    can_edit_structure: bool
    can_promote: bool
    relations: list[ListingRelation]
    stages: list[CollectionStage]
    itinerary_version: str


class RouteFile(BaseModel):
    filename: str = Field(min_length=1, max_length=255)
    content: str = Field(min_length=1, max_length=47_000_000)

    metadata: str | None = Field(default=None, max_length=1_000_000)

    def decode(self) -> bytes:
        try:
            return base64.b64decode(self.content, validate=True)
        except (ValueError, binascii.Error) as exc:
            raise ValueError("Upload a valid file.") from exc


class CreateTemplate(BaseModel):
    request_id: UUID | None = None
    location_id: UUID
    name: str = Field(default="", max_length=300)
    file: RouteFile | None = None
    orientation: Orientation | None = None


class StageLabels(BaseModel):
    route_name: str | None = Field(default=None, max_length=300)
    stage: str | None = Field(default=None, max_length=40)
    start: str | None = Field(default=None, max_length=300)
    end: str | None = Field(default=None, max_length=300)


class TemplateMetadata(BaseModel):
    name: str = Field(max_length=300)
    stages: dict[UUID, StageLabels]


class TemplatePatch(SectionPatch):
    changes: list[FieldChange] = Field(min_length=1, max_length=4001)
    itinerary_version: str | None = Field(default=None, pattern=r"^[a-f0-9]{64}$")


class TemplateOwner(BaseModel):
    request_id: UUID | None = None
    location_id: UUID
    name: str | None = Field(default=None, max_length=300)


class StageOrder(BaseModel):
    before: list[UUID]
    order: list[UUID]


class TemplatePublication(BaseModel):
    published: bool


def get_template(db: Session, template_id: UUID, *, lock: bool = False) -> TrackCollection:
    template = db.get(TrackCollection, template_id, with_for_update=lock)
    if template is None:
        raise HTTPException(404, "Route template not found.")
    return template


def show_stage(stage: TrackRoute) -> CollectionStage:
    fields = stage_fields(stage)
    return CollectionStage(
        id=stage.id,
        position=stage.position,
        route_name=fields["route_name"],
        stage=fields["stage"],
        start=fields["start"],
        end=fields["end"],
        label=stage_label(fields["stage"], fields["start"], fields["end"]),
        reverse_label=stage_label(fields["stage"], fields["end"], fields["start"]),
    )


def collection_detail(db: Session, template: TrackCollection) -> TrackCollectionDetail:
    hike = db.get(Hike, template.hike_id) if template.hike_id else None
    stages = stages_for(db, template.id)
    return TrackCollectionDetail(
        **TrackCollectionRead.model_validate(template).model_dump(),
        can_delete=not template_has_dependents(db, template.id),
        can_unpublish=not used_by_hike(db, template, published_only=True),
        can_edit_structure=can_edit_structure(db, template),
        can_promote=bool(hike and hike.location_id and hike.track_collection_id == template.id),
        relations=listing_relations(db, "track-collections", [template.id]).get(template.id, []),
        stages=[show_stage(stage) for stage in stages],
        itinerary_version=itinerary_version(stages),
    )


def apply_readiness(
    template: TrackCollection, stages: list[TrackRoute], root: Path = settings.media_root
) -> None:
    if issues := readiness_issues(template, stages, root):
        raise HTTPException(422, [{"loc": list(path), "msg": msg} for path, msg in issues.items()])


def lock_location(db: Session, location_id: UUID) -> None:
    if db.get(HikingLocation, location_id, with_for_update={"read": True}) is None:
        raise HTTPException(422, [{"loc": ["location_id"], "msg": "Select an existing location."}])


@router.get("", response_model=Page[TrackCollectionRead], openapi_extra={"x-admin-only": True})
def list_collections(
    db: DatabaseSession,
    location_id: UUID | None = None,
    hike_id: UUID | None = None,
    limit: Limit = 20,
    offset: Offset = 0,
) -> Page[TrackCollectionRead]:
    query = select(TrackCollection)
    if location_id or hike_id:
        query = query.where(
            or_(
                TrackCollection.location_id == location_id if location_id else false(),
                TrackCollection.hike_id == hike_id if hike_id else false(),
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


@router.post("", status_code=201)
def create_collection(body: CreateTemplate, db: DatabaseSession) -> TrackCollectionDetail:
    digest, existing = template_request(db, body, "create")
    if existing is not None:
        return collection_detail(db, existing)
    suggested = ""
    stages: list[StageUpload] = []
    try:
        if body.file:
            if body.orientation is None:
                raise HTTPException(
                    422, [{"loc": ["orientation"], "msg": "Choose a canonical orientation."}]
                )
            prepared = prepare_template(body.file.filename, body.file.decode(), body.file.metadata)
            suggested, stages = prepared.name, prepared.oriented(body.orientation)
        lock_location(db, body.location_id)
        template = new_template(
            db,
            body.name or suggested,
            stages,
            settings.media_root,
            location_id=body.location_id,
            template_id=body.request_id,
        )
        if digest:
            template.details = {"creation_request": digest}
        db.commit()
    except TemplateNameError as exc:
        raise HTTPException(422, [{"loc": ["name"], "msg": str(exc)}]) from exc
    except ValueError as exc:
        raise HTTPException(422, [{"loc": ["file"], "msg": str(exc)}]) from exc
    return collection_detail(db, template)


@router.get("/{collection_id}", openapi_extra={"x-admin-only": True})
def get_collection(collection_id: UUID, db: DatabaseSession) -> TrackCollectionDetail:
    return collection_detail(db, get_template(db, collection_id))


@router.get("/{collection_id}/routes", openapi_extra={"x-admin-only": True})
def collection_stages(
    collection_id: UUID, db: DatabaseSession, limit: Limit = 20, offset: Offset = 0
) -> Page[CollectionStage]:
    get_template(db, collection_id)
    rows = stages_for(db, collection_id)
    return Page(
        items=[show_stage(row) for row in rows[offset : offset + limit]],
        total=len(rows),
        limit=limit,
        offset=offset,
    )


@router.patch("/{collection_id}")
def patch_collection(
    collection_id: UUID, patch: TemplatePatch, db: DatabaseSession
) -> TrackCollectionDetail:
    lock_tracking(db)
    template = get_template(db, collection_id, lock=True)
    stages = (
        checked_itinerary(db, collection_id, patch.itinerary_version)
        if patch.itinerary_version is not None
        else stages_for(db, collection_id)
    )
    current = {"name": template.name, "stages": {str(row.id): stage_fields(row) for row in stages}}
    payload = patch.validate_values(TemplateMetadata, patch.apply(current))
    if payload.name != template.name:
        try:
            template.name = check_template_name(db, payload.name, template.id)
        except TemplateNameError as exc:
            raise HTTPException(422, [{"loc": ["name"], "msg": str(exc)}]) from exc
    for stage in stages:
        fields = payload.stages.get(stage.id)
        if fields is None:
            raise HTTPException(422, "Edit stage descriptions by stage ID.")
        stage.overrides = {
            key: value.strip() or None if value else None
            for key, value in fields.model_dump().items()
        }
    if template.published:
        apply_readiness(template, stages, settings.media_root)
    db.flush()
    for hike in db.scalars(
        select(Hike)
        .where(Hike.track_collection_id == template.id)
        .order_by(Hike.id)
        .with_for_update()
    ):
        reconcile_route_names(hike, selected_route(db, hike), datetime.now(UTC))
    db.commit()
    return collection_detail(db, template)


@router.put("/{collection_id}/publication")
def set_template_publication(
    collection_id: UUID, payload: TemplatePublication, db: DatabaseSession
) -> TrackCollectionDetail:
    lock_tracking(db)
    template = get_template(db, collection_id, lock=True)
    if payload.published:
        apply_readiness(template, stages_for(db, collection_id), settings.media_root)
    elif used_by_hike(db, template, published_only=True):
        raise HTTPException(
            409, "Replace this template on published hikes before reverting it to draft."
        )
    template.published = payload.published
    db.flush()
    if template.published:
        normalize_discoveries(db, template_id=template.id)
    db.commit()
    return collection_detail(db, template)


@router.post("/{collection_id}/duplicate", status_code=201)
def duplicate_collection(
    collection_id: UUID, body: TemplateOwner, db: DatabaseSession
) -> TrackCollectionDetail:
    digest, existing = template_request(db, body, f"duplicate:{collection_id}")
    if existing is not None:
        return collection_detail(db, existing)
    lock_location(db, body.location_id)
    protect_transaction(db, settings.media_root)
    original = get_template(db, collection_id, lock=True)
    try:
        duplicate = new_template(
            db,
            body.name if body.name is not None else duplicate_template_name(db, original.name),
            [],
            settings.media_root,
            location_id=body.location_id,
            template_id=body.request_id,
        )
    except TemplateNameError as exc:
        raise HTTPException(422, detail=[{"loc": ["name"], "msg": str(exc)}]) from exc
    if digest:
        duplicate.details = {"creation_request": digest}
    for stage in stages_for(db, original.id):
        db.add(
            TrackRoute(
                collection_id=duplicate.id,
                source_id=uuid4().hex,
                position=stage.position,
                details=stage_fields(stage),
                digest=stage.digest,
                reverse_geometry=stage.reverse_geometry,
            )
        )
    db.commit()
    return collection_detail(db, duplicate)


def template_request(
    db: Session, body: CreateTemplate | TemplateOwner, operation: str
) -> tuple[str | None, TrackCollection | None]:
    lock_tracking(db)
    if body.request_id is None:
        return None, None
    digest = hashlib.sha256(f"{operation}:{body.model_dump_json()}".encode()).hexdigest()
    existing = db.get(TrackCollection, body.request_id)
    if existing is not None and existing.details.get("creation_request") != digest:
        raise HTTPException(409, "This request already created a template with different inputs.")
    return digest, existing


@router.post("/{collection_id}/promote")
def promote_collection(collection_id: UUID, db: DatabaseSession) -> TrackCollectionDetail:
    lock_tracking(db)
    template = get_template(db, collection_id, lock=True)
    hike = db.get(Hike, template.hike_id, with_for_update=True) if template.hike_id else None
    if not hike or not hike.location_id or hike.track_collection_id != template.id:
        raise HTTPException(409, "Set the owning hike's location before promoting this template.")
    lock_location(db, hike.location_id)
    template.location_id = hike.location_id
    template.hike_id = None
    db.commit()
    return collection_detail(db, template)


def structural_template(
    db: Session, collection_id: UUID, *, writes_media: bool = False
) -> TrackCollection:
    lock_tracking(db)
    if writes_media:
        protect_transaction(db, settings.media_root)
    template = get_template(db, collection_id, lock=True)
    if not can_edit_structure(db, template):
        raise HTTPException(409, "Only unused location-owned drafts support structural changes.")
    return template


@router.post("/{collection_id}/stages", status_code=201)
def add_template_stage(
    collection_id: UUID, file: RouteFile, db: DatabaseSession
) -> TrackCollectionDetail:
    try:
        upload = stage_from_gpx(file.filename, file.decode())
        template = structural_template(db, collection_id, writes_media=True)
        rows = stages_for(db, collection_id)
        add_stage(db, template, upload, rows[-1].position + 1 if rows else 0, settings.media_root)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    db.commit()
    return collection_detail(db, template)


def require_stage(db: Session, collection_id: UUID, stage_id: UUID) -> TrackRoute:
    stage = db.get(TrackRoute, stage_id)
    if stage is None or stage.collection_id != collection_id:
        raise HTTPException(404, "Stage not found in this route template.")
    return stage


@router.put("/{collection_id}/stages/{stage_id}/geometry")
def replace_stage_geometry(
    collection_id: UUID, stage_id: UUID, file: RouteFile, db: DatabaseSession
) -> TrackCollectionDetail:
    try:
        raw = file.decode()
        segments(raw)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    template = structural_template(db, collection_id, writes_media=True)
    stage = require_stage(db, collection_id, stage_id)
    if "source" in stage.details and SOURCE_GEOMETRY_DIGEST not in stage.details:
        stage.details = {**stage.details, SOURCE_GEOMETRY_DIGEST: source_geometry_digest(stage)}
    stage.digest = store(settings.media_root, raw)
    stage.reverse_geometry = False
    db.commit()
    return collection_detail(db, template)


@router.delete("/{collection_id}/stages/{stage_id}")
def remove_template_stage(
    collection_id: UUID, stage_id: UUID, db: DatabaseSession
) -> TrackCollectionDetail:
    template = structural_template(db, collection_id)
    stage = require_stage(db, collection_id, stage_id)
    db.delete(stage)
    db.flush()
    set_itinerary_order(db, stages_for(db, collection_id))
    db.commit()
    return collection_detail(db, template)


def checked_itinerary(db: Session, collection_id: UUID, version: str) -> list[TrackRoute]:
    stages = stages_for(db, collection_id)
    if itinerary_version(stages) != version:
        raise HTTPException(412, "The itinerary changed. Reload it before trying again.")
    return stages


@router.put("/{collection_id}/itinerary-order")
def save_stage_order(
    collection_id: UUID, body: StageOrder, db: DatabaseSession
) -> TrackCollectionDetail:
    template = structural_template(db, collection_id)
    stages = stages_for(db, collection_id)
    current = [stage.id for stage in stages]
    if body.before != current and body.order != current:
        raise HTTPException(412, "The order changed. Reload the itinerary before reordering.")
    by_id = {stage.id: stage for stage in stages}
    if len(body.order) != len(by_id) or set(body.order) != set(by_id):
        raise HTTPException(422, "Include each stage from this itinerary once.")
    set_itinerary_order(db, [by_id[stage_id] for stage_id in body.order])
    db.commit()
    return collection_detail(db, template)


@router.delete("/{collection_id}", status_code=204)
def delete_collection(collection_id: UUID, db: DatabaseSession) -> Response:
    template = get_template(db, collection_id, lock=True)
    if template_has_dependents(db, template.id, lock_stages=True):
        raise HTTPException(
            409, "Resolve linked hikes and stage results before deleting this template."
        )
    db.delete(template)
    db.commit()
    return Response(status_code=204)
