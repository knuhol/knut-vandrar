"""Public route and progress reads, plus authenticated, read-only historical replay."""

import hashlib
import logging
from datetime import UTC, datetime, timedelta
from statistics import median
from typing import Any, Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import AwareDatetime, BaseModel, Field, ValidationError
from sqlalchemy import Select, false, func
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.auth import AdminViewer, require_admin_auth
from knut_vandrar_backend.api.editing import SectionPatch, require_draft_owner, validation_response
from knut_vandrar_backend.api.hike_visibility import require_visible_hike
from knut_vandrar_backend.api.hikes import DatabaseSession
from knut_vandrar_backend.api.schemas.hike import BulkWandChange
from knut_vandrar_backend.api.schemas.overnight import OvernightStayRead
from knut_vandrar_backend.hikes.lifecycle import TERMINAL, hike_zone, tracking_window
from knut_vandrar_backend.hikes.publication import PublicationError, validate_final_publication
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tracking import (
    DEFAULT_TRACKING_INTERVAL_MINUTES,
    GarminPoint,
    GarminSettings,
    GarminSync,
    HikeReplay,
)
from knut_vandrar_backend.overnights.detect import candidates, group
from knut_vandrar_backend.overnights.location import (
    check_location,
    project_toward_route,
)
from knut_vandrar_backend.overnights.poi import DEFAULT, resolve_accommodation
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.stages.service import (
    AdminStageRead,
    StageOverride,
    StageRead,
    StageStatus,
    apply_stage_overrides,
    bulk_override,
    project_crossings,
    read_stages,
)
from knut_vandrar_backend.tracking.discovery import lock_tracking
from knut_vandrar_backend.tracking.fixtures import load_recording
from knut_vandrar_backend.tracking.garmin import Fix, utc
from knut_vandrar_backend.tracking.match import Projection, match
from knut_vandrar_backend.tracking.replay import ReplayState, replay_state
from knut_vandrar_backend.tracking.routes import (
    CompiledRoute,
    compiled_route,
    finish_offset,
    presentation,
)
from knut_vandrar_backend.tracking.store import eligible_live_points, inreach_fixes, inreach_source
from knut_vandrar_backend.tracking.worker import ongoing_hikes
from knut_vandrar_backend.tracks.download import download_gpx

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/hikes", tags=["tracking"])
FRESH_FIX_WINDOW = timedelta(minutes=30)
TRACKING_TIME_ZONE = ZoneInfo("Europe/Stockholm")
MINIMUM_ESTIMATE_AGE = timedelta(days=3)
TrackStatus = Literal["notStarted", "active", "awaiting", "stopped", "unavailable", "conflict"]


class MapOverlay(BaseModel):
    routeColorToken: str
    outlineColorToken: str
    startColorToken: str
    routeWidth: float
    outlineWidth: float
    markerRadius: float
    markerStrokeWidth: float


class RoutePoint(BaseModel):
    coordinates: list[float]
    line: int
    edge: int


class PlannedMap(BaseModel):
    tracking_only: bool = False
    connections: list[list[list[float]]] = Field(default_factory=list)
    revision: str
    hike_status: HikeStatus | None = None
    lines: list[list[list[float]]]
    bounds: list[list[float]]
    start: list[float]
    finish: list[float]
    labels: dict[str, str | None]
    circular: bool
    total: float
    stop: RoutePoint | None = None
    style: dict[str, Any]
    overlay: MapOverlay
    tokens: dict[str, str]
    stages: list[StageRead] = Field(default_factory=list)


class Position(RoutePoint):
    distance: float
    offset: float
    recorded_at: datetime


class Progress(BaseModel):
    revision: str
    status: TrackStatus
    operational_replay: ReplayState | None = None
    position: Position | None = None
    first_recorded_at: datetime | None = None
    latest_recorded_at: datetime | None = None
    tracking_interval_minutes: int | None = None
    latest_retrieved_at: datetime | None = None
    average_metres_per_day: float | None = None
    walking_metres_per_hour: float | None = None
    current_walking_metres_per_hour: float | None = None
    completed: float | None
    remaining: float
    percentage: float
    backtracked: float
    stage_statuses: dict[str, StageStatus] = Field(default_factory=dict)


