"""Private mobile workspace for starting and managing the ongoing hike."""

from datetime import UTC, datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from knut_vandrar_backend.api.auth import require_admin_auth
from knut_vandrar_backend.api.field_overnights import (
    FieldNight,
    FieldNightReview,
    FieldPoi,
    field_nights,
    nearby_accommodation,
    reject_night,
    review_night,
)
from knut_vandrar_backend.api.hikes import DatabaseSession
from knut_vandrar_backend.api.mapshare import (
    DiscoverySetting,
    DiscoveryState,
    change_discovery,
    read_operations,
)
from knut_vandrar_backend.api.tracking import read_tracking_progress
from knut_vandrar_backend.hikes.publication import PublicationError, validate_final_publication
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.tracking import GarminSettings, HikeReplay
from knut_vandrar_backend.overnights.worker import advance_hike
from knut_vandrar_backend.settings import DEFAULT_HIKE_TIME_ZONE, settings
from knut_vandrar_backend.stages.service import read_stages
from knut_vandrar_backend.tracking import replay
from knut_vandrar_backend.tracking.completion import transition_hike
from knut_vandrar_backend.tracking.connection import (
    FieldTest,
    field_test_revision,
    saved_field_test,
)
from knut_vandrar_backend.tracking.diagnostics import PollDiagnostics, PollingHealth
from knut_vandrar_backend.tracking.discovery import lock_tracking, prepare_start, reset_discovery
from knut_vandrar_backend.tracking.fixtures import ReplaySourceError
from knut_vandrar_backend.tracking.garmin import utc
from knut_vandrar_backend.tracking.replay import ReplayState
from knut_vandrar_backend.tracking.routes import compiled_route
from knut_vandrar_backend.tracking.statistics import tracking_totals
from knut_vandrar_backend.tracking.store import inreach_fixes
from knut_vandrar_backend.translations.core import SOURCE_LOCALE

router = APIRouter(
    prefix="/api/admin/field", tags=["field"], dependencies=[Depends(require_admin_auth)]
)


class FieldHike(BaseModel):
    id: UUID
    name: str | None
    time_zone: str


class PlannedFieldHike(FieldHike):
    planned_start_at: datetime | None
    replay_test: FieldTest | None = None


class FieldStage(BaseModel):
    ordinal: int
    number: str
    label: str | None
    start: str | None
    end: str | None


class FieldStageSummary(BaseModel):
    completed: int
    total: int
    current: FieldStage | None
    recorded_km: float | None
    planned_km: float


class FieldTracking(BaseModel):
    polling_health: PollingHealth | None
    poll_error: str | None
    last_point: datetime | None
    interval_minutes: int


class FieldHikingProgress(BaseModel):
    first_recorded_at: datetime | None
    latest_recorded_at: datetime | None
    average_metres_per_day: float | None
    walking_metres_per_hour: float | None
    current_walking_metres_per_hour: float | None
    tracking_interval_minutes: int | None
    completed: float | None
    remaining: float


class OngoingFieldHike(FieldHike):
    attention: list[FieldNight]
    recorded_nights: int
    last_night: FieldNight | None
    has_active_night: bool
    last_departure_at: datetime | None
    tracking: FieldTracking
    stages: FieldStageSummary | None
    hiking_progress: FieldHikingProgress | None = None
    replay: ReplayState | None = None


class FieldWorkspace(BaseModel):
    polling: PollDiagnostics | None
    ongoing: OngoingFieldHike | None = None
    planned: list[PlannedFieldHike] = []
    discovery: DiscoveryState
    test: FieldTest
    configuration_revision: str
    connection_revision: str
    can_start_live: bool = False


class FinishFieldHike(BaseModel):
    status: Literal[HikeStatus.COMPLETED, HikeStatus.ABORTED]


class FinishedFieldHike(BaseModel):
    final_mapshare_error: str | None


def stage_summary(
    db: DatabaseSession, hike: Hike, at: datetime | None = None
) -> FieldStageSummary | None:
    if hike.track_collection_id is None:
        return None

    try:
        route = compiled_route(db, hike)
    except (OSError, ValueError):
        return None

    stages = read_stages(db, hike, route)
    current = next(
        (
            FieldStage(
                ordinal=ordinal,
                number=stage.number,
                label=stage.label,
                start=stage.start,
                end=stage.end,
            )
            for ordinal, stage in enumerate(stages, start=1)
            if stage.status == "pending"
        ),
        None,
    )
    recorded, _ = tracking_totals(inreach_fixes(db, hike, until=at or datetime.now(UTC)))

    return FieldStageSummary(
        completed=sum(stage.status == "completed" for stage in stages),
        total=len(stages),
        current=current,
        recorded_km=recorded,
        planned_km=route.index.total / 1000,
    )


