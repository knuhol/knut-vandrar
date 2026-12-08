"""Read each current observation source through the same non-destructive window."""

from datetime import UTC, datetime

from sqlalchemy import Select, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.hikes.lifecycle import tracking_window
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tracking import GarminPoint, ObservationSource
from knut_vandrar_backend.tracking.garmin import Fix, utc


def raw_points(hike: Hike, source: ObservationSource) -> Select[GarminPoint]:
    return select(GarminPoint).where(GarminPoint.hike_id == hike.id, GarminPoint.source == source)


def has_raw_live(db: Session, hike: Hike) -> bool:
    return (
        db.scalar(
            raw_points(hike, "live")
            .where(GarminPoint.data["valid"].as_boolean().is_(True))
            .limit(1)
        )
        is not None
    )


def inreach_source(db: Session, hike: Hike) -> ObservationSource:
    return "live" if has_raw_live(db, hike) else "mapshare"


def eligible_points(
    hike: Hike,
    source: ObservationSource,
    *,
    since: datetime | None = None,
    until: datetime | None = None,
) -> Select[GarminPoint]:
    start, end = tracking_window(hike)
    query = raw_points(hike, source).where(GarminPoint.data["valid"].as_boolean().is_(True))
    for lower in (start, since):
        if lower is not None:
            query = query.where(GarminPoint.recorded_at >= lower)
    for upper in (end, until):
        if upper is not None:
            query = query.where(GarminPoint.recorded_at <= upper)
    return query.order_by(GarminPoint.recorded_at, GarminPoint.source_id)


def source_fixes(
    db: Session,
    hike: Hike,
    source: ObservationSource,
    *,
    since: datetime | None = None,
    until: datetime | None = None,
) -> list[Fix]:
    return [
        Fix(row.source_id, utc(row.recorded_at), utc(row.retrieved_at), row.data)
        for row in db.scalars(eligible_points(hike, source, since=since, until=until))
    ]


def source_boundary(
    db: Session,
    hike: Hike,
    source: ObservationSource,
    *,
    last: bool,
    until: datetime | None = None,
) -> Fix | None:
    query = eligible_points(hike, source, until=until)
    if last:
        query = query.order_by(None).order_by(
            GarminPoint.recorded_at.desc(), GarminPoint.source_id.desc()
        )
    row = db.scalar(query.limit(1))
    return (
        Fix(row.source_id, utc(row.recorded_at), utc(row.retrieved_at), row.data) if row else None
    )


def awaiting_departure(db: Session, hike: Hike) -> bool:
    if hike.status != HikeStatus.ONGOING:
        return False
    now = datetime.now(UTC)
    return all(
        db.scalar(eligible_points(hike, source, until=now).order_by(None).limit(1)) is None
        for source in ("recorded", inreach_source(db, hike))
    )


def inreach_fixes(db: Session, hike: Hike, *, until: datetime | None = None) -> list[Fix]:
    return source_fixes(db, hike, inreach_source(db, hike), until=until)


def tracked_fixes(db: Session, hike: Hike, *, until: datetime | None = None) -> list[Fix]:
    return source_fixes(db, hike, "recorded", until=until) or inreach_fixes(db, hike, until=until)
