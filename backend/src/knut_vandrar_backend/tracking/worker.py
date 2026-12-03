"""Poll the single eligible hike, with a shared database lease and durable checkpoints."""

import logging
from datetime import UTC, datetime, timedelta
from urllib.error import HTTPError

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from knut_vandrar_backend.database.session import SessionLocal
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tracking import GarminSettings, GarminSync, HikeReplay
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking.connection import FEED_ERRORS, feed_error, poll_target
from knut_vandrar_backend.tracking.discovery import DISCOVERY_LOCK, discover
from knut_vandrar_backend.tracking.garmin import fetch_fixes, utc
from knut_vandrar_backend.tracking.ingest import ingest_fixes

logger = logging.getLogger(__name__)
OVERLAP = timedelta(days=2)
MAX_WINDOW = timedelta(days=7)
LOCK_ID = DISCOVERY_LOCK


def ongoing_hikes(db: Session) -> list[Hike]:
    return list(db.scalars(select(Hike).where(Hike.status == HikeStatus.ONGOING).limit(2)))


def retrieve_final_points(
    db: Session, hike: Hike, config: GarminSettings | None, cutoff: datetime
) -> str | None:
    """Make one final read while the caller owns the tracking lease and hike lock."""
    feed_url = settings.garmin_feed_url
    if not feed_url or config is None or not config.password.strip():
        return "MapShare is unavailable. Check the saved MapShare configuration."
    end = utc(cutoff)
    sync = db.get(GarminSync, hike.id)
    start = utc(hike.actual_start_at or hike.planned_start_at or (sync.started_at if sync else end))
    if start > end:
        return "The hike has no tracking window before the cutoff."
    since = max(start, end - MAX_WINDOW)
    if sync and sync.covered_until and utc(sync.started_at) == start:
        since = min(end, max(since, utc(sync.covered_until) - OVERLAP))
    try:
        fixes = fetch_fixes(feed_url, config.password, since, end)
    except FEED_ERRORS as error:
        return feed_error(error)[1]
    ingest_fixes(db, hike, fixes, since, end)
    return None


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
        if len(hikes) > 1 or (hikes and config.armed_at):
            return
        now = datetime.now(UTC)
        if not hikes and config.armed_at:
            activation = utc(config.armed_at)
            if config.discovery_next_poll and utc(config.discovery_next_poll) > now:
                return
            config.discovery_next_poll = now + timedelta(seconds=settings.garmin_poll_seconds)
            cursor = (
                max(activation, utc(config.discovery_cursor) - OVERLAP)
                if config.discovery_cursor
                else activation
            )
            boundary = min(now, cursor + MAX_WINDOW)
            config.poll_target = poll_target(config.password, "discovery")
            config.poll_attempted_at = now
            try:
                batch = fetch_fixes(feed_url, config.password, cursor, boundary)
            except FEED_ERRORS as error:
                if isinstance(error, HTTPError) and error.code == 429:
                    config.discovery_next_poll = now + timedelta(hours=1)
                config.poll_error = feed_error(error)[1]
                logger.warning("Discovery polling failed (%s)", type(error).__name__)
                return
            config.poll_succeeded_at = now
            config.poll_error = None
            config.discovery_cursor = boundary
            first = min(
                (
                    fix
                    for fix in batch
                    if fix.data.get("valid") and activation < fix.recorded_at <= boundary
                ),
                key=lambda fix: (fix.recorded_at, fix.source_id),
                default=None,
            )
            if first is None:
                return
            hike = discover(db, config, first)
        elif len(hikes) == 1:
            hike = hikes[0]
            batch = None
        else:
            return
        sync = db.get(GarminSync, hike.id)
        interval = timedelta(seconds=settings.garmin_poll_seconds)
        if sync and (
            now - utc(sync.attempted_at) < interval
            or (sync.retry_after and now < utc(sync.retry_after))
        ):
            return
        # In the absence of an explicit start, only ingest fixes from activation onward.
        start = utc(
            hike.actual_start_at or hike.planned_start_at or (sync.started_at if sync else now)
        )
        hike_end = hike.actual_end_at
        end = min(boundary if batch is not None else now, utc(hike_end or now))
        if start > end:
            return
        covered = sync.covered_until if sync and utc(sync.started_at) == start else None
        since = max(start, utc(covered) - OVERLAP) if covered else start
        end = min(end, since + MAX_WINDOW)
        if since > end:
            return
        if sync is None:
            sync = GarminSync(hike_id=hike.id)
            db.add(sync)
        sync.started_at = start
        sync.covered_until = covered
        sync.attempted_at = now
        config.poll_target = poll_target(config.password, str(hike.id))
        config.poll_attempted_at = now
        try:
            fixes = (
                batch if batch is not None else fetch_fixes(feed_url, config.password, since, end)
            )
        except FEED_ERRORS as error:
            if isinstance(error, HTTPError) and error.code == 429:
                sync.retry_after = now + timedelta(hours=1)
            config.poll_error = feed_error(error)[1]
            logger.warning("Garmin polling failed for hike %s (%s)", hike.id, type(error).__name__)
            return
        current = db.get(Hike, hike.id, with_for_update=True, populate_existing=True)
        if (
            current is None
            or current.status != HikeStatus.ONGOING
            or utc(current.actual_start_at or current.planned_start_at or start) != start
            or current.actual_end_at != hike_end
        ):
            config.poll_error = "The hike tracking window changed during the poll."
            return
        ingest_fixes(db, current, fixes, start, end)
        sync.covered_until = end
        sync.retry_after = None
        sync.succeeded_at = now
        config.poll_succeeded_at = now
        config.poll_error = None
