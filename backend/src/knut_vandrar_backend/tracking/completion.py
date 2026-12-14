"""Finish polling and reconcile the same proposed terminal hike for desktop and Field."""

from datetime import datetime

from sqlalchemy.orm import Session

from knut_vandrar_backend.hikes.lifecycle import (
    TERMINAL,
    apply_transition,
    instant,
    tracking_boundaries_ordered,
    tracking_window,
)
from knut_vandrar_backend.hikes.publication import PublicationError
from knut_vandrar_backend.hikes.reconcile import reconcile_hike
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tracking import GarminSettings
from knut_vandrar_backend.tracking.garmin import Fix
from knut_vandrar_backend.tracking.store import tracked_fixes
from knut_vandrar_backend.tracking.worker import retrieve_final_points


def retained_fixes(db: Session, hike: Hike, cutoff: datetime) -> list[Fix]:
    return tracked_fixes(db, hike, until=instant(cutoff))


def transition_hike(
    db: Session,
    hike: Hike,
    target: HikeStatus,
    now: datetime,
    *,
    config: GarminSettings | None = None,
    replay: bool = False,
    rebuild_calendar: bool = False,
) -> str | None:
    previous = hike.status
    apply_transition(hike, target, now)
    if not tracking_boundaries_ordered(hike.tracking_start_at, hike.tracking_end_at):
        raise PublicationError(
            [{"loc": ["tracking_end_at"], "msg": "Tracking end must follow tracking start."}]
        )

    warning = None
    finishing = previous == HikeStatus.ONGOING and target in TERMINAL
    if finishing and not replay:
        _, end = tracking_window(hike)
        cutoff = now
        if end:
            cutoff = min(end, now)

        warning = retrieve_final_points(db, hike, config, cutoff)

    reconcile_hike(
        db,
        hike,
        now,
        initialize_stop=target == HikeStatus.ABORTED and previous != target,
        preserve_live_nights=finishing and not rebuild_calendar,
        rebuild_calendar=rebuild_calendar,
    )

    return warning