class Replay(BaseModel):
    route: PlannedMap | None = None
    progress: Progress
    overnight_stays: list[OvernightStayRead]
    start: datetime
    end: datetime


def _planned(hike: Hike, route: CompiledRoute, stages: list[AdminStageRead]) -> PlannedMap:
    config, style, tokens = presentation()
    from knut_vandrar_backend.tracks.recorded_route import visual_connections

    itinerary = public_itinerary(hike, route, stages)
    return PlannedMap(
        connections=visual_connections(route.lines) if route.optimized_recording else [],
        revision=route.revision,
        hike_status=hike.status,
        lines=route.lines,
        bounds=route.bounds,
        start=route.start,
        finish=route.finish,
        labels=route.labels,
        circular=route.circular,
        total=route.index.total,
        stop=RoutePoint.model_validate(route.stop) if route.stop else None,
        style=style,
        overlay=MapOverlay.model_validate(config["overlay"]),
        tokens=tokens,
        stages=itinerary if len(stages) > 1 else [],
    )


def _hike(db: DatabaseSession, hike_id: UUID, *, for_update: bool = False) -> Hike:
    hike = db.get(Hike, hike_id, with_for_update=for_update)
    if hike is None:
        raise HTTPException(404, "Dynamic map unavailable")
    return hike


def _route(db: DatabaseSession, hike: Hike) -> CompiledRoute:
    try:
        return compiled_route(db, hike)
    except (OSError, ValueError) as exc:
        logger.info("Dynamic map unavailable for hike %s: %s", hike.id, exc)
        raise HTTPException(404, "Planned route unavailable") from exc


def live_map_points(hike: Hike, sync: GarminSync | None, now: datetime) -> Select[GarminPoint]:
    start, _ = tracking_window(hike)
    since = utc(sync.started_at) if start is None and sync else None
    query = eligible_live_points(hike, since=since, until=now)
    return query.where(false()) if start is None and since is None else query


def _fix(row: GarminPoint) -> Fix:
    return Fix(row.source_id, utc(row.recorded_at), utc(row.retrieved_at), row.data)


def _geometry_revision(count: int, latest: Fix) -> str:
    value = f"{count}:{latest.recorded_at.isoformat()}:{latest.data['coordinates']}"
    return hashlib.sha256(value.encode()).hexdigest()


def _position(route: CompiledRoute, projection: Projection) -> Position:
    total = route.index.total
    finish = route.lines[-1][-1][:2]
    offset = finish_offset(route, projection)
    if offset is not None:
        return Position(
            coordinates=finish,
            line=len(route.lines) - 1,
            edge=len(route.lines[-1]) - 2,
            distance=total,
            offset=offset,
            recorded_at=projection.fix.recorded_at,
        )
    return Position(
        coordinates=projection.coordinates,
        line=projection.edge.line,
        edge=projection.edge.index,
        distance=projection.distance,
        offset=projection.offset,
        recorded_at=projection.fix.recorded_at,
    )


def _local_midnight(now: datetime, time_zone: ZoneInfo = TRACKING_TIME_ZONE) -> datetime:
    local = now.astimezone(time_zone)
    return local.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(UTC)


def _daily_distance(
    route: CompiledRoute, fixes: list[Fix], cutoff: datetime, *, replay: bool
) -> float:
    # Late transmissions count at the next checkpoint. Replay uses recorded time.
    checkpoint = [
        fix
        for fix in fixes
        if fix.recorded_at <= cutoff
        and (replay or fix.retrieved_at is None or fix.retrieved_at <= cutoff)
    ]
    projection, _ = match(route.index, checkpoint, backtracking=replay)
    return _position(route, projection).distance if projection else 0.0