@router.get("", openapi_extra={"x-admin-only": True})
def get_field_workspace(db: DatabaseSession) -> FieldWorkspace:
    operations, config = read_operations(db)
    result = FieldWorkspace(
        polling=operations.polling,
        discovery=operations.discovery,
        test=saved_field_test(config),
        configuration_revision=field_test_revision(config),
        connection_revision=operations.configuration_revision,
        can_start_live=bool(settings.garmin_feed_url and config and config.password.strip()),
    )
    if operations.ongoing_hike:
        selected = operations.ongoing_hike
        hike = db.get(Hike, selected.id)
        if hike is None or hike.status != HikeStatus.ONGOING:
            raise HTTPException(409, "The ongoing hike changed. Refresh the workspace.")

        session = db.get(HikeReplay, hike.id)

        playback = None
        if session and replay.local_replay_available():
            playback = replay.replay_state(session)
        if session:
            result.polling = None

        if playback:
            at = playback.time
        else:
            at = datetime.now(UTC)

        hiking_progress = None
        try:
            progress = read_tracking_progress(db, hike, at, replaying=playback is not None)
            if progress.status != "conflict":
                hiking_progress = FieldHikingProgress.model_validate(progress, from_attributes=True)
        except HTTPException as error:
            if error.status_code != 404:
                raise

        nights = field_nights(db, hike)
        last_night = None
        if nights:
            last_night, _, _ = nights[-1]

        health = None
        poll_error = None
        if not playback:
            health = operations.polling_health
            poll_error = operations.poll_error

        result.ongoing = OngoingFieldHike(
            id=hike.id,
            name=selected.name,
            time_zone=hike.time_zone or DEFAULT_HIKE_TIME_ZONE,
            attention=sorted(
                (night for night, _, _ in reversed(nights) if night.attention),
                key=lambda night: night.confirmed,
            ),
            recorded_nights=len({night.date for night, _, _ in nights if night.confirmed}),
            last_night=last_night,
            has_active_night=any(night.ongoing for night, _, _ in nights),
            last_departure_at=max(
                (night.departure_at for night, _, _ in nights if night.departure_at is not None),
                default=None,
            ),
            tracking=FieldTracking(
                polling_health=health,
                poll_error=poll_error,
                last_point=operations.last_tracking_point,
                interval_minutes=operations.tracking_interval_minutes,
            ),
            stages=stage_summary(db, hike, at),
            hiking_progress=hiking_progress,
            replay=playback,
        )
    else:
        result.planned = _planned_hikes(db)

    return result


def _planned_hikes(db: DatabaseSession) -> list[PlannedFieldHike]:
    query = (
        select(Hike, HikeTranslation.title, HikeReplay)
        .outerjoin(HikeReplay)
        .outerjoin(
            HikeTranslation,
            (HikeTranslation.hike_id == Hike.id) & (HikeTranslation.locale_code == SOURCE_LOCALE),
        )
        .where(Hike.published.is_(True), Hike.status == HikeStatus.PLANNED)
        .order_by(Hike.planned_start_at.asc().nulls_last(), Hike.id)
    )
    planned = []
    for hike, title, session in db.execute(query):
        if session is not None and not replay.local_replay_available():
            continue

        start = None
        if hike.planned_start_at:
            start = utc(hike.planned_start_at)

        test = None
        if session:
            test = replay.replay_test(session)

        planned.append(
            PlannedFieldHike(
                id=hike.id,
                name=title,
                time_zone=hike.time_zone or DEFAULT_HIKE_TIME_ZONE,
                planned_start_at=start,
                replay_test=test,
            )
        )

    return planned


@router.put("/discovery")
def set_field_discovery(body: DiscoverySetting, db: DatabaseSession) -> DiscoveryState:
    return change_discovery(body, db, field=True)


def locked_hike(db: DatabaseSession, hike_id: UUID) -> Hike:
    hike = db.get(Hike, hike_id, with_for_update=True)
    if hike is None:
        raise HTTPException(404, "Hike not found")

    return hike


@router.post("/{hike_id}/replay-test")
def test_replay_hike(hike_id: UUID, db: DatabaseSession) -> FieldTest:
    replay.require_local()
    lock_tracking(db)
    hike = locked_hike(db, hike_id)
    session = db.get(HikeReplay, hike_id)
    if not session or not hike.published or hike.status != HikeStatus.PLANNED:
        raise HTTPException(404, "Planned replay hike not found")

    try:
        recording = replay.fixture(session)
    except ReplaySourceError:
        session.verified_at = None
        session.fixture_revision = None
        db.commit()
        raise

    session.verified_at = datetime.now(UTC)
    session.fixture_revision = recording.revision
    result = replay.replay_test(session)
    db.commit()

    return result


