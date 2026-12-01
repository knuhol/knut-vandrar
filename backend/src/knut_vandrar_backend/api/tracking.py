"""Public route and progress reads, plus authenticated, read-only historical replay."""

import logging
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from pathlib import Path
from statistics import median
from typing import Any, Literal
from uuid import UUID
from xml.etree.ElementTree import Element, ParseError, SubElement, tostring
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import AwareDatetime, BaseModel, Field, model_validator
from sqlalchemy import Select, func, select
from sqlalchemy.dialects.postgresql import insert

from knut_vandrar_backend.api.auth import require_admin_auth
from knut_vandrar_backend.api.editing import FieldProblem, SectionPatch, require_draft_owner
from knut_vandrar_backend.api.hikes import DatabaseSession
from knut_vandrar_backend.api.schemas.overnight import OvernightStayRead
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tracking import (
    DEFAULT_TRACKING_INTERVAL_MINUTES,
    GarminPoint,
    GarminSettings,
    GarminSync,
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
    project_crossings,
    read_stages,
    set_override,
)
from knut_vandrar_backend.tracking.garmin import Fix, read_kml, utc
from knut_vandrar_backend.tracking.match import Projection, match
from knut_vandrar_backend.tracking.routes import (
    CompiledRoute,
    compiled_route,
    finish_offset,
    presentation,
)
from knut_vandrar_backend.tracking.store import tracked_fixes
from knut_vandrar_backend.tracking.worker import ongoing_hikes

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

    return PlannedMap(
        connections=visual_connections(route.lines)
        if (hike.import_sources or {}).get("optimised_recording")
        else [],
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
        stages=list(stages),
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


def _inreach_fixes(db: DatabaseSession, hike: Hike) -> list[Fix]:
    query = _inreach_points(hike)
    rows = db.scalars(query.order_by(GarminPoint.recorded_at, GarminPoint.source_id))
    fixes = [
        Fix(row.source_id, utc(row.recorded_at), utc(row.retrieved_at), row.data) for row in rows
    ]
    if not fixes:
        raise HTTPException(404, "Tracking geometry unavailable")
    return fixes


def _inreach_points(hike: Hike) -> Select[GarminPoint]:
    query = select(GarminPoint).where(
        GarminPoint.data["valid"].as_boolean().is_(True),
        GarminPoint.hike_id == hike.id,
        ~GarminPoint.source_id.startswith("recorded:"),
    )
    cutoff = (hike.import_sources or {}).get("completion_cutoff")
    boundary = datetime.fromisoformat(cutoff) if cutoff else hike.actual_end_at
    if boundary:
        query = query.where(GarminPoint.recorded_at <= boundary)
    return query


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


def _local_midnight(now: datetime) -> datetime:
    local = now.astimezone(TRACKING_TIME_ZONE)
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
    cutoff = _local_midnight(now)
    if first and cutoff - first.recorded_at >= MINIMUM_ESTIMATE_AGE:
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


def _stage_statuses(stages: list[AdminStageRead]) -> dict[str, StageStatus]:
    return {
        str(stage.track_id): StageStatus(
            status=stage.status,
            completion_date=stage.completion_date,
            completion_at=stage.completion_at,
        )
        for stage in stages
    }


@router.get(
    "/{hike_id:uuid}/planned-map",
    response_model=PlannedMap,
    responses={404: {"description": "The planned route is unavailable"}},
)
def get_planned_map(hike_id: UUID, db: DatabaseSession) -> PlannedMap:
    hike = _hike(db, hike_id)
    if not hike.track_collection_id:
        fixes = _inreach_fixes(db, hike)
        points = [fix.data["coordinates"] for fix in fixes]
        xs, ys = zip(*points, strict=True)
        config, style, tokens = presentation()
        return PlannedMap(
            tracking_only=True,
            revision=f"{len(fixes)}:{fixes[-1].source_id}",
            hike_status=hike.status,
            lines=[points] if len(points) > 1 else [[points[0], points[0]]],
            bounds=[[min(xs), min(ys)], [max(xs), max(ys)]],
            start=points[0],
            finish=points[-1],
            labels={"start": hike.start_point, "finish": hike.end_point},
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
    hike = _hike(db, hike_id, for_update=True)
    require_draft_owner(db, draft_owner, hike_id)
    stage = next(
        (stage for stage in read_stages(db, hike, _route(db, hike)) if stage.track_id == track_id),
        None,
    )
    if stage is None:
        raise HTTPException(404, "Stage unavailable")
    payload = patch.validate_values(
        StageOverride, patch.apply(stage.override.model_dump(mode="json"))
    )
    return put_stage_override(hike_id, track_id, payload, db)


@router.put(
    "/{hike_id:uuid}/stages/{track_id:uuid}",
    response_model=AdminStageRead,
    dependencies=[Depends(require_admin_auth)],
)
def put_stage_override(
    hike_id: UUID, track_id: UUID, body: StageOverride, db: DatabaseSession
) -> AdminStageRead:
    hike = _hike(db, hike_id, for_update=True)
    route = _route(db, hike)
    if not any(stage.track_id == track_id for stage in route.stages):
        raise HTTPException(404, "Stage unavailable")
    if body.completion_at is not None:
        try:
            body.completion_at.astimezone(ZoneInfo(hike.time_zone))
        except OverflowError as exc:
            raise HTTPException(
                422, "Completion timestamp is out of range in the hike time zone"
            ) from exc
    set_override(db, hike_id, track_id, body)
    result = next(stage for stage in read_stages(db, hike, route) if stage.track_id == track_id)
    db.commit()
    return result


@router.get(
    "/{hike_id:uuid}/route.gpx",
    response_class=Response,
    responses={200: {"content": {"application/gpx+xml": {}}}},
)
def download_route(hike_id: UUID, db: DatabaseSession) -> Response:
    route = _route(db, _hike(db, hike_id))
    gpx = Element(
        "gpx", version="1.1", creator="Knut vandrar", xmlns="http://www.topografix.com/GPX/1/1"
    )
    track = SubElement(gpx, "trk")
    for line in route.lines:
        segment = SubElement(track, "trkseg")
        for lon, lat, *elevation in line:
            point = SubElement(segment, "trkpt", lat=str(lat), lon=str(lon))
            if elevation:
                SubElement(point, "ele").text = str(elevation[0])
    return Response(
        tostring(gpx, encoding="utf-8", xml_declaration=True),
        media_type="application/gpx+xml",
        headers={"Content-Disposition": 'attachment; filename="hike-route.gpx"'},
    )


# The public surface has at most one live hike. Share its latest projection across
# visitors while recomputing staleness against the current time on every request.
_live_snapshot: tuple[tuple[object, ...], Progress] | None = None


def _live_progress(
    db: DatabaseSession,
    hike: Hike,
    sync: GarminSync,
    route: CompiledRoute,
    now: datetime,
    tracking_interval_minutes: int | None = None,
) -> Progress:
    global _live_snapshot
    start = hike.actual_start_at or hike.planned_start_at or sync.started_at
    key = (
        hike.id,
        route.revision,
        start,
        hike.actual_end_at,
        sync.succeeded_at,
        _local_midnight(now),
    )
    snapshot = _live_snapshot
    if snapshot and snapshot[0] == key:
        progress = snapshot[1]
    else:
        fixes = tracked_fixes(db, hike, start, min(now, utc(hike.actual_end_at or now)))
        progress = _progress(route, fixes, now)
        _live_snapshot = (key, progress)

    status = progress.status
    if sync.succeeded_at is None or sync.attempted_at > sync.succeeded_at:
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


@router.get(
    "/{hike_id:uuid}/tracking-progress",
    response_model=Progress,
    responses={404: {"description": "Live tracking or the planned route is unavailable"}},
)
def get_tracking_progress(
    hike_id: UUID,
    db: DatabaseSession,
    response: Response,
) -> Progress:
    response.headers["Cache-Control"] = "no-store"
    requested = db.get(Hike, hike_id)
    if requested is None or requested.status not in (HikeStatus.PLANNED, HikeStatus.ONGOING):
        raise HTTPException(404, "Live tracking unavailable")
    if not requested.track_collection_id:
        query = _inreach_points(requested)
        latest = db.scalar(
            query.order_by(GarminPoint.recorded_at.desc(), GarminPoint.source_id.desc()).limit(1)
        )
        if not latest:
            raise HTTPException(404, "Tracking geometry unavailable")
        count, first = db.execute(
            query.with_only_columns(
                func.count(GarminPoint.source_id), func.min(GarminPoint.recorded_at)
            )
        ).one()
        config = db.get(GarminSettings, 1)
        active = config and config.active and config.password and settings.garmin_feed_url
        metres = float(requested.distance_km or 0) * 1000
        return Progress(
            revision=f"{count}:{latest.source_id}",
            status=(
                "awaiting"
                if datetime.now(UTC) - utc(latest.recorded_at) >= FRESH_FIX_WINDOW
                else "active"
            )
            if active
            else "stopped",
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
            tracking_interval_minutes=config.tracking_interval_minutes
            if active and config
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
        stage_statuses=_stage_statuses(read_stages(db, requested, route)),
    )
    if requested.status != HikeStatus.ONGOING:
        return blank
    hikes = ongoing_hikes(db)
    if len(hikes) != 1:
        return blank.model_copy(update={"status": "conflict"})
    hike = hikes[0]
    sync = db.get(GarminSync, hike_id)
    now = datetime.now(UTC)
    if sync is None:
        return blank.model_copy(update={"status": "unavailable"})
    config = db.get(GarminSettings, 1)
    if settings.garmin_feed_url and config and config.active and config.password:
        progress = _live_progress(db, hike, sync, route, now, config.tracking_interval_minutes)
        return progress.model_copy(update={"stage_statuses": blank.stage_statuses})
    progress = _live_progress(db, hike, sync, route, now)
    return progress.model_copy(update={"status": "stopped", "stage_statuses": blank.stage_statuses})


@lru_cache(maxsize=2)
def _replay_fixes(path: Path, modified: int) -> list[Fix]:
    return read_kml(path)


@router.get(
    "/{hike_id:uuid}/tracking-replay",
    response_model=Replay,
)
def get_tracking_replay(
    hike_id: UUID,
    db: DatabaseSession,
    response: Response,
    at: AwareDatetime | None = None,
) -> Replay:
    response.headers["Cache-Control"] = "no-store"
    paths = (
        sorted((settings.replay_root / str(hike_id)).glob("*.kml"))
        if settings.deployment_environment == "local"
        else []
    )
    if not paths:
        raise HTTPException(404, "Historical replay is unavailable")
    try:
        by_id = {
            fix.source_id: fix
            for path in paths
            for fix in _replay_fixes(path, path.stat().st_mtime_ns)
        }
        fixes = sorted(by_id.values(), key=lambda fix: (fix.recorded_at, fix.source_id))
    except (OSError, ValueError, ParseError) as exc:
        logger.warning("Garmin replay fixture could not be loaded (%s)", type(exc).__name__)
        raise HTTPException(503, "Historical replay data could not be loaded") from exc
    if not fixes:
        raise HTTPException(503, "Historical replay contains no tracking data")
    hike = _hike(db, hike_id)
    route = _route(db, hike)
    start = fixes[0].recorded_at - timedelta(minutes=1)
    end = fixes[-1].recorded_at
    config = db.get(GarminSettings, 1)
    interval = config.tracking_interval_minutes if config else DEFAULT_TRACKING_INTERVAL_MINUTES
    now = min(at or start, end)
    stages = read_stages(
        db,
        hike,
        route,
        replay_crossings=project_crossings(route, [fix for fix in fixes if fix.recorded_at <= now]),
    )
    stays = group(candidates(fixes, now, ZoneInfo(hike.time_zone), live=now < end))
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
            route, fixes, at or start, replay=True, tracking_interval_minutes=interval
        ).model_copy(update={"stage_statuses": _stage_statuses(stages)}),
        overnight_stays=mapped_stays,
    )


