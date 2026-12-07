"""Creation, dataset and route-import adapters for the shared hike editor."""

import hashlib
from datetime import UTC, datetime
from typing import Literal
from uuid import UUID, uuid4
from xml.etree import ElementTree as ET

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict
from sqlalchemy import delete, func, select

from knut_vandrar_backend.api.hikes import DatabaseSession, hike_field_error, publication_revision
from knut_vandrar_backend.api.tracks import RouteFile, lock_location
from knut_vandrar_backend.hikes.automation import enable
from knut_vandrar_backend.hikes.lifecycle import TERMINAL, hike_zone
from knut_vandrar_backend.hikes.publication import (
    PublicationError,
    publication_issues,
    validate_final_publication,
)
from knut_vandrar_backend.hikes.reconcile import reconcile_hike, selected_route
from knut_vandrar_backend.media.transactions import protect_transaction
from knut_vandrar_backend.models.enums import HikeStatus, RouteDirection
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.location import LocationTranslation
from knut_vandrar_backend.models.stage import StageCompletion
from knut_vandrar_backend.models.track import TrackCollection
from knut_vandrar_backend.models.tracking import GarminPoint, HikeImportOperation, HikeRecordedFile
from knut_vandrar_backend.settings import DEFAULT_HIKE_TIME_ZONE, settings
from knut_vandrar_backend.tracking.discovery import lock_tracking
from knut_vandrar_backend.tracking.garmin import Fix, parse_kml_import
from knut_vandrar_backend.tracking.recordings import (
    RecordingPart,
    read_recording,
    replace_imported_points,
    replace_recording,
)
from knut_vandrar_backend.tracking.store import eligible_points, has_raw_live
from knut_vandrar_backend.tracks.gpx import NS
from knut_vandrar_backend.tracks.itinerary import RouteScopeError, select_itinerary
from knut_vandrar_backend.tracks.recorded_route import optimise_recording
from knut_vandrar_backend.tracks.selection import change_template, validate_selection
from knut_vandrar_backend.tracks.service import StageUpload, new_template, stages_for
from knut_vandrar_backend.tracks.uploads import template_upload
from knut_vandrar_backend.translations.core import unique_slug

router = APIRouter(prefix="/api/hike-imports", tags=["hike imports"])


class TemplateSelection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mode: Literal["existing", "custom", "recorded"]
    template_id: UUID | None = None
    planning: RouteFile | None = None
    start_stage: UUID | None = None
    end_stage: UUID | None = None
    direction: RouteDirection | None = None


class HikeCreation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    request_id: UUID
    location_id: UUID
    status: Literal["planned", "completed", "aborted"] = "planned"
    template: TemplateSelection | None = None
    recorded: RouteFile | None = None
    mapshare: RouteFile | None = None


class DatasetChange(BaseModel):
    request_id: UUID
    file: RouteFile | None = None
    expected: str


class TemplateImport(BaseModel):
    request_id: UUID
    selection: TemplateSelection
    confirmed: bool = False
    expected: str


class ImportedHike(BaseModel):
    id: UUID
    template_id: UUID | None = None
    points: int | None = None
    duplicates: int | None = None
    excluded: int | None = None


class DatasetState(BaseModel):
    recorded: bool
    mapshare: bool
    mapshare_locked: bool


class Preview(BaseModel):
    point_count: int
    title: str | None = None
    parts: list[str] = []
    first: datetime | None = None
    last: datetime | None = None


def fingerprint(body: BaseModel, operation: str) -> str:
    return hashlib.sha256(f"{operation}:{body.model_dump_json()}".encode()).hexdigest()


def receipt(db: DatabaseSession, request_id: UUID, digest: str) -> ImportedHike | None:
    saved = db.get(HikeImportOperation, request_id)
    if saved is None:
        return None
    if saved.fingerprint != digest:
        raise HTTPException(409, "This operation ID was already used with different inputs.")
    return ImportedHike.model_validate(saved.outcome)


