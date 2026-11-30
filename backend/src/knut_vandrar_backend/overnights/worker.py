"""Advance overnight detection even when Garmin returns no new fixes."""

from datetime import UTC, datetime

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from knut_vandrar_backend.database.session import SessionLocal
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tracking import GarminSync
from knut_vandrar_backend.overnights.service import reconcile
from knut_vandrar_backend.tracking.garmin import utc
from knut_vandrar_backend.tracking.match import match
from knut_vandrar_backend.tracking.routes import compiled_route, finish_offset
from knut_vandrar_backend.tracking.statistics import tracking_totals
from knut_vandrar_backend.tracking.store import tracked_fixes

LOCK_ID = 675_282_015


def advance() -> None:
    now = datetime.now(UTC)
    with SessionLocal.begin() as db:
        if not db.scalar(text("SELECT pg_try_advisory_xact_lock(:key)"), {"key": LOCK_ID}):
            return
        ids = db.scalars(select(Hike.id).where(Hike.status == HikeStatus.ONGOING)).all()
        for hike_id in ids:
            hike = db.get(Hike, hike_id, with_for_update=True)
            if hike is None or hike.status != HikeStatus.ONGOING:
                continue
            advance_hike(db, hike, now)


def advance_hike(db: Session, hike: Hike, now: datetime) -> None:
    sync = db.get(GarminSync, hike.id)
    start = hike.actual_start_at or hike.planned_start_at or (sync.started_at if sync else None)
    if start is None:
        return
    end = min(now, utc(hike.actual_end_at)) if hike.actual_end_at else now
    fixes = tracked_fixes(db, hike, start, end)
    if not fixes:
        return
    valid = [fix for fix in fixes if fix.data.get("valid")]
    if valid:
        sources = dict(hike.import_sources or {})
        km, ascent = tracking_totals(valid)
        for field, value in (
            ("actual_start_at", valid[0].recorded_at),
            ("distance_km", km),
            ("ascent_m", ascent),
        ):
            if value is not None and (
                getattr(hike, field) is None or sources.get(field) in ("planning", "live")
            ):
                setattr(hike, field, value)
                sources[field] = "live"
        hike.import_sources = sources
    if hike.track_collection_id:
        try:
            route = compiled_route(db, hike)
        except ValueError:
            route = None
        if route is not None:
            position, _ = match(route.index, fixes, backtracking=False)
            if (
                position
                and position.fix.recorded_at > utc(start)
                and finish_offset(route, position) is not None
            ):
                hike.status = HikeStatus.COMPLETED
                if (
                    hike.actual_end_at is None
                    or (hike.import_sources or {}).get("actual_end_at") == "live"
                ):
                    hike.actual_end_at = position.fix.recorded_at
                    hike.import_sources = {**(hike.import_sources or {}), "actual_end_at": "live"}
                end = position.fix.recorded_at
    reconcile(db, hike, fixes, end, live=hike.status == HikeStatus.ONGOING)