@router.post("/{hike_id}/start", status_code=204)
def start_field_hike(hike_id: UUID, db: DatabaseSession) -> Response:
    lock_tracking(db)
    hike = locked_hike(db, hike_id)
    if hike.status != HikeStatus.PLANNED or not hike.published:
        raise HTTPException(409, "Only a published planned hike can start here.")

    session = db.get(HikeReplay, hike_id)
    prepare_start(db, simulated=session is not None)
    now = datetime.now(UTC)

    if session:
        started = replay.activate(session, now)
    else:
        started = now
    if session:
        hike.tracking_start_at = started

    try:
        transition_hike(db, hike, HikeStatus.ONGOING, started, replay=session is not None)
        validate_final_publication(db, hike)
    except PublicationError as exc:
        raise HTTPException(422, exc.issues) from exc

    try:
        db.commit()
    except IntegrityError as exc:
        constraint = getattr(getattr(exc.orig, "diag", None), "constraint_name", None)
        if constraint != "uq_hikes_one_ongoing":
            raise

        raise HTTPException(409, "Another hike is ongoing") from exc

    return Response(status_code=204)


@router.post("/{hike_id}/finish")
def finish_field_hike(
    hike_id: UUID, body: FinishFieldHike, db: DatabaseSession
) -> FinishedFieldHike:
    lock_tracking(db)
    config = db.get(GarminSettings, 1, with_for_update=True)
    hike = locked_hike(db, hike_id)
    if hike.status != HikeStatus.ONGOING:
        raise HTTPException(409, "The hike is no longer ongoing.")

    session = db.get(HikeReplay, hike.id)
    now = datetime.now(UTC)

    if session:
        ended_at = replay.finish_replay(db, hike, session, now)
    else:
        ended_at = now

    try:
        final_error = transition_hike(
            db, hike, HikeStatus(body.status), ended_at, config=config, replay=session is not None
        )
        validate_final_publication(db, hike)
    except PublicationError as error:
        raise HTTPException(
            422, "Finish this hike from the full hike editor to resolve the required fields."
        ) from error
    if config and not session:
        reset_discovery(config)

    db.commit()

    return FinishedFieldHike(final_mapshare_error=final_error)


@router.post("/{hike_id}/nights/detect", status_code=204)
def detect_field_night(hike_id: UUID, db: DatabaseSession) -> Response:
    hike = locked_hike(db, hike_id)
    if hike.status != HikeStatus.ONGOING:
        raise HTTPException(409, "The hike is no longer ongoing.")

    nights = field_nights(db, hike)
    if any(night.ongoing for night, _, _ in nights):
        raise HTTPException(409, "An overnight stay is already active.")
    if any(night.attention for night, _, _ in nights):
        raise HTTPException(409, "Review the pending overnight stays before reporting another one.")

    session = db.get(HikeReplay, hike_id)

    playback = None
    if session and replay.local_replay_available():
        playback = replay.replay_state(session)

    if playback:
        now = playback.time
    else:
        now = datetime.now(UTC)

    advance_hike(db, hike, now, detect_now=True)
    if not any(night.ongoing and night.attention for night, _, _ in field_nights(db, hike)):
        raise HTTPException(
            409, "No current overnight stay could be detected from the tracking points."
        )

    db.commit()

    return Response(status_code=204)


@router.get("/{hike_id}/nights/{night_id}/pois", openapi_extra={"x-admin-only": True})
def get_field_pois(hike_id: UUID, night_id: UUID, db: DatabaseSession) -> list[FieldPoi]:
    hike = db.get(Hike, hike_id)
    if hike is None or hike.status != HikeStatus.ONGOING:
        raise HTTPException(409, "The hike is no longer ongoing.")

    return nearby_accommodation(db, hike, night_id)


@router.put("/{hike_id}/nights/{night_id}", status_code=204)
def save_field_night(
    hike_id: UUID, night_id: UUID, body: FieldNightReview, db: DatabaseSession
) -> Response:
    hike = locked_hike(db, hike_id)
    if hike.status != HikeStatus.ONGOING:
        raise HTTPException(409, "The hike is no longer ongoing.")

    review_night(db, hike, night_id, body)
    db.commit()

    return Response(status_code=204)


@router.delete("/{hike_id}/nights/{night_id}", status_code=204)
def reject_field_night(
    hike_id: UUID, night_id: UUID, revision: str, db: DatabaseSession
) -> Response:
    hike = locked_hike(db, hike_id)
    if hike.status != HikeStatus.ONGOING:
        raise HTTPException(409, "The hike is no longer ongoing.")

    reject_night(db, hike, night_id, revision)
    db.commit()

    return Response(status_code=204)