def _current_walking_metres_per_hour(
    accepted: list[Projection], latest: Fix | None
) -> float | None:
    if len(accepted) < 2 or accepted[-1].fix != latest:
        return None
    previous, current = accepted[-2:]
    hours = (current.fix.recorded_at - previous.fix.recorded_at) / timedelta(hours=1)
    return abs(current.distance - previous.distance) / hours if hours > 0 else None


def _walking_metres_per_hour(accepted: list[Projection]) -> float | None:
    if len(accepted) < 4:
        return None
    cutoff = accepted[-1].fix.recorded_at - timedelta(days=2)
    speeds = []
    for index in range(len(accepted) - 1, 0, -1):
        previous, current = accepted[index - 1], accepted[index]
        if previous.fix.recorded_at < cutoff:
            break
        hours = (current.fix.recorded_at - previous.fix.recorded_at) / timedelta(hours=1)
        forward_metres = current.distance - previous.distance
        # Ignore jitter and long gaps that could include an overnight stop.
        if 0 < hours <= 0.75 and forward_metres >= max(30, 500 * hours):
            speeds.append(forward_metres / hours)
            if len(speeds) == 6:
                break
    return median(speeds) if len(speeds) >= 3 else None


def _progress(
    route: CompiledRoute,
    fixes: list[Fix],
    now: datetime,
    *,
    replay: bool = False,
    tracking_interval_minutes: int | None = None,
    time_zone: ZoneInfo | None = TRACKING_TIME_ZONE,
) -> Progress:
    # Replay and live matching see only the effective-time prefix.
    fixes = [fix for fix in fixes if fix.recorded_at <= now]
    accepted: list[Projection] = []
    projection, furthest = match(route.index, fixes, backtracking=replay, accepted=accepted)
    first = next((fix for fix in fixes if fix.data["valid"]), None)
    latest = next((fix for fix in reversed(fixes) if fix.data["valid"]), None)
    event = next(
        (
            fix.data["event"].lower()
            for fix in reversed(fixes)
            if "tracking turned" in fix.data["event"].lower()
        ),
        "",
    )
    status: TrackStatus = "notStarted"
    if event and "turned off" in event:
        status = "stopped"
    elif latest:
        status = "active" if now - latest.recorded_at < FRESH_FIX_WINDOW else "awaiting"
    elif event:
        status = "awaiting"

    position = _position(route, projection) if projection else None
    completed = position.distance if position else 0.0
    total = route.index.total
    average = None
    cutoff = _local_midnight(now, time_zone) if time_zone else None
    if first and cutoff and cutoff - first.recorded_at >= MINIMUM_ESTIMATE_AGE:
        days = (cutoff - first.recorded_at) / timedelta(days=1)
        daily_distance = _daily_distance(route, fixes, cutoff, replay=replay)
        average = daily_distance / days
    return Progress(
        revision=route.revision,
        status=status,
        tracking_interval_minutes=tracking_interval_minutes
        if status in ("active", "awaiting")
        else None,
        position=position,
        first_recorded_at=first.recorded_at if first else None,
        latest_recorded_at=latest.recorded_at if latest else None,
        latest_retrieved_at=latest.retrieved_at if latest else None,
        average_metres_per_day=average,
        walking_metres_per_hour=_walking_metres_per_hour(accepted),
        current_walking_metres_per_hour=_current_walking_metres_per_hour(accepted, latest)
        if status in ("active", "awaiting")
        else None,
        completed=completed,
        remaining=total - completed,
        percentage=100 if completed == total else 100 * completed / total,
        backtracked=max(0.0, furthest - completed),
    )


def public_stage_result(stage: AdminStageRead) -> AdminStageRead:
    if stage.status == "pending":
        return stage.model_copy(update={"completion_date": None, "completion_at": None})
    return stage


