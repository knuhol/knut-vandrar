"""Read the ordered tracking fixes retained for a hike."""

from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tracking import GarminPoint
from knut_vandrar_backend.tracking.garmin import Fix, utc


def tracked_fixes(db: Session, hike: Hike, start: datetime, end: datetime) -> list[Fix]:
    points = db.scalars(
        select(GarminPoint)
        .where(
            GarminPoint.hike_id == hike.id,
            GarminPoint.recorded_at >= start,
            GarminPoint.recorded_at <= end,
        )
        .order_by(GarminPoint.recorded_at, GarminPoint.source_id)
    )
    return [Fix(p.source_id, utc(p.recorded_at), utc(p.retrieved_at), p.data) for p in points]
