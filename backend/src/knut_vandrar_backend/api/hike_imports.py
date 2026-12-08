"""Creation, dataset and route-import adapters for the shared hike editor."""

import hashlib
from datetime import UTC, datetime
from typing import Literal
from uuid import UUID, uuid4
from xml.etree import ElementTree as ET

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select

from knut_vandrar_backend.api.hikes import DatabaseSession, hike_field_error, publication_revision
from knut_vandrar_backend.api.tracks import RouteFile, lock_location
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
from knut_vandrar_backend.models.track import TrackCollection
from knut_vandrar_backend.models.tracking import GarminPoint, HikeImportOperation, HikeRecordedFile
from knut_vandrar_backend.settings import DEFAULT_HIKE_TIME_ZONE, settings
from knut_vandrar_backend.tracking.discovery import lock_tracking
from knut_vandrar_backend.tracking.garmin import Fix, parse_kml_import
from knut_vandrar_backend.tracking.recordings import (
    RecordingPart,
    RecordingRead,
    read_recording,
    recording_order,
    replace_imported_points,
    replace_recording,
)
from knut_vandrar_backend.tracking.store import eligible_points, has_raw_live
from knut_vandrar_backend.tracks.gpx import NS
from knut_vandrar_backend.tracks.itinerary import RouteScopeError, select_itinerary
from knut_vandrar_backend.tracks.metadata import stage_label, template_title
from knut_vandrar_backend.tracks.recorded_route import optimise_recording
from knut_vandrar_backend.tracks.selection import (
    apply_route_scope,
    change_template,
    release_owned_template,
    require_template_replacement,
    validate_selection,
)
from knut_vandrar_backend.tracks.service import (
    StageUpload,
    TemplateNameError,
    new_template,
    stages_for,
)
from knut_vandrar_backend.tracks.uploads import Orientation, PreparedTemplate, prepare_template
from knut_vandrar_backend.translations.core import unique_slug

router = APIRouter(prefix="/api/hike-imports", tags=["hike imports"])


class TemplateSelection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mode: Literal["existing", "custom", "recorded"]
    template_id: UUID | None = None
    planning: RouteFile | None = None
    start_stage: UUID | None = None
    end_stage: UUID | None = None
    start_position: int | None = Field(default=None, ge=1)
    end_position: int | None = Field(default=None, ge=1)
    direction: RouteDirection | None = None
    orientation: Orientation | None = None
    template_name: str | None = Field(default=None, max_length=300)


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
    overlapping_recordings: bool = False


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


def recording_input(file: RouteFile | None) -> RecordingRead:
    if not file:
        return RecordingRead([], 0, [])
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
        stages.append(StageUpload(ET.tostring(root), filename=part.filename))
    if not stages:
        raise ValueError("The recording contains no usable route geometry.")
    return stages


def prepare_recorded_template(
    recordings: list[RecordingPart], filename: str | None = None
) -> PreparedTemplate:
    if not recordings:
        raise ValueError("Upload an actual recording to derive a template.")
    ordered, overlaps = recording_order(recordings)
    return PreparedTemplate(
        filename or ordered[0].filename,
        template_title(ordered[0].name),
        derived_stages(ordered),
        overlapping_recordings=overlaps,
    )


def stored_recordings(db: DatabaseSession, hike_id: UUID) -> list[RecordingPart]:
    from knut_vandrar_backend.maps.geometry import track_bytes
    from knut_vandrar_backend.tracking.recordings import read_part

    rows = db.scalars(
        select(HikeRecordedFile)
        .where(HikeRecordedFile.hike_id == hike_id)
        .order_by(HikeRecordedFile.position)
    )
    return [read_part(row.filename, track_bytes(settings.media_root, row.digest)) for row in rows]


class PreparationInput(BaseModel):
    file: RouteFile | None = None
    recording: bool = False


class PreparationStage(BaseModel):
    position: int
    start: str | None
    end: str | None
    label: str | None


class PreparationPreview(BaseModel):
    name: str
    filename: str
    total: int
    preserve: list[PreparationStage]
    reverse: list[PreparationStage]
    overlapping_recordings: bool = False


def preparation_preview(template: PreparedTemplate) -> PreparationPreview:
    def projected_stages(orientation: Orientation) -> list[PreparationStage]:
        return [
            PreparationStage(
                position=position,
                start=stage.start,
                end=stage.end,
                label=stage_label(stage.number, stage.start, stage.end),
            )
            for position, stage in enumerate(template.oriented(orientation), start=1)
        ]

    return PreparationPreview(
        name=template.name,
        filename=template.filename,
        total=len(template.stages),
        preserve=projected_stages("preserve"),
        reverse=projected_stages("reverse"),
        overlapping_recordings=template.overlapping_recordings,
    )


@router.post("/template-preview")
def preview_template(body: PreparationInput) -> PreparationPreview:
    if body.file is None:
        raise hike_field_error("file", "Choose a GPX or ZIP file.")
    try:
        file = body.file
        prepared = (
            prepare_recorded_template(recording_input(file).parts, file.filename)
            if body.recording
            else prepare_template(file.filename, file.decode(), file.metadata)
        )
        return preparation_preview(prepared)
    except (ValueError, ET.ParseError) as error:
        raise hike_field_error("file", str(error)) from error