def public_itinerary(
    hike: Hike, route: CompiledRoute, stages: list[AdminStageRead]
) -> list[StageRead]:
    stop = route.stop if hike.status == HikeStatus.ABORTED else None
    if stop is None:
        return [public_stage_result(stage) for stage in stages]
    result: list[StageRead] = []
    for stage in stages:
        if stage.first_line > stop["line"]:
            break
        if stage.last_line >= stop["line"]:
            if not route.stop_at_stage_end:
                stage = stage.model_copy(update={"status": "pending"})
            result.append(public_stage_result(stage))
            break
        result.append(public_stage_result(stage))
    return result


def _stage_statuses(stages: list[AdminStageRead]) -> dict[str, StageStatus]:
    return {
        str(stage.track_id): StageStatus(
            status=stage.status,
            completion_date=stage.completion_date,
            completion_at=stage.completion_at,
        )
        for stage in map(public_stage_result, stages)
    }


@router.get(
    "/{hike_id:uuid}/planned-map",
    response_model=PlannedMap,
    responses={
        204: {"description": "The hike has no live tracking geometry yet"},
        404: {"description": "The planned route is unavailable"},
    },
)
def get_planned_map(
    hike_id: UUID, db: DatabaseSession, response: Response, admin: AdminViewer, locale: str = "en"
) -> PlannedMap | Response:
    response.headers["Cache-Control"] = "no-store"
    hike = require_visible_hike(db, hike_id, locale, admin)
    playback = _map_playback(db, hike_id) if hike.status == HikeStatus.ONGOING else None
    if not hike.track_collection_id:
        now = datetime.now(UTC)
        if hike.status == HikeStatus.ONGOING:
            fixes = [
                _fix(row)
                for row in db.scalars(
                    live_map_points(
                        hike, db.get(GarminSync, hike_id), playback.time if playback else now
                    )
                )
            ]
            if not fixes:
                return Response(status_code=204, headers={"Cache-Control": "no-store"})
        elif hike.status in TERMINAL:
            # Keep the existing published route for completed hikes without a route template.
            fixes = inreach_fixes(db, hike, until=now)
        else:
            fixes = []
        if not fixes:
            raise HTTPException(404, "Tracking geometry unavailable")
        points = [fix.data["coordinates"] for fix in fixes]
        xs, ys = zip(*points, strict=True)
        config, style, tokens = presentation()
        return PlannedMap(
            tracking_only=True,
            revision=_geometry_revision(len(fixes), fixes[-1]),
            hike_status=hike.status,
            lines=[points] if len(points) > 1 else [[points[0], points[0]]],
            bounds=[[min(xs), min(ys)], [max(xs), max(ys)]],
            start=points[0],
            finish=points[-1],
            labels={
                "start": hike.start_point,
                "finish": None if hike.status == HikeStatus.ABORTED else hike.end_point,
            },
            circular=False,
            total=0,
            style=style,
            overlay=MapOverlay.model_validate({**config["overlay"], "routeColorToken": "error"}),
            tokens=tokens,
        )
    route = _route(db, hike)
    return _planned(hike, route, read_stages(db, hike, route))


@router.get(
    "/{hike_id:uuid}/stages",
    response_model=list[AdminStageRead],
    dependencies=[Depends(require_admin_auth)],
    openapi_extra={"x-admin-only": True},
)
def get_admin_stages(hike_id: UUID, db: DatabaseSession) -> list[AdminStageRead]:
    hike = _hike(db, hike_id)
    if hike.track_collection_id is None:
        return []
    return read_stages(db, hike, _route(db, hike))


class StageBulkWandChange(BulkWandChange):
    expected: dict[UUID, StageOverride] | None = None


@router.post(
    "/{hike_id:uuid}/stages/automation/preview",
    dependencies=[Depends(require_admin_auth)],
    openapi_extra={"x-admin-only": True},
)
def preview_itinerary_automation(
    hike_id: UUID, body: StageBulkWandChange, db: DatabaseSession
) -> list[AdminStageRead]:
    return itinerary_automation(hike_id, body, db, preview=True)


@router.put(
    "/{hike_id:uuid}/stages/automation",
    response_model=list[AdminStageRead],
    dependencies=[Depends(require_admin_auth)],
)
def set_itinerary_automation(
    hike_id: UUID, body: StageBulkWandChange, db: DatabaseSession
) -> list[AdminStageRead]:
    return itinerary_automation(hike_id, body, db)