def commit_operation(
    db: DatabaseSession, request_id: UUID, digest: str, result: ImportedHike
) -> ImportedHike:
    db.add(
        HikeImportOperation(
            id=request_id,
            hike_id=result.id,
            fingerprint=digest,
            outcome=result.model_dump(mode="json"),
        )
    )
    db.commit()
    return result


def require_hike(db: DatabaseSession, hike_id: UUID, expected: str | None = None) -> Hike:
    hike = db.get(Hike, hike_id, with_for_update=True)
    if hike is None:
        raise HTTPException(404, "Hike not found.")
    if expected is not None and publication_revision(hike) != expected:
        raise HTTPException(412, {"code": "context_changed"})
    return hike


def recording_input(file: RouteFile | None) -> tuple[list[RecordingPart], int]:
    if not file:
        return [], 0
    try:
        return read_recording(file.filename, file.decode())
    except (ValueError, ET.ParseError) as error:
        raise hike_field_error("recorded", str(error)) from error


def kml_input(file: RouteFile | None) -> tuple[list[Fix], int]:
    if not file:
        return [], 0
    try:
        if not file.filename.lower().endswith(".kml"):
            raise ValueError("Upload an inReach KML file.")
        fixes, duplicates = parse_kml_import(file.decode(), datetime.now(UTC))
        if not any(fix.data.get("valid") for fix in fixes):
            raise ValueError("The inReach export contains no valid observations.")
        return fixes, duplicates
    except (ValueError, ET.ParseError) as error:
        raise hike_field_error("mapshare", str(error)) from error


def finish_operation(db: DatabaseSession, hike: Hike, *, initialize_stop: bool = False) -> None:
    try:
        reconcile_hike(db, hike, datetime.now(UTC), initialize_stop=initialize_stop)
        validate_final_publication(db, hike)
    except PublicationError as exc:
        raise HTTPException(422, exc.issues) from exc
    except (ValueError, OSError) as exc:
        raise HTTPException(422, str(exc)) from exc


def determine_time_zone(
    db: DatabaseSession,
    hike: Hike,
    parts: list[RecordingPart],
    fixes: list[Fix],
) -> str | None:
    from tzfpy import get_tzs

    def zones(coordinates: list[float]) -> set[str]:
        return {zone for zone in get_tzs(*coordinates[:2]) if not zone.startswith("Etc/")}

    observed = next(
        (point.coordinates for part in parts for line in part.segments for point in line), None
    )
    if not observed:
        observed = next((fix.data["coordinates"] for fix in fixes if fix.data.get("valid")), None)
    route = selected_route(db, hike)
    ambiguous = False
    for coordinates in (observed, route.start if route else None):
        if coordinates:
            choices = zones(coordinates)
            if len(choices) == 1:
                return choices.pop()
            ambiguous |= len(choices) > 1
    route_zones = set()
    if route:
        for line in route.lines:
            for coordinates in line:
                route_zones.update(zones(coordinates))
                if len(route_zones) > 1:
                    return None
    if len(route_zones) == 1:
        return route_zones.pop()
    return None if ambiguous else DEFAULT_HIKE_TIME_ZONE


def derived_stages(parts: list[RecordingPart]) -> list[StageUpload]:
    stages = []
    for part in parts:
        lines = optimise_recording(part.data, None)
        if not lines:
            continue
        root = ET.Element(NS + "gpx", version="1.1", creator="Knut vandrar")
        track = ET.SubElement(root, NS + "trk")
        for line in lines:
            segment = ET.SubElement(track, NS + "trkseg")
            for lon, lat, *elevation in line:
                point = ET.SubElement(segment, NS + "trkpt", lon=str(lon), lat=str(lat))
                if elevation:
                    ET.SubElement(point, NS + "ele").text = str(elevation[0])
        stages.append(StageUpload(ET.tostring(root), name=part.name or part.filename))
    if not stages:
        raise ValueError("The recording contains no usable route geometry.")
    return stages


