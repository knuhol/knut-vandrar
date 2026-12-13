"""Advance the persisted LOCAL replay through operational tracking."""

from contextlib import suppress
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from pydantic import BaseModel
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from knut_vandrar_backend.database.session import SessionLocal
from knut_vandrar_backend.hikes.errors import HikeConflict
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tracking import GarminSync, HikeReplay
from knut_vandrar_backend.overnights.detect import detection_checkpoints
from knut_vandrar_backend.overnights.worker import advance_hike
from knut_vandrar_backend.settings import DEFAULT_HIKE_TIME_ZONE, settings
from knut_vandrar_backend.tracking.connection import (
    FIELD_TEST_VALIDITY,
    FieldTest,
    MapShareConnection,
)
from knut_vandrar_backend.tracking.discovery import lock_tracking
from knut_vandrar_backend.tracking.fixtures import (
    Recording,
    ReplaySourceError,
    ReplayUnavailable,
    load_recording,
)
from knut_vandrar_backend.tracking.garmin import utc
from knut_vandrar_backend.tracking.ingest import ingest_fixes

SPEEDS = (5, 15, 30, 60, 120, 360)
DEFAULT_SPEED = 60


class ReplayState(BaseModel):
    time: datetime
    speed: int
    status: Literal["running", "paused", "exhausted"]


def local_replay_available() -> bool:
    return settings.deployment_environment == "local"


def fixture_root() -> Path:
    return settings.replay_root


def require_local() -> None:
    if not local_replay_available():
        raise ReplayUnavailable("Developer tools are unavailable")


def fixture(replay: HikeReplay) -> Recording:
    require_local()

    return load_recording(settings.replay_root, replay.fixture_id, operational=True)


def replay_test(replay: HikeReplay) -> FieldTest:
    if replay.verified_at is None:
        return FieldTest()

    try:
        if fixture(replay).revision != replay.fixture_revision:
            return FieldTest()
    except ReplaySourceError:
        return FieldTest()

    tested = utc(replay.verified_at)

    return FieldTest(
        result=MapShareConnection(status="connected", tested_at=tested),
        valid_until=tested + FIELD_TEST_VALIDITY,
    )


def activate(replay: HikeReplay, now: datetime) -> datetime:
    recording = fixture(replay)
    evidence = replay_test(replay)
    if (
        evidence.valid_until is None
        or evidence.valid_until <= now
        or replay.fixture_revision != recording.revision
    ):
        raise HikeConflict("Run the simulated field test before starting this replay.")
    if replay.position is not None:
        raise HikeConflict("Create another duplicate to replay this hike again.")

    replay.position = recording.start
    replay.end_at = recording.end
    replay.running_since = now
    replay.speed = DEFAULT_SPEED

    return recording.start


def active_replay(db: Session) -> tuple[Hike, HikeReplay] | None:
    row = db.execute(
        select(Hike, HikeReplay).join(HikeReplay).where(Hike.status == HikeStatus.ONGOING)
    ).one_or_none()

    if row:
        return (row[0], row[1])

    return None


def replay_state(replay: HikeReplay) -> ReplayState | None:
    if replay.position is None or replay.end_at is None:
        return None

    status: Literal["running", "paused", "exhausted"] = "paused"
    if replay.running_since:
        status = "running"
    if utc(replay.position) >= utc(replay.end_at):
        status = "exhausted"

    return ReplayState(time=utc(replay.position), speed=replay.speed, status=status)


def advance_replay(db: Session, hike: Hike, replay: HikeReplay, now: datetime) -> None:
    if replay.running_since is None or replay.position is None or replay.end_at is None:
        return

    recording = fixture(replay)
    if recording.revision != replay.fixture_revision:
        raise HikeConflict("The replay recording changed. Create a new duplicate to use it.")

    position = utc(replay.position)
    end = utc(replay.end_at)
    target = min(
        end, position + max(timedelta(), now - utc(replay.running_since)) * (replay.speed * 60)
    )
    if target <= position:
        return

    start = recording.start
    sync = db.get(GarminSync, hike.id)
    if sync is None:
        sync = GarminSync(hike_id=hike.id, started_at=start, attempted_at=target)
        db.add(sync)

    sync.attempted_at = sync.succeeded_at = sync.covered_until = target
    db.flush()
    for checkpoint in detection_checkpoints(
        recording.fixes, position, target, ZoneInfo(hike.time_zone or DEFAULT_HIKE_TIME_ZONE)
    ):
        batch = recording.between(position, checkpoint)
        if batch:
            ingest_fixes(
                db,
                hike,
                (replace(fix, retrieved_at=fix.recorded_at) for fix in batch),
                start,
                checkpoint,
            )

        advance_hike(db, hike, checkpoint)
        position = checkpoint

    replay.position = target

    if target < end:
        replay.running_since = now
    else:
        replay.running_since = None


def tick_replay() -> None:
    with SessionLocal.begin() as db:
        lock_tracking(db)
        current = active_replay(db)
        if current:
            hike, replay = current
            if replay.running_since is not None:
                db.refresh(hike, with_for_update=True)
                try:
                    advance_replay(db, hike, replay, datetime.now(UTC))
                except (ReplaySourceError, HikeConflict):
                    replay.running_since = None


def recover_replay() -> None:
    with SessionLocal.begin() as db:
        lock_tracking(db)
        db.execute(
            update(HikeReplay)
            .where(HikeReplay.running_since.is_not(None))
            .values(running_since=None)
        )


def finish_replay(db: Session, hike: Hike, replay: HikeReplay, now: datetime) -> datetime:
    require_local()
    # A missing or replaced fixture must not prevent finalizing retained observations.
    with suppress(ReplaySourceError, HikeConflict):
        advance_replay(db, hike, replay, now)

    replay.running_since = None
    if replay.position is None:
        raise HikeConflict("The replay has not started")

    return utc(replay.position)


def require_field_replay_lifecycle(db: Session, hike: Hike, status: HikeStatus) -> None:
    if (
        hike.status != HikeStatus.ONGOING
        and status == HikeStatus.ONGOING
        and db.get(HikeReplay, hike.id) is not None
    ):
        raise HikeConflict("Start operational replays in the Field workspace.")


def active_replay_id(db: Session) -> UUID | None:
    return db.scalar(select(HikeReplay.hike_id).join(Hike).where(Hike.status == HikeStatus.ONGOING))
