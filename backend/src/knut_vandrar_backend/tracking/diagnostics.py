"""Describe the current poll target from the same snapshot as its persisted lease state."""

from datetime import datetime, timedelta
from typing import Literal

from pydantic import BaseModel

from knut_vandrar_backend.tracking.garmin import utc

POLL_TICK_SECONDS = 15
INTERNAL_ERROR = "The polling cycle could not be completed."
WINDOW_CHANGED = "The hike tracking window changed during the poll."

type PollingHealth = Literal["idle", "waiting", "healthy", "failed", "stale", "unavailable"]
type PollOutcome = Literal[
    "received", "empty", "authentication_failed", "feed_failed", "backoff", "internal_failed"
]


class PollDiagnostics(BaseModel):
    mode: Literal["idle", "armed", "ongoing"]
    health: PollingHealth
    outcome: PollOutcome | None
    attempt_age_seconds: int | None
    success_age_seconds: int | None
    interval_seconds: int
    next_attempt_at: datetime | None
    covered_until: datetime | None


def describe_poll(
    *,
    ongoing: bool,
    armed_at: datetime | None,
    available: bool,
    attempted: datetime | None,
    succeeded: datetime | None,
    error: str | None,
    received: bool,
    covered: datetime | None,
    scheduled: datetime | None,
    interval: int,
    now: datetime,
) -> PollDiagnostics:
    """An empty poll advances coverage. Only a newly retained valid fix counts as received."""

    def age(when: datetime | None) -> int | None:
        return max(0, int((now - utc(when)).total_seconds())) if when else None

    due = utc(scheduled) if scheduled else None
    if ongoing and attempted:
        cadence = utc(attempted) + timedelta(seconds=interval)
        due = max(cadence, due) if due else cadence

    stalled_after = timedelta(seconds=2 * interval + POLL_TICK_SECONDS)
    overdue = attempted or armed_at
    in_backoff = bool(error and error.startswith("Garmin returned HTTP 429"))
    if in_backoff and due:
        overdue = due
    health: PollingHealth
    if not ongoing and not armed_at:
        health = "idle"
    elif not available or (ongoing and armed_at):
        health = "unavailable"
    elif overdue and now - utc(overdue) > stalled_after:
        health = "stale"
    elif error:
        health = "failed"
    elif not attempted:
        health = "waiting"
    else:
        health = "healthy"

    outcome: PollOutcome | None = None
    if error:
        if error in (INTERNAL_ERROR, WINDOW_CHANGED):
            outcome = "internal_failed"
        elif error.startswith("Garmin rejected the MapShare credentials"):
            outcome = "authentication_failed"
        elif in_backoff and due and due > now:
            outcome = "backoff"
        else:
            outcome = "feed_failed"
    elif succeeded:
        outcome = "received" if received else "empty"

    return PollDiagnostics(
        mode="ongoing" if ongoing else "armed" if armed_at else "idle",
        health=health,
        outcome=outcome,
        attempt_age_seconds=age(attempted),
        success_age_seconds=age(succeeded),
        interval_seconds=interval,
        next_attempt_at=due if health not in ("idle", "unavailable") else None,
        covered_until=utc(covered) if covered else None,
    )