class MapShareSettings(BaseModel):
    password: str = Field(max_length=256)
    active: bool
    tracking_interval_minutes: int = Field(
        default=DEFAULT_TRACKING_INTERVAL_MINUTES, strict=True, gt=0, le=2_147_483_647
    )

    @model_validator(mode="after")
    def require_active_password(self) -> "MapShareSettings":
        if self.active and not self.password.strip():
            raise FieldProblem("password", "Enter a password to activate MapShare.")
        return self


settings_router = APIRouter(
    prefix="/api/settings/mapshare",
    tags=["tracking"],
    dependencies=[Depends(require_admin_auth)],
)


@settings_router.get("", response_model=MapShareSettings, openapi_extra={"x-admin-only": True})
def get_mapshare_settings(db: DatabaseSession) -> MapShareSettings:
    config = db.get(GarminSettings, 1)
    return (
        MapShareSettings(
            password=config.password,
            active=config.active,
            tracking_interval_minutes=config.tracking_interval_minutes,
        )
        if config
        else MapShareSettings(password="", active=False)
    )


@settings_router.patch("", response_model=MapShareSettings)
def patch_mapshare_settings(patch: SectionPatch, db: DatabaseSession) -> MapShareSettings:
    db.execute(insert(GarminSettings).values(id=1, password="").on_conflict_do_nothing())
    db.get(GarminSettings, 1, with_for_update=True)
    current = get_mapshare_settings(db).model_dump()
    return put_mapshare_settings(patch.validate_values(MapShareSettings, patch.apply(current)), db)


