"""Persist collected raw fixes before applying derived editorial changes."""

from collections.abc import Iterable
from copy import deepcopy
from datetime import datetime

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from knut_vandrar_backend.hikes.publication import PublicationError, validate_final_publication
from knut_vandrar_backend.hikes.reconcile import reconcile_hike
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tracking import GarminPoint
from knut_vandrar_backend.tracking.garmin import Fix


def retain_fixes(
    db: Session, hike: Hike, fixes: Iterable[Fix], start: datetime, end: datetime
) -> None:
    rows = [
        {
            "hike_id": hike.id,
            "source": "live",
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


def ingest_fixes(
    db: Session,
    hike: Hike,
    fixes: Iterable[Fix],
    start: datetime,
    end: datetime,
) -> None:
    retain_fixes(db, hike, fixes, start, end)
    reconcile_fixes(db, hike, end)


def reconcile_fixes(db: Session, hike: Hike, end: datetime) -> None:
    """Isolate derived edits from raw evidence in the surrounding transaction."""
    attempted: dict[str, object] = {}
    try:
        with db.begin_nested():
            try:
                reconcile_hike(db, hike, end, resolve_place=False)
                validate_final_publication(db, hike)
            except PublicationError:
                attempted = deepcopy(hike.automation or {})
                raise
    except PublicationError as exc:
        # Keep the received fixes and polling cursor even if derived edits cannot be committed.
        attempted.pop("conflict", None)
        hike.automation = {
            **(hike.automation or {}),
            "conflict": {"issues": exc.issues, "candidates": attempted},
        }
