"""Persist operational fixes and reconcile the canonical stage results."""

import logging
from collections.abc import Iterable
from datetime import datetime

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tracking import GarminPoint
from knut_vandrar_backend.stages.service import reconcile as reconcile_stages
from knut_vandrar_backend.tracking.garmin import Fix
from knut_vandrar_backend.tracking.routes import compiled_route
from knut_vandrar_backend.tracking.store import tracked_fixes

logger = logging.getLogger(__name__)


def ingest_fixes(
    db: Session,
    hike: Hike,
    fixes: Iterable[Fix],
    start: datetime,
    end: datetime,
) -> None:
    rows = [
        {
            "hike_id": hike.id,
            "source_id": fix.source_id,
            "recorded_at": fix.recorded_at,
            "retrieved_at": fix.retrieved_at,
            "data": fix.data,
        }
        for fix in fixes
        if start <= fix.recorded_at <= end
    ]
    for offset in range(0, len(rows), 500):
        db.execute(insert(GarminPoint).values(rows[offset : offset + 500]).on_conflict_do_nothing())
    if not hike.track_collection_id:
        return
    try:
        route = compiled_route(db, hike)
    except (OSError, ValueError) as exc:
        logger.info("Stages unavailable for hike %s (%s)", hike.id, type(exc).__name__)
    else:
        if route.stages:
            reconcile_stages(db, hike, route, tracked_fixes(db, hike, start, end))