@settings_router.put("", response_model=MapShareSettings)
def put_mapshare_settings(body: MapShareSettings, db: DatabaseSession) -> MapShareSettings:
    values = body.model_dump(exclude_unset=True)
    saved = db.execute(
        insert(GarminSettings)
        .values(id=1, **values)
        .on_conflict_do_update(
            index_elements=[GarminSettings.id],
            set_=values,
        )
        .returning(GarminSettings.tracking_interval_minutes)
    ).scalar_one()
    db.commit()
    return body.model_copy(update={"tracking_interval_minutes": saved})


class DiscoveryState(BaseModel):
    ongoing: bool
    armed_at: datetime | None
    can_arm: bool


class DiscoverySetting(BaseModel):
    armed: bool


@settings_router.get("/discovery", openapi_extra={"x-admin-only": True})
def get_discovery(db: DatabaseSession) -> DiscoveryState:
    config = db.get(GarminSettings, 1)
    ongoing = bool(ongoing_hikes(db))
    return DiscoveryState(
        ongoing=ongoing,
        armed_at=config.armed_at if config else None,
        can_arm=bool(
            config
            and config.active
            and config.password
            and settings.garmin_feed_url
            and not ongoing
        ),
    )


@settings_router.put("/discovery")
def set_discovery(body: DiscoverySetting, db: DatabaseSession) -> DiscoveryState:
    config = db.get(GarminSettings, 1, with_for_update=True)
    state = get_discovery(db)
    if body.armed and not state.can_arm:
        raise HTTPException(409, "Discovery requires active tracking and no ongoing hike")
    if config:
        if not config.armed_at or not body.armed:
            config.discovery_next_poll = None
            config.discovery_cursor = None
        config.armed_at = (config.armed_at or datetime.now(UTC)) if body.armed else None
    db.commit()
    return get_discovery(db)
