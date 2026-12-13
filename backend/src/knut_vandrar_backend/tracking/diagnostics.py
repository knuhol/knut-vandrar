"""Describe the current poll target from the same snapshot as its persisted lease state."""

from datetime import datetime, timedelta
from typing import Literal

from pydantic import BaseModel

from knut_vandrar_backend.tracking.connection import (
    AUTH_FAILURES,
    FEED_DIAGNOSTICS,
    HTTP_FAILURES,
    UNREADABLE,
)
from knut_vandrar_backend.tracking.garmin import utc

POLL_TICK_SECONDS = 15
INTERNAL_ERROR = "The polling cycle could not be completed."
WINDOW_CHANGED = "The hike tracking window changed during the poll."

type PollingHealth = Literal["idle", "waiting", "healthy", "failed", "stale", "unavailable"]
type PollOutcome = Literal[
    "received", "empty", "authentication_failed", "feed_failed", "backoff", "internal_failed"
]


class PollDiagnostics(BaseModel):
    as_of: datetime
    mode: Literal["idle", "armed", "ongoing", "replay"]
    health: PollingHealth
    outcome: PollOutcome | None
    attempt_age_seconds: int | None
    success_age_seconds: int | None
    interval_seconds: int
    next_attempt_at: datetime | None
    covered_until: datetime | None


def poll_error_detail(error: str | None) -> str | None:
    """Never echo arbitrary historical provider text to Field or the control room."""
    if error is None or error in (INTERNAL_ERROR, WINDOW_CHANGED) or error in FEED_DIAGNOSTICS:
        return error

    return UNREADABLE


def describe_poll(
    *,
    ongoing: bool,
    replay: bool,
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
        if when:
            return max(0, int((now - utc(when)).total_seconds()))

        return None

    due = None
    if scheduled:
        due = utc(scheduled)
    if ongoing and attempted:
        cadence = utc(attempted) + timedelta(seconds=interval)

        if due:
            due = max(cadence, due)
        else:
            due = cadence

    stalled_after = timedelta(seconds=2 * interval + POLL_TICK_SECONDS)
    overdue = attempted or armed_at
    in_backoff = error == HTTP_FAILURES[429]
    if in_backoff and due:
        overdue = due

    health: PollingHealth
    if replay or (not ongoing and not armed_at):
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
        elif error in AUTH_FAILURES.values():
            outcome = "authentication_failed"
        elif in_backoff and due and due > now:
            outcome = "backoff"
        else:
            outcome = "feed_failed"
    elif succeeded:
        if received:
            outcome = "received"
        else:
            outcome = "empty"

    mode: Literal["idle", "armed", "ongoing", "replay"] = "idle"
    if replay:
        mode = "replay"
    elif ongoing:
        mode = "ongoing"
    elif armed_at:
        mode = "armed"

    if health in ("idle", "unavailable"):
        due = None

    covered_until = None
    if covered and not replay:
        covered_until = utc(covered)

    return PollDiagnostics(
        as_of=now,
        mode=mode,
        health=health,
        outcome=outcome,
        attempt_age_seconds=age(attempted),
        success_age_seconds=age(succeeded),
        interval_seconds=interval,
        next_attempt_at=due,
        covered_until=covered_until,
    )