def assign_template(
    db: DatabaseSession,
    hike: Hike,
    selection: TemplateSelection,
    recordings: list[RecordingPart],
    *,
    confirmed: bool = False,
) -> None:
    previous_id = hike.track_collection_id
    before_scope = hike.start_stage, hike.end_stage, hike.route_direction
    if selection.mode == "existing":
        if not selection.template_id or selection.planning:
            raise ValueError("Choose an existing route template.")
        template = validate_selection(
            db, hike.id, hike.location_id, selection.template_id, lock=True
        )
        assert template is not None
    else:
        if selection.template_id or selection.start_stage or selection.end_stage:
            raise ValueError("Choose only a direction for the entire new template.")
        if selection.direction is None:
            raise RouteScopeError("route_direction", "Choose Forward or Backward.")
        if selection.mode == "custom":
            if not selection.planning:
                raise ValueError("Upload the new planning GPX or ZIP.")
            name, stages = template_upload(selection.planning.filename, selection.planning.decode())
        else:
            if not recordings or selection.planning:
                raise ValueError("Upload an actual recording to derive a template.")
            name, stages = recordings[0].name or "Recorded route", derived_stages(recordings)
        if hike.track_collection_id:
            if hike.status == HikeStatus.ONGOING:
                raise ValueError("The current template cannot be replaced while ongoing.")
            if hike.published:
                raise ValueError(
                    "Unpublish the hike before replacing its route with a new draft template."
                )
            if not confirmed:
                raise ValueError(
                    "Confirm that replacement removes all stage corrections and the stopping stage."
                )
            previous = db.get(TrackCollection, hike.track_collection_id, with_for_update=True)
            if previous and previous.hike_id == hike.id:
                db.execute(delete(StageCompletion).where(StageCompletion.hike_id == hike.id))
                hike.stop_stage = hike.start_stage = hike.end_stage = hike.track_collection_id = (
                    None
                )
                hike.route_direction = None
                db.flush()
                db.delete(previous)
                db.flush()
        protect_transaction(db, settings.media_root)
        template = new_template(db, name[:300], stages, settings.media_root, hike_id=hike.id)
        template.details = {"optimized_recording": selection.mode == "recorded"}
        db.flush()
    scope = select_itinerary(
        stages_for(db, template.id), selection.start_stage, selection.end_stage, selection.direction
    )
    change_template(db, hike, template, confirmed=confirmed)
    hike.route_direction = scope.direction
    hike.start_stage, hike.end_stage = selection.start_stage, selection.end_stage
    selected_ids = {stage.id for stage in scope.stages}
    if previous_id != template.id or (hike.stop_stage and hike.stop_stage not in selected_ids):
        hike.stop_stage = None
        enable(hike, "stopping_stage")
    if previous_id == template.id and before_scope != (
        hike.start_stage,
        hike.end_stage,
        hike.route_direction,
    ):
        db.execute(
            delete(StageCompletion).where(
                StageCompletion.hike_id == hike.id, StageCompletion.track_id.not_in(selected_ids)
            )
        )


@router.post("/preview/{role}")
def preview_source(role: Literal["planning", "recorded", "mapshare"], file: RouteFile) -> Preview:
    if role == "planning":
        try:
            title, uploads = template_upload(file.filename, file.decode())
            from knut_vandrar_backend.tracks.gpx import parse_gpx

            return Preview(
                title=title, point_count=sum(len(parse_gpx(stage.data)[1]) for stage in uploads)
            )
        except (ValueError, ET.ParseError) as error:
            raise hike_field_error("planning", str(error)) from error
    if role == "recorded":
        parts, _ = recording_input(file)
        points = [point for part in parts for line in part.segments for point in line]
        dates = [point.recorded_at for point in points if point.recorded_at is not None]
        return Preview(
            title=parts[0].name,
            parts=[part.filename for part in parts],
            point_count=len(points),
            first=min(dates, default=None),
            last=max(dates, default=None),
        )
    fixes, _ = kml_input(file)
    fixes = [fix for fix in fixes if fix.data.get("valid")]
    return Preview(
        point_count=len(fixes),
        first=min(fix.recorded_at for fix in fixes),
        last=max(fix.recorded_at for fix in fixes),
    )