def itinerary_automation(
    hike_id: UUID, body: StageBulkWandChange, db: DatabaseSession, *, preview: bool = False
) -> list[AdminStageRead]:
    lock_tracking(db)
    hike = _hike(db, hike_id, for_update=True)
    if hike.track_collection_id is None:
        if body.expected:
            raise HTTPException(412, {"code": "context_changed"})
        return []
    route = _route(db, hike)
    stages = read_stages(db, hike, route)
    if body.expected is not None and body.expected != {
        stage.track_id: stage.override for stage in stages
    }:
        raise HTTPException(412, {"code": "context_changed"})
    updates = []
    for stage in stages:
        override = bulk_override(stage, body.enabled)
        if override != stage.override:
            updates.append((stage, override))
    savepoint = db.begin_nested() if preview else None
    try:
        apply_stage_overrides(db, hike, updates)
        db.flush()
        if not preview:
            validate_final_publication(db, hike)
        result = read_stages(db, hike, route)
        if not preview:
            db.commit()
        return result
    except PublicationError as exc:
        raise HTTPException(422, exc.issues) from exc
    finally:
        if savepoint is not None:
            savepoint.rollback()


@router.post(
    "/{hike_id:uuid}/stages/{track_id:uuid}/preview",
    dependencies=[Depends(require_admin_auth)],
    openapi_extra={"x-admin-only": True},
)
def preview_stage_override(
    hike_id: UUID, track_id: UUID, patch: SectionPatch, db: DatabaseSession
) -> AdminStageRead:
    savepoint = db.begin_nested()
    try:
        return apply_stage_patch(hike_id, track_id, patch, db)
    finally:
        savepoint.rollback()


@router.patch(
    "/{hike_id:uuid}/stages/{track_id:uuid}",
    response_model=AdminStageRead,
    dependencies=[Depends(require_admin_auth)],
)
def patch_stage_override(
    hike_id: UUID,
    track_id: UUID,
    patch: SectionPatch,
    db: DatabaseSession,
    draft_owner: UUID | None = None,
) -> AdminStageRead:
    result = apply_stage_patch(hike_id, track_id, patch, db, draft_owner)
    db.commit()
    return result


def apply_stage_patch(
    hike_id: UUID,
    track_id: UUID,
    patch: SectionPatch,
    db: DatabaseSession,
    draft_owner: UUID | None = None,
) -> AdminStageRead:
    lock_tracking(db)
    hike = _hike(db, hike_id, for_update=True)
    require_draft_owner(db, draft_owner, hike_id)
    route = _route(db, hike)
    stage = stage_to_edit(db, hike, route, track_id)
    values = patch.apply(stage.override.model_dump(mode="json"))
    fields = {change.path[0] for change in patch.changes}
    if "completion_documented" not in fields and any(
        name in fields and values[name] is not None for name in ("completion_date", "completion_at")
    ):
        values["completion_documented"] = True
    override = patch.validate_values(StageOverride, values)
    return apply_stage_override(db, hike, route, stage, override)


@router.put(
    "/{hike_id:uuid}/stages/{track_id:uuid}",
    response_model=AdminStageRead,
    dependencies=[Depends(require_admin_auth)],
)
def put_stage_override(
    hike_id: UUID, track_id: UUID, body: StageOverride, db: DatabaseSession
) -> AdminStageRead:
    lock_tracking(db)
    hike = _hike(db, hike_id, for_update=True)
    route = _route(db, hike)
    stage = stage_to_edit(db, hike, route, track_id)
    changes = body.model_dump(exclude_unset=True)
    if changes.get("completion_at") is not None:
        changes.setdefault("completion_date", None)
    if changes.get("completion_date") is not None:
        changes.setdefault("completion_at", None)
    if changes.get("completion_documented") is False:
        changes.setdefault("completion_at", None)
        changes.setdefault("completion_date", None)
    try:
        override = StageOverride.model_validate({**stage.override.model_dump(), **changes})
    except ValidationError as exc:
        raise validation_response(exc) from exc
    result = apply_stage_override(db, hike, route, stage, override)
    db.commit()
    return result


