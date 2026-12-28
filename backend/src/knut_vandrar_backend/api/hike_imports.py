"""Creation, dataset and route-import adapters for the shared hike editor."""

from datetime import UTC, datetime
from typing import Literal
from uuid import UUID, uuid4
from xml.etree import ElementTree as ET

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.auth import require_admin_auth
from knut_vandrar_backend.api.hikes import DatabaseSession
from knut_vandrar_backend.api.tracks import lock_location
from knut_vandrar_backend.api.upload_limits import UploadBoundRoute
from knut_vandrar_backend.hikes.datasets import (
    apply_datasets,
    dataset_outcome,
    kml_input,
    recording_input,
    replace_mapshare,
)
from knut_vandrar_backend.hikes.errors import HikeFieldError
from knut_vandrar_backend.hikes.lifecycle import TERMINAL, hike_zone
from knut_vandrar_backend.hikes.operations import (
    ImportedHike,
    commit_operation,
    fingerprint,
    receipt,
)
from knut_vandrar_backend.hikes.publication import (
    PublicationError,
    publication_issues,
    publication_revision,
    validate_final_publication,
)
from knut_vandrar_backend.hikes.reconcile import reconcile_hike, selected_route
from knut_vandrar_backend.locations.photos import relink_photos
from knut_vandrar_backend.media.transactions import protect_transaction
from knut_vandrar_backend.models.enums import HikeStatus, RouteDirection
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.location import LocationTranslation
from knut_vandrar_backend.models.track import TrackCollection
from knut_vandrar_backend.models.tracking import HikeMapShareFile, HikeNormalizedEvidence
from knut_vandrar_backend.settings import DEFAULT_HIKE_TIME_ZONE, settings
from knut_vandrar_backend.tracking.discovery import lock_tracking
from knut_vandrar_backend.tracking.garmin import Fix
from knut_vandrar_backend.tracking.imported_evidence import ImportedInputs
from knut_vandrar_backend.tracking.recordings import (
    RecordingPart,
    recorded_files,
    recording_order,
    replace_recording,
    stored_recordings,
)
from knut_vandrar_backend.tracking.store import has_raw_live
from knut_vandrar_backend.tracks.gpx import NS
from knut_vandrar_backend.tracks.itinerary import RouteScopeError, select_itinerary
from knut_vandrar_backend.tracks.metadata import stage_label, template_title
from knut_vandrar_backend.tracks.recorded_route import optimise_recording
from knut_vandrar_backend.tracks.selection import (
    apply_route_scope,
    change_template,
    release_owned_template,
    require_template_replacement,
    retire_superseded_template,
    validate_selection,
)
from knut_vandrar_backend.tracks.service import (
    StageUpload,
    TemplateNameError,
    new_template,
    stages_for,
)
from knut_vandrar_backend.tracks.uploads import (
    Orientation,
    PreparedTemplate,
    RouteFile,
    prepare_template,
)
from knut_vandrar_backend.translations.core import SOURCE_LOCALE, unique_slug
from knut_vandrar_backend.translations.lifecycle import preserve_public_slug

router = APIRouter(prefix="/api/hike-imports", tags=["hike imports"], route_class=UploadBoundRoute)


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


class DatasetState(BaseModel):
    recorded: bool
    mapshare: bool
    mapshare_locked: bool
    recorded_original: bool = False
    mapshare_original: bool = False


class Preview(BaseModel):
    point_count: int
    title: str | None = None
    parts: list[str] = []
    first: datetime | None = None
    last: datetime | None = None
    overlapping_recordings: bool = False


def require_hike(db: DatabaseSession, hike_id: UUID, expected: str | None = None) -> Hike:
    hike = db.get(Hike, hike_id, with_for_update=True)
    if hike is None:
        raise HTTPException(404, "Hike not found.")
    if expected is not None and publication_revision(hike) != expected:
        raise HTTPException(412, {"code": "context_changed"})

    return hike