@router.post("", status_code=201)
def create_import(body: HikeCreation, db: DatabaseSession) -> ImportedHike:
    digest = fingerprint(body, "create")
    lock_tracking(db)
    if prior := receipt(db, body.request_id, digest):
        return prior
    status = HikeStatus(body.status)
    if status == HikeStatus.PLANNED and (
        body.recorded or body.mapshare or (body.template and body.template.mode == "recorded")
    ):
        raise hike_field_error("recorded", "Use the past hike form to import actual observations.")
    recordings, _ = recording_input(body.recorded)
    inreach, _ = kml_input(body.mapshare)
    lock_location(db, body.location_id)
    hike = Hike(
        id=uuid4(),
        location_id=body.location_id,
        status=status,
        initial_status=status,
        published=False,
        time_zone=DEFAULT_HIKE_TIME_ZONE,
    )
    db.add(hike)
    db.flush()
    try:
        if body.template:
            assign_template(db, hike, body.template, recordings)
    except RouteScopeError as error:
        raise hike_field_error(error.field, str(error)) from error
    except ValueError as error:
        raise hike_field_error("template", str(error)) from error
    hike.time_zone = determine_time_zone(db, hike, recordings, inreach)
    if recordings:
        replace_recording(db, hike, recordings, settings.media_root)
    if inreach:
        replace_imported_points(db, hike, "mapshare", inreach)
    finish_operation(db, hike, initialize_stop=status == HikeStatus.ABORTED)
    location_title = db.scalar(
        select(LocationTranslation.name).where(
            LocationTranslation.location_id == body.location_id,
            LocationTranslation.locale_code == "en",
        )
    )
    template = (
        db.get(TrackCollection, hike.track_collection_id) if hike.track_collection_id else None
    )
    custom = (
        template.name if body.template and body.template.mode == "custom" and template else None
    )
    title = custom or next((part.name for part in recordings if part.name.strip()), None)
    if not title:
        title = (template.name if template else location_title) or "Hike"
        if hike.actual_start_at and (zone := hike_zone(hike)):
            day = hike.actual_start_at.astimezone(zone).date()
            title = f"{title} · {day.isoformat()}"
    title = title.strip()[:240]
    hike.translations.append(
        HikeTranslation(
            locale_code="en",
            title=title,
            slug=unique_slug(db, "en", title, hike.id),
            summary_markdown="",
        )
    )
    return commit_operation(
        db, body.request_id, digest, ImportedHike(id=hike.id, template_id=hike.track_collection_id)
    )


@router.get("/{hike_id}/datasets", openapi_extra={"x-admin-only": True})
def dataset_state(hike_id: UUID, db: DatabaseSession) -> DatasetState:
    hike = db.get(Hike, hike_id)
    if hike is None:
        raise HTTPException(404, "Hike not found.")

    def stored(role: str) -> bool:
        return bool(
            db.scalar(
                select(GarminPoint.source_id)
                .where(GarminPoint.hike_id == hike_id, GarminPoint.source == role)
                .limit(1)
            )
        )

    return DatasetState(
        recorded=stored("recorded")
        or bool(
            db.scalar(
                select(HikeRecordedFile.hike_id).where(HikeRecordedFile.hike_id == hike_id).limit(1)
            )
        ),
        mapshare=stored("mapshare"),
        mapshare_locked=has_raw_live(db, hike),
    )