def stage_to_edit(db: Session, hike: Hike, route: CompiledRoute, track_id: UUID) -> AdminStageRead:
    stage = next(
        (stage for stage in read_stages(db, hike, route) if stage.track_id == track_id), None
    )
    if stage is None:
        raise HTTPException(404, "Stage unavailable")
    return stage


def apply_stage_override(
    db: Session, hike: Hike, route: CompiledRoute, stage: AdminStageRead, override: StageOverride
) -> AdminStageRead:
    if "stage_status" not in stage.automation and (
        override.status == "pending" or override.status != stage.override.status
    ):
        raise HTTPException(
            422, [{"loc": ["status"], "msg": "Completion status is fixed on a completed hike."}]
        )
    if override.completion_at is not None:
        try:
            zone = hike_zone(hike)
            if zone:
                override.completion_at.astimezone(zone)
        except OverflowError as exc:
            raise HTTPException(
                422,
                [
                    {
                        "loc": ["completion_at"],
                        "msg": "Completion timestamp is out of range in the hike time zone",
                    }
                ],
            ) from exc
    apply_stage_overrides(db, hike, [(stage, override)])
    return stage_to_edit(db, hike, route, stage.track_id)


@router.get(
    "/{hike_id:uuid}/route.gpx",
    response_class=Response,
    responses={200: {"content": {"application/gpx+xml": {}}}},
)
def download_route(
    hike_id: UUID, db: DatabaseSession, admin: AdminViewer, locale: str = "en"
) -> Response:
    route = _route(db, require_visible_hike(db, hike_id, locale, admin))
    return Response(
        download_gpx(route.files, settings.media_root),
        media_type="application/gpx+xml",
        headers={"Content-Disposition": 'attachment; filename="hike-route.gpx"'},
    )


# The public surface has at most one live hike. Share its latest projection across
# visitors while recomputing staleness against the current time on every request.
_live_snapshot: tuple[tuple[object, ...], Progress] | None = None


def _live_progress(
    db: DatabaseSession,
    hike: Hike,
    sync: GarminSync | None,
    route: CompiledRoute,
    now: datetime,
    tracking_interval_minutes: int | None,
    time_zone: ZoneInfo | None,
    *,
    live_only: bool,
    replaying: bool,
) -> Progress:
    global _live_snapshot
    start, end = tracking_window(hike)
    key = (
        hike.id,
        route.revision,
        start,
        end,
        sync.started_at if sync else None,
        sync.succeeded_at if sync else None,
        _local_midnight(now, time_zone) if time_zone else None,
        live_only,
        now if replaying else None,
    )
    snapshot = _live_snapshot
    if sync and snapshot and snapshot[0] == key:
        progress = snapshot[1]
    else:
        fixes = (
            [_fix(row) for row in db.scalars(live_map_points(hike, sync, now))]
            if live_only
            else inreach_fixes(db, hike, until=now)
        )
        progress = _progress(route, fixes, now, time_zone=time_zone)
        if sync:
            _live_snapshot = (key, progress)

    status = progress.status
    if (sync and (sync.succeeded_at is None or sync.attempted_at > sync.succeeded_at)) or (
        sync is None and progress.latest_recorded_at is None
    ):
        status = "unavailable"
    elif (
        status == "active"
        and progress.latest_recorded_at
        and now - progress.latest_recorded_at >= FRESH_FIX_WINDOW
    ):
        status = "awaiting"
    return progress.model_copy(
        update={
            "status": status,
            "current_walking_metres_per_hour": progress.current_walking_metres_per_hour
            if tracking_interval_minutes is not None
            else None,
            "tracking_interval_minutes": tracking_interval_minutes
            if progress.status in ("active", "awaiting")
            else None,
        }
    )