def finish_operation(
    db: DatabaseSession,
    hike: Hike,
    *,
    initialize_stop: bool = False,
    inputs: ImportedInputs | None = None,
) -> None:
    try:
        reconcile_hike(db, hike, datetime.now(UTC), initialize_stop=initialize_stop, inputs=inputs)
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
    """Prefer a unique observed zone, then the route. Ambiguous evidence needs an editor choice."""
    from tzfpy import get_tzs

    def zones(coordinates: list[float]) -> set[str]:
        return {zone for zone in get_tzs(*coordinates[:2]) if not zone.startswith("Etc/")}

    observed = _first_observed_coordinates(parts, fixes)
    route = selected_route(db, hike)
    route_start = None
    if route:
        route_start = route.start

    ambiguous = False
    for coordinates in (observed, route_start):
        if not coordinates:
            continue

        choices = zones(coordinates)
        if len(choices) == 1:
            return choices.pop()
        if len(choices) > 1:
            ambiguous = True

    route_zones = set()
    if route:
        for line in route.lines:
            for coordinates in line:
                route_zones.update(zones(coordinates))
                if len(route_zones) > 1:
                    return None

    if len(route_zones) == 1:
        return route_zones.pop()
    if ambiguous:
        return None

    return DEFAULT_HIKE_TIME_ZONE


def _first_observed_coordinates(parts: list[RecordingPart], fixes: list[Fix]) -> list[float] | None:
    segments = (line for part in parts for line in part.segments)
    first_line = next((line for line in segments if line), None)
    if first_line and first_line[0].coordinates:
        return first_line[0].coordinates

    for fix in fixes:
        if fix.data.get("valid"):
            coordinates: list[float] = fix.data["coordinates"]

            return coordinates

    return None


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
        raise HikeFieldError("file", "Choose a GPX or ZIP file.")

    try:
        file = body.file

        if body.recording:
            prepared = prepare_recorded_template(recording_input(file).parts, file.filename)
        else:
            prepared = prepare_template(file.filename, file.decode(), file.metadata)

        return preparation_preview(prepared)
    except (ValueError, ET.ParseError) as error:
        raise HikeFieldError("file", str(error)) from error


@router.get(
    "/{hike_id}/recording-template-preview",
    dependencies=[Depends(require_admin_auth)],
    openapi_extra={"x-admin-only": True},
)
def preview_recorded_template(hike_id: UUID, db: DatabaseSession) -> PreparationPreview:
    hike = db.get(Hike, hike_id)
    if hike is None or hike.status not in TERMINAL:
        raise HTTPException(404, "Recording unavailable.")

    try:
        return preparation_preview(
            prepare_recorded_template(stored_recordings(db, hike_id, settings.media_root))
        )
    except ValueError as error:
        raise HikeFieldError("recorded", str(error)) from error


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

            if selection.orientation == "preserve":
                direction = RouteDirection.FORWARD
            else:
                direction = RouteDirection.BACKWARD

        if selection.template_name is not None:
            name = selection.template_name
        else:
            name = prepared.name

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
            raise HikeFieldError("planning", str(error)) from error
    if role == "recorded":
        recording = recording_input(file)
        parts = recording.parts
        points = [point for part in parts for line in part.segments for point in line]
        if len(recording.filenames) > 1:
            return Preview(
                parts=recording.filenames,
                point_count=len(points),
                overlapping_recordings=recording.overlapping_recordings,
            )

        dates = [point.recorded_at for point in points if point.recorded_at is not None]

        return Preview(
            title=parts[0].name,
            parts=recording.filenames,
            point_count=len(points),
            first=min(dates, default=None),
            last=max(dates, default=None),
            overlapping_recordings=recording.overlapping_recordings,
        )

    imported = kml_input(file)
    assert imported is not None
    fixes = [fix for fix in imported.fixes if fix.data.get("valid")]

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
        raise HikeFieldError("recorded", "Use the past hike form to import actual observations.")

    recordings = recording_input(body.recorded).parts
    inreach = kml_input(body.mapshare)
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
        planning_title = None
        if body.template:
            planning_title = assign_template(db, hike, body.template, recordings)
    except RouteScopeError as error:
        raise HikeFieldError(error.field, str(error)) from error
    except ValueError as error:
        raise HikeFieldError("template", str(error)) from error

    fixes = None
    if inreach:
        fixes = inreach.fixes

    hike.time_zone = determine_time_zone(db, hike, recordings, fixes or [])
    if recordings:
        replace_recording(db, hike, recordings, settings.media_root)
    if inreach:
        replace_mapshare(db, hike, inreach, settings.media_root)

    finish_operation(
        db,
        hike,
        initialize_stop=status == HikeStatus.ABORTED,
        inputs=ImportedInputs(recorded=recordings, mapshare=fixes),
    )
    location_title = db.scalar(
        select(LocationTranslation.name).where(
            LocationTranslation.location_id == body.location_id,
            LocationTranslation.locale_code == SOURCE_LOCALE,
        )
    )

    template = None
    if hike.track_collection_id:
        template = db.get(TrackCollection, hike.track_collection_id)

    title = planning_title or next((part.name for part in recordings if part.name.strip()), None)
    if not title:
        fallback = location_title
        if template:
            fallback = template.name

        title = fallback or "Hike"
        if hike.actual_start_at and (zone := hike_zone(hike)):
            day = hike.actual_start_at.astimezone(zone).date()
            title = f"{title} · {day.isoformat()}"

    title = title.strip()[:240]
    hike.translations.append(
        HikeTranslation(
            locale_code=SOURCE_LOCALE,
            title=title,
            slug=unique_slug(db, SOURCE_LOCALE, title, hike.id),
            summary_markdown="",
        )
    )

    return commit_operation(
        db, body.request_id, digest, ImportedHike(id=hike.id, template_id=hike.track_collection_id)
    )


