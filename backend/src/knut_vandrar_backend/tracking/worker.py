"""Poll the single eligible hike, with a shared database lease and durable checkpoints."""

import logging
from datetime import UTC, datetime, timedelta
from urllib.error import HTTPError

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from knut_vandrar_backend.database.session import SessionLocal
from knut_vandrar_backend.hikes.lifecycle import tracking_window
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tracking import GarminSettings, GarminSync, HikeReplay
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking.connection import FEED_ERRORS, feed_error, poll_target
from knut_vandrar_backend.tracking.diagnostics import INTERNAL_ERROR, WINDOW_CHANGED
from knut_vandrar_backend.tracking.discovery import DISCOVERY_LOCK, discover
from knut_vandrar_backend.tracking.garmin import Fix, fetch_fixes, utc
from knut_vandrar_backend.tracking.ingest import reconcile_fixes, retain_fixes

logger = logging.getLogger(__name__)
OVERLAP = timedelta(days=2)
MAX_WINDOW = timedelta(days=7)
LOCK_ID = DISCOVERY_LOCK


def ongoing_hikes(db: Session) -> list[Hike]:
    return list(db.scalars(select(Hike).where(Hike.status == HikeStatus.ONGOING).limit(2)))


def _window_start(start: datetime, requested: datetime) -> datetime:
    # MapShare sends d1 at whole-second precision. Keep late fixes from that entire
    # second, without crossing the precise activation or editorial boundary.
    return max(start, requested.replace(microsecond=0))


def _tracking_start(
    lower: datetime | None, sync: GarminSync | None, fallback: datetime
) -> datetime:
    if lower:
        return lower
    if sync:
        return utc(sync.started_at)

    return fallback


def retrieve_final_points(
    db: Session, hike: Hike, config: GarminSettings | None, cutoff: datetime
) -> str | None:
    """Make one final read while the caller owns the tracking lease and hike lock."""
    feed_url = settings.garmin_feed_url
    if not feed_url or config is None or not config.password.strip():
        return "MapShare is unavailable. Check the saved MapShare configuration."

    end = utc(cutoff)
    sync = db.get(GarminSync, hike.id)
    lower, _ = tracking_window(hike)
    start = _tracking_start(lower, sync, end)
    if start > end:
        return "The hike has no tracking window before the cutoff."

    since = end - MAX_WINDOW
    if sync and sync.covered_until and utc(sync.started_at) == start:
        since = min(end, max(since, utc(sync.covered_until) - OVERLAP))

    since = _window_start(start, since)
    try:
        fixes = fetch_fixes(feed_url, config.password, since, end)
    except FEED_ERRORS as error:
        return feed_error(error)[1]

    retain_fixes(db, hike, fixes, since, end)

    return None


def _attempt(config: GarminSettings, trigger: str, now: datetime) -> None:
    target = poll_target(config.password, trigger)
    if config.poll_target != target:
        config.poll_succeeded_at = None

    config.poll_target = target
    config.poll_attempted_at = now


def _read(
    config: GarminSettings,
    feed_url: str,
    since: datetime,
    end: datetime,
    now: datetime,
    sync: GarminSync | None = None,
) -> list[Fix] | None:
    try:
        return fetch_fixes(feed_url, config.password, since, end)
    except FEED_ERRORS as error:
        if isinstance(error, HTTPError) and error.code == 429:
            retry = now + timedelta(hours=1)
            if sync:
                sync.retry_after = retry
            else:
                config.discovery_next_poll = retry

        status, config.poll_error = feed_error(error)
        logger.warning("MapShare read failed (%s)", status)
    except Exception:
        config.poll_error = INTERNAL_ERROR
        logger.error("MapShare read failed internally")

    return None