def _map_playback(db: DatabaseSession, hike_id: UUID) -> ReplayState | None:
    if settings.deployment_environment != "local":
        return None
    session = db.get(HikeReplay, hike_id)
    if session is None:
        return None
    return replay_state(session)


@router.get(
    "/{hike_id:uuid}/tracking-progress",
    response_model=Progress,
    responses={404: {"description": "Live tracking or the planned route is unavailable"}},
)
def get_tracking_progress(
    hike_id: UUID,
    db: DatabaseSession,
    response: Response,
    admin: AdminViewer,
    locale: str = "en",
) -> Progress:
    response.headers["Cache-Control"] = "no-store"
    requested = require_visible_hike(db, hike_id, locale, admin)
    if requested.status not in (HikeStatus.PLANNED, HikeStatus.ONGOING):
        raise HTTPException(404, "Live tracking unavailable")
    playback = _map_playback(db, hike_id) if requested.status == HikeStatus.ONGOING else None
    now = datetime.now(UTC)
    progress = read_tracking_progress(
        db,
        requested,
        playback.time if playback else now,
        replaying=playback is not None,
        include_stages=True,
        live_only=True,
    )
    progress.operational_replay = playback
    _, tracking_end = tracking_window(requested)
    if not playback and tracking_end is not None and tracking_end <= now:
        progress.status = "stopped"
        progress.tracking_interval_minutes = None
    return progress


def read_tracking_progress(
    db: DatabaseSession,
    requested: Hike,
    now: datetime,
    *,
    replaying: bool,
    include_stages: bool = False,
    live_only: bool = False,
) -> Progress:
    sync = db.get(GarminSync, requested.id)
    if not requested.track_collection_id:
        if requested.status != HikeStatus.ONGOING:
            return Progress(
                revision="",
                status="notStarted",
                completed=0,
                remaining=0,
                percentage=0,
                backtracked=0,
            )
        if live_only or inreach_source(db, requested) == "live":
            query = (
                live_map_points(requested, sync, now)
                if live_only
                else eligible_live_points(requested, until=now)
            ).order_by(None)
            # Keep the latest fix and the geometry revision's count in one database snapshot.
            snapshot = db.execute(
                query.add_columns(func.count().over(), func.min(GarminPoint.recorded_at).over())
                .order_by(GarminPoint.recorded_at.desc(), GarminPoint.source_id.desc())
                .limit(1)
            ).one_or_none()
            if snapshot:
                row, count, first = snapshot
                latest = _fix(row)
            else:
                if not live_only:
                    raise HTTPException(404, "Tracking geometry unavailable")
                return Progress(
                    revision="",
                    status="unavailable",
                    completed=None,
                    remaining=0,
                    percentage=0,
                    backtracked=0,
                )
        else:
            fixes = inreach_fixes(db, requested, until=now)
            if not fixes:
                raise HTTPException(404, "Tracking geometry unavailable")
            latest, count, first = fixes[-1], len(fixes), fixes[0].recorded_at
        config = db.get(GarminSettings, 1)
        status: TrackStatus = "notStarted"
        active = (
            replaying
            or live_only
            or bool(config and config.password_ciphertext and settings.garmin_feed_url)
        )
        if active:
            status = "awaiting" if now - utc(latest.recorded_at) >= FRESH_FIX_WINDOW else "active"
        else:
            status = "stopped"
        metres = float(requested.distance_km or 0) * 1000
        return Progress(
            revision=_geometry_revision(count, latest),
            status=status,
            position=Position(
                coordinates=latest.data["coordinates"],
                line=0,
                edge=max(0, count - 2),
                distance=metres,
                offset=0,
                recorded_at=latest.recorded_at,
            ),
            completed=metres if requested.distance_km is not None else None,
            remaining=0,
            percentage=0,
            backtracked=0,
            first_recorded_at=first,
            latest_recorded_at=latest.recorded_at,
            latest_retrieved_at=latest.retrieved_at,
            tracking_interval_minutes=(
                config.tracking_interval_minutes if config else DEFAULT_TRACKING_INTERVAL_MINUTES
            )
            if active
            else None,
        )
    route = _route(db, requested)
    blank = Progress(
        revision=route.revision,
        remaining=route.index.total,
        status="notStarted",
        completed=0,
        percentage=0,
        backtracked=0,
        stage_statuses=_stage_statuses(read_stages(db, requested, route)) if include_stages else {},
    )
    if requested.status != HikeStatus.ONGOING:
        return blank
    hikes = ongoing_hikes(db)
    if len(hikes) != 1:
        return blank.model_copy(update={"status": "conflict"})
    config = db.get(GarminSettings, 1)
    if sync is None and not live_only:
        return blank.model_copy(update={"status": "unavailable"})
    active = (
        replaying
        or live_only
        or bool(settings.garmin_feed_url and config and config.password_ciphertext)
    )
    interval = config.tracking_interval_minutes if config else DEFAULT_TRACKING_INTERVAL_MINUTES
    progress = _live_progress(
        db,
        requested,
        sync,
        route,
        now,
        interval if active else None,
        hike_zone(requested),
        live_only=live_only,
        replaying=replaying,
    )
    return progress.model_copy(
        update={
            "status": progress.status if active else "stopped",
            "stage_statuses": blank.stage_statuses,
        }
    )


