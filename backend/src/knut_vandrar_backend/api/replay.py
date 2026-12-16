"""LOCAL replay duplication and controls shared by Field and the hike map."""

from datetime import UTC, datetime, timedelta
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.auth import AdminViewer, require_admin_auth
from knut_vandrar_backend.api.hike_visibility import require_visible_hike
from knut_vandrar_backend.api.hikes import DatabaseSession
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.location import HikingLocation
from knut_vandrar_backend.models.track import TrackCollection, TrackRoute
from knut_vandrar_backend.models.tracking import HikeReplay
from knut_vandrar_backend.tags.service import assignments, write_assignments
from knut_vandrar_backend.tracking import replay
from knut_vandrar_backend.tracking.discovery import lock_tracking
from knut_vandrar_backend.tracking.fixtures import Recording, ReplaySourceError, load_recording
from knut_vandrar_backend.tracking.garmin import utc
from knut_vandrar_backend.tracks.selection import validate_selection
from knut_vandrar_backend.translations.core import SOURCE_LOCALE, unique_slug
from knut_vandrar_backend.translations.fields import FIELDS, TARGETS, present
from knut_vandrar_backend.translations.lifecycle import read_unit, write_target

router = APIRouter(dependencies=[Depends(replay.require_local)], tags=["replay"])
admin = [Depends(require_admin_auth)]


class ReplaySource(BaseModel):
    id: UUID
    title: str


class ReplayControl(BaseModel):
    action: Literal["pause", "resume", "slower", "faster"]


@router.get("/api/admin/replay/sources", dependencies=admin, openapi_extra={"x-admin-only": True})
def sources(db: DatabaseSession) -> list[ReplaySource]:
    fixture_ids = []
    for directory in replay.fixture_root().glob("*"):
        try:
            fixture_ids.append(UUID(directory.name))
        except ValueError:
            continue

    rows = db.execute(
        select(Hike.id, HikeTranslation.title)
        .join(HikeTranslation)
        .where(
            Hike.id.in_(fixture_ids),
            Hike.status == HikeStatus.COMPLETED,
            HikeTranslation.locale_code == SOURCE_LOCALE,
        )
        .order_by(HikeTranslation.title, Hike.id)
    )
    result = []
    for hike_id, title in rows:
        try:
            load_recording(replay.fixture_root(), hike_id, operational=True)
        except ReplaySourceError:
            continue

        result.append(ReplaySource(id=hike_id, title=title))

    return result


@router.post("/api/admin/replay/sources/{source_id}", dependencies=admin, status_code=201)
def duplicate(source_id: UUID, db: DatabaseSession) -> ReplaySource:
    lock_tracking(db)
    source = db.get(Hike, source_id, with_for_update={"read": True})
    if source is None or source.status != HikeStatus.COMPLETED:
        raise HTTPException(404, "Completed replay source not found")

    if source.location_id and not db.get_one(HikingLocation, source.location_id).published:
        raise HTTPException(409, "Publish the source location before creating a replay.")

    recording = load_recording(replay.fixture_root(), source_id, operational=True)
    clone = _planned_replay(source, recording)
    db.add(clone)
    db.flush()
    write_assignments(db, clone, assignments(db, source))
    _select_replay_route(db, source, clone)
    title = _copy_replay_translations(db, source, clone)

    result = ReplaySource(id=clone.id, title=title)
    db.add(HikeReplay(hike_id=clone.id, fixture_id=source_id))
    db.commit()

    return result


def _planned_replay(source: Hike, recording: Recording) -> Hike:
    clone = Hike(id=uuid4(), status=HikeStatus.PLANNED, published=True, private=True)
    for key in (
        "location_id",
        "time_zone",
        "named_route_name",
        "named_route_url",
        "start_point",
        "end_point",
        "start_latitude",
        "start_longitude",
        "end_latitude",
        "end_longitude",
    ):
        setattr(clone, key, getattr(source, key))

    if source.planned_start_at:
        clone.planned_start_at = utc(source.planned_start_at)
    else:
        clone.planned_start_at = recording.start

    if source.planned_end_at:
        clone.planned_end_at = utc(source.planned_end_at)
    else:
        clone.planned_end_at = recording.end

    if clone.planned_end_at <= clone.planned_start_at:
        clone.planned_end_at = clone.planned_start_at + max(
            timedelta(minutes=1), recording.end - recording.start
        )

    return clone


def _select_replay_route(db: Session, source: Hike, clone: Hike) -> None:
    if not source.track_collection_id:
        return

    collection = db.get(TrackCollection, source.track_collection_id, with_for_update={"read": True})
    if collection is None:
        raise HTTPException(409, "The source route template is unavailable")

    if collection.hike_id == source.id:
        collection = _copy_owned_route(db, collection, source, clone)
    else:
        clone.start_stage, clone.end_stage = source.start_stage, source.end_stage

    try:
        validate_selection(db, clone.id, clone.location_id, collection.id)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc

    clone.track_collection_id = collection.id
    clone.route_direction = source.route_direction