@router.get("/{hike_id}/recording-template-preview", openapi_extra={"x-admin-only": True})
def preview_recorded_template(hike_id: UUID, db: DatabaseSession) -> PreparationPreview:
    hike = db.get(Hike, hike_id)
    if hike is None or hike.status not in TERMINAL:
        raise HTTPException(404, "Recording unavailable.")
    try:
        return preparation_preview(prepare_recorded_template(stored_recordings(db, hike_id)))
    except ValueError as error:
        raise hike_field_error("recorded", str(error)) from error


def assign_template(
    db: DatabaseSession,
    hike: Hike,
    selection: TemplateSelection,
    recordings: list[RecordingPart],
    *,
    confirmed: bool = False,
) -> str | None:
    planning_title = None
    direction = selection.direction
    start_stage, end_stage = selection.start_stage, selection.end_stage
    if selection.mode == "existing":
        if (
            not selection.template_id
            or selection.planning
            or selection.orientation
            or selection.template_name
            or selection.start_position is not None
            or selection.end_position is not None
        ):
            raise ValueError("Choose an existing route template.")
        template = validate_selection(
            db, hike.id, hike.location_id, selection.template_id, lock=True
        )
        assert template is not None
    else:
        if selection.template_id or selection.start_stage or selection.end_stage:
            raise ValueError("Choose positions from the new template.")
        if selection.orientation is None:
            raise RouteScopeError("orientation", "Choose a canonical orientation.")
        if selection.mode == "custom":
            if not selection.planning:
                raise RouteScopeError("planning", "Upload the new planning GPX or ZIP.")
            file = selection.planning
            prepared = prepare_template(file.filename, file.decode(), file.metadata)
            planning_title = prepared.authored_title
        else:
            if (
                selection.planning
                or selection.direction
                or selection.start_position is not None
                or selection.end_position is not None
            ):
                raise ValueError("The recorded traversal establishes hike direction.")
            prepared = prepare_recorded_template(recordings)
            direction = (
                RouteDirection.FORWARD
                if selection.orientation == "preserve"
                else RouteDirection.BACKWARD
            )
        name = selection.template_name if selection.template_name is not None else prepared.name
        uploads = prepared.oriented(selection.orientation)
        protect_transaction(db, settings.media_root)
        if hike.track_collection_id:
            require_template_replacement(hike, published=False, confirmed=confirmed)
            release_owned_template(db, hike)
        try:
            template = new_template(db, name[:300], uploads, settings.media_root, hike_id=hike.id)
        except TemplateNameError as error:
            raise RouteScopeError("template_name", str(error)) from error
        template.details = {"optimized_recording": selection.mode == "recorded"}
        db.flush()
    stages = stages_for(db, template.id)
    if selection.mode == "custom":

        def stage_at(field: str, position: int | None) -> UUID | None:
            if position is None:
                return None
            if position > len(stages):
                raise RouteScopeError(field, "Choose a stage from the prepared route template.")
            return stages[position - 1].id

        start_stage = stage_at("start_stage", selection.start_position)
        end_stage = stage_at("end_stage", selection.end_position)
    scope = select_itinerary(stages, start_stage, end_stage, direction)
    change_template(db, hike, template, confirmed=confirmed)
    apply_route_scope(db, hike, scope, start_stage, end_stage)
    return planning_title


@router.post("/preview/{role}")
def preview_source(role: Literal["planning", "recorded", "mapshare"], file: RouteFile) -> Preview:
    if role == "planning":
        try:
            prepared = prepare_template(file.filename, file.decode(), file.metadata)
            title, uploads = prepared.name, prepared.stages
            from knut_vandrar_backend.tracks.gpx import parse_gpx

            return Preview(
                title=title,
                parts=[stage.filename for stage in uploads if stage.filename is not None],
                point_count=sum(len(parse_gpx(stage.data)[1]) for stage in uploads),
            )
        except (ValueError, ET.ParseError) as error:
            raise hike_field_error("planning", str(error)) from error
    if role == "recorded":
        recording = recording_input(file)
        parts = recording.parts
        points = [point for part in parts for line in part.segments for point in line]
        dates = [point.recorded_at for point in points if point.recorded_at is not None]
        return Preview(
            title=parts[0].name,
            parts=recording.filenames,
            point_count=len(points),
            first=min(dates, default=None),
            last=max(dates, default=None),
            overlapping_recordings=recording.overlapping_recordings,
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
    recordings = recording_input(body.recorded).parts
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
        planning_title = (
            assign_template(db, hike, body.template, recordings) if body.template else None
        )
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
    title = planning_title or next((part.name for part in recordings if part.name.strip()), None)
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
        recording = recording_input(body.file)
        parts, duplicates = recording.parts, recording.duplicates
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
    lock_tracking(db)
    digest = fingerprint(body, f"{hike_id}:template")
    if prior := receipt(db, body.request_id, digest):
        return prior
    hike = require_hike(db, hike_id, body.expected)
    if body.selection.mode == "recorded" and hike.status not in TERMINAL:
        raise hike_field_error("template", "A recording-derived template requires a finished hike.")
    recordings = stored_recordings(db, hike.id) if body.selection.mode == "recorded" else []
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