@router.get(
    "/{hike_id:uuid}/tracking-replay",
    response_model=Replay,
    dependencies=[Depends(require_admin_auth)],
    openapi_extra={"x-admin-only": True},
)
def get_tracking_replay(
    hike_id: UUID,
    db: DatabaseSession,
    response: Response,
    admin: AdminViewer,
    at: AwareDatetime | None = None,
    locale: str = "en",
) -> Replay:
    response.headers["Cache-Control"] = "no-store"
    if settings.deployment_environment != "local" or db.get(HikeReplay, hike_id) is not None:
        raise HTTPException(404, "Historical replay is unavailable")
    hike = require_visible_hike(db, hike_id, locale, admin)
    recording = load_recording(settings.replay_root, hike_id)
    fixes = list(recording.fixes)
    route = _route(db, hike)
    start, end = recording.start, recording.end
    config = db.get(GarminSettings, 1)
    interval = config.tracking_interval_minutes if config else DEFAULT_TRACKING_INTERVAL_MINUTES
    now = min(at or start, end)
    stages = read_stages(
        db,
        hike,
        route,
        replay_crossings=project_crossings(route, [fix for fix in fixes if fix.recorded_at <= now]),
    )
    zone = hike_zone(hike)
    stays = group(candidates(fixes, now, zone, live=now < end)) if zone else []
    clock = datetime.now(UTC)
    mapped_stays = []
    for stay in stays:
        point = stay.coordinates
        status = check_location(point[1], point[0], clock)
        if status == "water":
            land = project_toward_route(point, clock, route.index)
            if land is not None:
                point, status = land, "land"
        if status != "land":
            continue
        match = resolve_accommodation(point[1], point[0], int(clock.timestamp() // 60))
        if stay.provisional and match is None:
            continue
        kind, name = match or DEFAULT
        mapped_stays.append(
            OvernightStayRead(
                id=None,
                longitude=point[0],
                latitude=point[1],
                location_status=status,
                accommodation_type=kind,
                name=name,
                arrival_at=stay.arrival,
                departure_at=stay.departure,
                overnight_dates=stay.dates,
                night_count=len(stay.dates),
                provisional_date=stay.provisional.day if stay.provisional else None,
                stationary_since=stay.provisional.arrival if stay.provisional else None,
            )
        )
    return Replay(
        route=_planned(hike, route, read_stages(db, hike, route)) if at is None else None,
        start=start,
        end=end,
        progress=_progress(
            route,
            fixes,
            at or start,
            replay=True,
            tracking_interval_minutes=interval,
            time_zone=zone,
        ).model_copy(update={"stage_statuses": _stage_statuses(stages)}),
        overnight_stays=mapped_stays,
    )
