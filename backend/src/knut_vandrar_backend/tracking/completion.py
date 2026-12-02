"""Apply a manual completion cutoff while the caller holds the hike lock."""

from datetime import UTC, datetime

from fastapi import HTTPException
from sqlalchemy import update
from sqlalchemy.orm import Session

from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.stage import StageCompletion
from knut_vandrar_backend.overnights.service import reconcile
from knut_vandrar_backend.tracking.garmin import Fix, utc
from knut_vandrar_backend.tracking.statistics import tracking_totals
from knut_vandrar_backend.tracking.store import tracked_fixes


def retained_fixes(db: Session, hike: Hike, cutoff: datetime) -> list[Fix]:
    cutoff = utc(cutoff)
    start = hike.actual_start_at or hike.planned_start_at
    fixes = tracked_fixes(
        db, hike, start or datetime.min.replace(tzinfo=UTC), datetime.max.replace(tzinfo=UTC)
    )
    valid = [fix for fix in fixes if fix.data.get("valid")]
    retained = [fix for fix in valid if fix.recorded_at <= cutoff]
    if valid and not retained:
        raise HTTPException(422, "The cutoff precedes the first valid tracking point")
    if not retained and start and cutoff < utc(start):
        raise HTTPException(422, "Completion precedes the hike start")
    return retained


def complete(db: Session, hike: Hike, cutoff: datetime, *, field: bool = False) -> None:
    cutoff = utc(cutoff)
    retained = retained_fixes(db, hike, cutoff)
    sources = dict(hike.import_sources or {})
    sources["completion_cutoff"] = cutoff.isoformat()
    hike.actual_end_at = cutoff if field or not retained else retained[-1].recorded_at
    sources["actual_end_at"] = (
        sources.get("observations", "live") if retained and not field else "manual"
    )
    if retained:
        if hike.end_latitude is None and hike.end_longitude is None:
            hike.end_longitude, hike.end_latitude = retained[-1].data["coordinates"]
        if not field or hike.actual_start_at is None:
            hike.actual_start_at = retained[0].recorded_at
        for metric, value in zip(
            ("distance_km", "ascent_m"), tracking_totals(retained), strict=True
        ):
            if sources.get(metric) != "manual":
                setattr(hike, metric, value)
                sources[metric] = sources.get("observations", "live")
        if not field:
            reconcile(db, hike, retained, hike.actual_end_at, live=False)
    if field and retained:
        # A lifecycle timestamp does not establish an observed arrival or departure.
        reconcile(
            db,
            hike,
            retained,
            retained[-1].recorded_at,
            live=True,
            preserve_unmatched=True,
            field_boundaries=True,
        )
    db.execute(
        update(StageCompletion)
        .where(StageCompletion.hike_id == hike.id, StageCompletion.automatic_at > cutoff)
        .values(automatic_at=None)
    )
    hike.import_sources = sources
