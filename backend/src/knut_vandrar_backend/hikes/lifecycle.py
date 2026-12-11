"""Lifecycle, date editability and elapsed duration."""

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.overnights.detect import next_confirmation_boundary

TERMINAL = frozenset({HikeStatus.COMPLETED, HikeStatus.ABORTED})
LIFECYCLE_LEVEL = {
    HikeStatus.PLANNED: 0,
    HikeStatus.ONGOING: 1,
    HikeStatus.COMPLETED: 2,
    HikeStatus.ABORTED: 2,
}
DATE_EDITABILITY = {
    "planned_start_at": frozenset({HikeStatus.PLANNED}),
    "planned_end_at": frozenset({HikeStatus.PLANNED, HikeStatus.ONGOING}),
    "actual_start_at": TERMINAL | {HikeStatus.ONGOING},
    "actual_end_at": TERMINAL,
}


def instant(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def transition_problem(hike: Hike, target: HikeStatus) -> str | None:
    if LIFECYCLE_LEVEL[target] < LIFECYCLE_LEVEL[hike.initial_status]:
        return "Choose a lifecycle at or above the hike's initial lifecycle."
    if target == HikeStatus.ONGOING and not hike.published:
        return "Publish the hike before starting it."
    return None


def apply_transition(hike: Hike, target: HikeStatus, now: datetime) -> None:
    if problem := transition_problem(hike, target):
        raise ValueError(problem)
    if hike.status == target:
        return
    if target == HikeStatus.ONGOING:
        if hike.tracking_start_at is None:
            hike.tracking_start_at = (
                max(instant(hike.planned_start_at), now) if hike.planned_start_at else now
            )
        if hike.status in TERMINAL:
            hike.tracking_end_at = None
    elif target in TERMINAL and hike.tracking_end_at is None:
        hike.tracking_end_at = now
    hike.status = target


def duration(hike: Hike, now: datetime) -> timedelta | None:
    planned = (hike.planned_start_at, hike.planned_end_at)
    if hike.status == HikeStatus.PLANNED or (hike.status == HikeStatus.ONGOING and all(planned)):
        start, end = planned
    else:
        start = hike.actual_start_at
        end = now if hike.status == HikeStatus.ONGOING else hike.actual_end_at
    if start is None or end is None:
        return None
    elapsed = instant(end) - instant(start)
    return elapsed if elapsed > timedelta() else None


def tracking_boundaries_ordered(start: datetime | None, end: datetime | None) -> bool:
    return start is None or end is None or instant(start) <= instant(end)


def tracking_window(hike: Hike) -> tuple[datetime | None, datetime | None]:
    start = hike.tracking_start_at or hike.planned_start_at
    return (
        instant(start) if start is not None else None,
        instant(hike.tracking_end_at) if hike.tracking_end_at is not None else None,
    )


def calendar_reset_field(
    hike: Hike, start: datetime | None, end: datetime | None, time_zone: str | None
) -> str | None:
    previous_start = instant(hike.tracking_start_at) if hike.tracking_start_at else None
    previous_end = instant(hike.tracking_end_at) if hike.tracking_end_at else None
    if previous_start != start:
        return "tracking_start_at"
    if end is not None and (previous_end is None or end < previous_end):
        return "tracking_end_at"
    if time_zone != hike.time_zone:
        return "time_zone"
    return None


def hike_zone(hike: Hike) -> ZoneInfo | None:
    return ZoneInfo(hike.time_zone) if hike.time_zone else None


def overnights_applicable(hike: Hike) -> bool | None:
    """Determine applicability only for a complete planning or actual time window."""
    if hike.status == HikeStatus.PLANNED:
        start, end = hike.planned_start_at, hike.planned_end_at
    elif hike.status in TERMINAL:
        start, end = hike.actual_start_at, hike.actual_end_at
    else:
        return None
    if start is None or end is None or instant(start) >= instant(end):
        return None
    try:
        zone = hike_zone(hike)
    except (ValueError, ZoneInfoNotFoundError):
        return None
    return next_confirmation_boundary(instant(start), zone)[1] <= instant(end) if zone else None
