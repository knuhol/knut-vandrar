"""Advance overnight detection even when Garmin returns no new fixes."""

from datetime import UTC, datetime

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from knut_vandrar_backend.database.session import SessionLocal
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tracking import HikeReplay
from knut_vandrar_backend.overnights.service import reconcile
from knut_vandrar_backend.tracking.store import inreach_fixes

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
            if db.get(HikeReplay, hike.id) is None:
                advance_hike(db, hike, now)


def advance_hike(db: Session, hike: Hike, now: datetime, *, detect_now: bool = False) -> None:
    fixes = inreach_fixes(db, hike, until=now)
    if not fixes:
        return
    reconcile(
        db,
        hike,
        fixes,
        now,
        live=hike.status == HikeStatus.ONGOING,
        field_boundaries=True,
        detect_now=detect_now,
    )
