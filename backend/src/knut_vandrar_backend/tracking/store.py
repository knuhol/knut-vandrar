"""Read each current observation source through the same non-destructive window."""

from datetime import UTC, datetime

from sqlalchemy import Select, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.hikes.lifecycle import tracking_window
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tracking import GarminPoint, ObservationSource
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking.candidates import ImportedCandidates
from knut_vandrar_backend.tracking.garmin import Fix, utc
from knut_vandrar_backend.tracking.imported_evidence import ImportedEvidence


def _valid_live_points(hike: Hike) -> Select[GarminPoint]:
    return select(GarminPoint).where(
        GarminPoint.hike_id == hike.id,
        GarminPoint.source == "live",
        GarminPoint.data["valid"].as_boolean().is_(True),
    )


def has_raw_live(db: Session, hike: Hike) -> bool:
    return db.scalar(_valid_live_points(hike).limit(1)) is not None


def inreach_source(db: Session, hike: Hike) -> ObservationSource:
    if has_raw_live(db, hike):
        return "live"

    return "mapshare"


def eligible_live_points(
    hike: Hike,
    *,
    since: datetime | None = None,
    until: datetime | None = None,
) -> Select[GarminPoint]:
    start, end = tracking_window(hike)
    query = _valid_live_points(hike)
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
    if source != "live":
        return ImportedEvidence(db, hike, source, settings.media_root).eligible(
            since=since, until=until
        )

    return [
        Fix(row.source_id, utc(row.recorded_at), utc(row.retrieved_at), row.data)
        for row in db.scalars(eligible_live_points(hike, since=since, until=until))
    ]


def live_boundary(
    db: Session,
    hike: Hike,
    *,
    last: bool,
    until: datetime | None = None,
) -> Fix | None:
    query = eligible_live_points(hike, until=until)
    if last:
        query = query.order_by(None).order_by(
            GarminPoint.recorded_at.desc(), GarminPoint.source_id.desc()
        )

    row = db.scalar(query.limit(1))

    if row:
        return Fix(row.source_id, utc(row.recorded_at), utc(row.retrieved_at), row.data)

    return None


def awaiting_departure(db: Session, hike: Hike) -> bool:
    if hike.status != HikeStatus.ONGOING:
        return False

    now = datetime.now(UTC)
    recorded = ImportedCandidates(ImportedEvidence(db, hike, "recorded", settings.media_root), now)
    if recorded.summary.first_at is not None:
        return False
    if has_raw_live(db, hike):
        return live_boundary(db, hike, last=False, until=now) is None

    mapshare = ImportedCandidates(ImportedEvidence(db, hike, "mapshare", settings.media_root), now)

    return mapshare.summary.first_at is None


def inreach_fixes(db: Session, hike: Hike, *, until: datetime | None = None) -> list[Fix]:
    return source_fixes(db, hike, inreach_source(db, hike), until=until)


def tracked_fixes(db: Session, hike: Hike, *, until: datetime | None = None) -> list[Fix]:
    return source_fixes(db, hike, "recorded", until=until) or inreach_fixes(db, hike, until=until)