@router.get(
    "/{hike_id}/datasets",
    dependencies=[Depends(require_admin_auth)],
    openapi_extra={"x-admin-only": True},
)
def dataset_state(hike_id: UUID, db: DatabaseSession) -> DatasetState:
    hike = db.get(Hike, hike_id)
    if hike is None:
        raise HTTPException(404, "Hike not found.")

    recorded = bool(recorded_files(db, hike.id))
    mapshare = db.get(HikeMapShareFile, hike.id)

    return DatasetState(
        recorded=recorded or db.get(HikeNormalizedEvidence, (hike.id, "recorded")) is not None,
        mapshare=mapshare is not None
        or db.get(HikeNormalizedEvidence, (hike.id, "mapshare")) is not None,
        mapshare_locked=has_raw_live(db, hike),
        recorded_original=recorded,
        mapshare_original=mapshare is not None and mapshare.evidence_origin == "original-kml",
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
    changes = apply_datasets(db, hike, {role: body.file}, settings.media_root)
    if changes.changed:
        finish_operation(db, hike, inputs=changes.inputs)

    outcome = dataset_outcome(db, hike, role, changes.applied[role], settings.media_root)

    return commit_operation(
        db,
        body.request_id,
        digest,
        ImportedHike(
            id=hike.id,
            points=outcome.points,
            duplicates=outcome.duplicates,
            excluded=outcome.excluded,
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
        raise HikeFieldError("template", "A recording-derived template requires a finished hike.")

    previous_template_id = hike.track_collection_id
    if previous_template_id is not None:
        protect_transaction(db, settings.media_root)

    if body.selection.mode == "recorded":
        recordings = stored_recordings(db, hike.id, settings.media_root)
    else:
        recordings = []

    try:
        assign_template(db, hike, body.selection, recordings, confirmed=body.confirmed)
    except RouteScopeError as error:
        raise HikeFieldError(error.field, str(error)) from error
    except ValueError as error:
        raise HikeFieldError("template", str(error)) from error

    finish_operation(db, hike)
    retire_superseded_template(db, hike, previous_template_id)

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
    withdraw_hike(db, hike)
    db.commit()

    return ImportedHike(id=hike.id, template_id=hike.track_collection_id)


def withdraw_hike(db: Session, hike: Hike, *, with_location: bool = False) -> None:
    if hike.status == HikeStatus.ONGOING:
        raise HTTPException(409, "Change the lifecycle before unpublishing an ongoing hike.")
    if hike.published:
        for translation in hike.translations:
            preserve_public_slug(db, translation)

        # A joint withdrawal keeps the draft gallery, including its prepared cover.
        if not with_location:
            relink_photos(db, hike.id, hike.location_id)
        hike.published = False