def _copy_owned_route(
    db: Session, collection: TrackCollection, source: Hike, clone: Hike
) -> TrackCollection:
    """A hike-owned route needs new track IDs, including the selected stage boundaries."""
    copied = TrackCollection(
        id=uuid4(),
        hike_id=clone.id,
        source_id=collection.source_id,
        name=f"Replay — {collection.name[:245]} · {clone.id}",
        details=collection.details,
        published=collection.published,
    )
    db.add(copied)
    db.flush()

    stage_ids = {}
    for route in db.scalars(select(TrackRoute).where(TrackRoute.collection_id == collection.id)):
        copied_id = uuid4()
        stage_ids[route.id] = copied_id
        db.add(
            TrackRoute(
                id=copied_id,
                collection_id=copied.id,
                source_id=route.source_id,
                digest=route.digest,
                details=route.details,
                overrides=route.overrides,
                position=route.position,
                reverse_geometry=route.reverse_geometry,
            )
        )

    # The hike's foreign keys require the copied stages to exist before we reference them.
    db.flush()
    if source.start_stage:
        clone.start_stage = stage_ids.get(source.start_stage)
    else:
        clone.start_stage = None

    if source.end_stage:
        clone.end_stage = stage_ids.get(source.end_stage)
    else:
        clone.end_stage = None

    return copied


def _copy_replay_translations(db: Session, source: Hike, clone: Hike) -> str:
    english = next((row for row in source.translations if row.locale_code == SOURCE_LOCALE), None)
    if english is None:
        raise HTTPException(409, "The source hike has no English record")

    title = f"Replay — {english.title}"[:240]
    clone.translations.append(
        HikeTranslation(
            locale_code=SOURCE_LOCALE,
            title=title,
            slug=unique_slug(db, SOURCE_LOCALE, title, clone.id),
            tagline=english.tagline,
            summary_markdown=english.summary_markdown,
        )
    )
    db.flush()

    for translation in source.translations:
        if translation.locale_code not in TARGETS:
            continue

        for key in ("title", "tagline", "summary_markdown"):
            field = FIELDS[f"hike.{key}"]
            value = getattr(translation, key)
            if not present(value) or not present(getattr(english, key)):
                continue

            if key == "title":
                value = f"Replay — {value}"[:240]

            write_target(
                db,
                read_unit(db, field, clone.id, translation.locale_code),
                value,
                action="replay",
            )

    return title


@router.get(
    "/api/hikes/{hike_id}/operational-replay",
    responses={404: {"description": "Operational replay is unavailable"}},
    dependencies=admin,
    openapi_extra={"x-admin-only": True},
)
def status(
    hike_id: UUID, db: DatabaseSession, response: Response, admin: AdminViewer, locale: str = "en"
) -> replay.ReplayState:
    response.headers["Cache-Control"] = "no-store"
    require_visible_hike(db, hike_id, locale, admin)
    hike, session = get_session(hike_id, db)
    state = replay.replay_state(session)
    if not hike.published or state is None:
        raise HTTPException(404, "Operational replay is unavailable")

    return state


def get_session(
    hike_id: UUID, db: DatabaseSession, *, write: bool = False
) -> tuple[Hike, HikeReplay]:
    hike = db.get(Hike, hike_id, with_for_update=write)
    session = db.get(HikeReplay, hike_id)
    if not hike or hike.status != HikeStatus.ONGOING or not session:
        raise HTTPException(404, "Operational replay is unavailable")

    return hike, session


@router.post("/api/admin/replay/{hike_id}/control", dependencies=admin)
def control(hike_id: UUID, body: ReplayControl, db: DatabaseSession) -> replay.ReplayState:
    lock_tracking(db)
    hike, session = get_session(hike_id, db, write=True)
    now = datetime.now(UTC)
    replay.advance_replay(db, hike, session, now)
    state = replay.replay_state(session)
    if state is None:
        raise HTTPException(409, "The replay has not started")
    if body.action == "pause":
        session.running_since = None
    elif body.action == "resume" and state.status == "paused":
        if replay.fixture(session).revision != session.fixture_revision:
            raise HTTPException(
                409, "The replay recording changed. Create a new duplicate to use it."
            )

        session.running_since = now
    elif body.action in {"slower", "faster"}:
        speeds = replay.SPEEDS
        index = speeds.index(session.speed)
        if body.action == "faster":
            index += 1
        else:
            index -= 1

        session.speed = speeds[min(len(speeds) - 1, max(0, index))]

    result = replay.replay_state(session)
    assert result is not None
    db.commit()

    return result