@router.put("/{hike_id}/datasets/{role}")
def change_dataset(
    hike_id: UUID,
    role: Literal["recorded", "mapshare"],
    body: DatasetChange,
    db: DatabaseSession,
) -> ImportedHike:
    digest = fingerprint(body, f"{hike_id}:{role}")
    lock_tracking(db)
    if prior := receipt(db, body.request_id, digest):
        return prior
    hike = require_hike(db, hike_id, body.expected)
    if hike.status == HikeStatus.ONGOING:
        raise HTTPException(409, "Recorded datasets cannot be changed while the hike is ongoing.")
    if role == "mapshare" and body.file and has_raw_live(db, hike):
        raise HTTPException(409, "This hike already collected live inReach observations.")
    if role == "recorded":
        parts, duplicates = recording_input(body.file)
        fixes = replace_recording(db, hike, parts, settings.media_root)
        untimed = sum(
            point.recorded_at is None for part in parts for line in part.segments for point in line
        )
        duplicates += (
            sum(len(line) for part in parts for line in part.segments) - untimed - len(fixes)
        )
    else:
        fixes, duplicates = kml_input(body.file)
        replace_imported_points(db, hike, role, fixes)
        untimed = 0
    finish_operation(db, hike)
    eligible = (
        db.scalar(
            select(func.count()).select_from(eligible_points(hike, role).order_by(None).subquery())
        )
        or 0
    )
    return commit_operation(
        db,
        body.request_id,
        digest,
        ImportedHike(
            id=hike.id,
            points=eligible + untimed,
            duplicates=duplicates,
            excluded=len(fixes) - eligible,
        ),
    )


@router.put("/{hike_id}/template")
def import_template(hike_id: UUID, body: TemplateImport, db: DatabaseSession) -> ImportedHike:
    from knut_vandrar_backend.maps.geometry import track_bytes
    from knut_vandrar_backend.tracking.recordings import read_part

    lock_tracking(db)
    digest = fingerprint(body, f"{hike_id}:template")
    if prior := receipt(db, body.request_id, digest):
        return prior
    hike = require_hike(db, hike_id, body.expected)
    if body.selection.mode == "recorded" and hike.status not in TERMINAL:
        raise hike_field_error("template", "A recording-derived template requires a finished hike.")
    recordings = (
        [
            read_part(row.filename, track_bytes(settings.media_root, row.digest))
            for row in db.scalars(
                select(HikeRecordedFile)
                .where(HikeRecordedFile.hike_id == hike.id)
                .order_by(HikeRecordedFile.position)
            )
        ]
        if body.selection.mode == "recorded"
        else []
    )
    try:
        assign_template(db, hike, body.selection, recordings, confirmed=body.confirmed)
    except RouteScopeError as error:
        raise hike_field_error(error.field, str(error)) from error
    except ValueError as error:
        raise hike_field_error("template", str(error)) from error
    finish_operation(db, hike)
    return commit_operation(
        db, body.request_id, digest, ImportedHike(id=hike.id, template_id=hike.track_collection_id)
    )


@router.post("/{hike_id}/publish")
def publish(hike_id: UUID, db: DatabaseSession, expected: str | None = None) -> ImportedHike:
    lock_tracking(db)
    hike = require_hike(db, hike_id, expected)
    if not hike.published:
        if issues := publication_issues(db, hike):
            raise HTTPException(422, issues)
        hike.published, hike.provisional = True, False
        db.commit()
    return ImportedHike(id=hike.id, template_id=hike.track_collection_id)


@router.post("/{hike_id}/unpublish")
def unpublish(hike_id: UUID, db: DatabaseSession, expected: str | None = None) -> ImportedHike:
    lock_tracking(db)
    hike = require_hike(db, hike_id, expected)
    if hike.status == HikeStatus.ONGOING:
        raise HTTPException(409, "Change the lifecycle before unpublishing an ongoing hike.")
    hike.published = False
    db.commit()
    return ImportedHike(id=hike.id, template_id=hike.track_collection_id)