def _store(
    db: Session,
    config: GarminSettings,
    hike: Hike,
    sync: GarminSync,
    fixes: list[Fix],
    since: datetime,
    end: datetime,
) -> None:
    retain_fixes(db, hike, fixes, since, end)
    sync.covered_until = end
    sync.retry_after = None
    try:
        reconcile_fixes(db, hike, end)
    except Exception:
        # Reconciliation uses a savepoint and re-reads retained evidence next cycle.
        # A broken optional source must not prevent collection of subsequent windows.
        config.poll_error = INTERNAL_ERROR
        logger.error("MapShare reconciliation failed")

        return

    sync.succeeded_at = sync.attempted_at
    config.poll_succeeded_at = sync.attempted_at
    config.poll_error = None


def _discover(db: Session, config: GarminSettings, feed_url: str, now: datetime) -> None:
    if not config.armed_at or (
        config.discovery_next_poll and utc(config.discovery_next_poll) > now
    ):
        return

    activation = utc(config.armed_at)
    config.discovery_next_poll = now + timedelta(seconds=settings.garmin_poll_seconds)

    if config.discovery_cursor:
        since = _window_start(activation, utc(config.discovery_cursor) - OVERLAP)
    else:
        since = activation

    end = min(now, since + MAX_WINDOW)
    _attempt(config, "discovery", now)
    fixes = _read(config, feed_url, since, end, now)
    if fixes is None:
        return

    first = min(
        (
            fix
            for fix in fixes
            if fix.data.get("valid")
            and fix.recorded_at > activation
            and since <= fix.recorded_at <= end
        ),
        key=lambda fix: (fix.recorded_at, fix.source_id),
        default=None,
    )
    if first is None:
        config.poll_succeeded_at = now
        config.poll_error = None
        config.discovery_cursor = end

        return

    # Keep the arm and its previous cursor intact if the handoff cannot commit.
    try:
        with db.begin_nested():
            hike = discover(db, config, first)
            sync = GarminSync(hike_id=hike.id, started_at=activation, attempted_at=now)
            db.add(sync)
            _attempt(config, str(hike.id), now)
            _store(db, config, hike, sync, fixes, since, end)
    except Exception:
        config.poll_error = INTERNAL_ERROR
        logger.error("MapShare discovery handoff failed")


def _poll_hike(
    db: Session, config: GarminSettings, hike: Hike, feed_url: str, now: datetime
) -> None:
    sync = db.get(GarminSync, hike.id)
    interval = timedelta(seconds=settings.garmin_poll_seconds)
    if sync and (
        now - utc(sync.attempted_at) < interval
        or (sync.retry_after and now < utc(sync.retry_after))
    ):
        return

    lower, upper = tracking_window(hike)
    start = _tracking_start(lower, sync, now)

    if sync and utc(sync.started_at) == start:
        covered = sync.covered_until
    else:
        covered = None

    if covered:
        since = _window_start(start, utc(covered) - OVERLAP)
    else:
        since = start

    end = min(now, upper or now, since + MAX_WINDOW)
    if since > end:
        return
    if sync is None:
        sync = GarminSync(hike_id=hike.id)
        db.add(sync)

    sync.started_at = start
    sync.covered_until = covered
    sync.attempted_at = now
    _attempt(config, str(hike.id), now)
    fixes = _read(config, feed_url, since, end, now, sync)
    if fixes is None:
        return

    current = db.get(Hike, hike.id, with_for_update=True, populate_existing=True)
    if (
        current is None
        or current.status != HikeStatus.ONGOING
        or tracking_window(current) != (lower, upper)
    ):
        config.poll_error = WINDOW_CHANGED

        return

    _store(db, config, current, sync, fixes, since, end)


def poll() -> None:
    feed_url = settings.garmin_feed_url
    if not feed_url:
        return

    with SessionLocal.begin() as db:
        if not db.scalar(text("SELECT pg_try_advisory_xact_lock(:key)"), {"key": LOCK_ID}):
            return

        hikes = ongoing_hikes(db)
        if any(db.get(HikeReplay, hike.id) for hike in hikes):
            return

        config = db.get(GarminSettings, 1, with_for_update=True)
        if config is None or not config.password.strip():
            return
        if not hikes:
            _discover(db, config, feed_url, datetime.now(UTC))
        elif len(hikes) == 1 and not config.armed_at:
            _poll_hike(db, config, hikes[0], feed_url, datetime.now(UTC))
