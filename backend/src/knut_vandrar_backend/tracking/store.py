"""Read the ordered tracking fixes retained for a hike."""

from datetime import datetime

from sqlalchemy import Select, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tracking import GarminPoint
from knut_vandrar_backend.tracking.garmin import Fix, utc


def inreach_points(*, live_only: bool = False) -> Select[GarminPoint]:
    query = select(GarminPoint).where(
        GarminPoint.data["valid"].as_boolean().is_(True),
        ~GarminPoint.source_id.startswith("recorded:"),
    )
    if live_only:
        query = query.where(~GarminPoint.source_id.startswith("mapshare:"))
    return query


def tracked_fixes(db: Session, hike: Hike, start: datetime, end: datetime) -> list[Fix]:
    query = select(GarminPoint)
    query = query.where(
        GarminPoint.hike_id == hike.id,
        GarminPoint.recorded_at >= start,
        GarminPoint.recorded_at <= end,
    )
    cutoff = (hike.import_sources or {}).get("completion_cutoff")
    if cutoff:
        query = query.where(GarminPoint.recorded_at <= datetime.fromisoformat(cutoff))
    source = (hike.import_sources or {}).get("observations")
    if source in ("recorded", "mapshare"):
        query = query.where(GarminPoint.source_id.startswith(source + ":"))
    elif source == "live":
        query = query.where(
            ~GarminPoint.source_id.startswith("recorded:"),
            ~GarminPoint.source_id.startswith("mapshare:"),
        )
    points = db.scalars(query.order_by(GarminPoint.recorded_at, GarminPoint.source_id))
    return [Fix(p.source_id, utc(p.recorded_at), utc(p.retrieved_at), p.data) for p in points]
