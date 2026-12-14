"""Derive overnight dates from recorded GPS fixes in the hike's local timezone."""

from collections.abc import Collection, Iterable, Iterator
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from knut_vandrar_backend.maps.geometry import distance
from knut_vandrar_backend.tracking.garmin import Fix

STAY_RADIUS_METRES = 100
ONE_DAY = timedelta(days=1)


@dataclass(frozen=True)
class DetectionPolicy:
    confirmation_hour: int = 4
    confirmation_inactivity: timedelta = timedelta(hours=3)
    provisional_windows: tuple[tuple[int, int], ...] = ((4, 240), (16, 120), (18, 60), (21, 30))
    drift_radius_metres: int = 80
    drift_confirmation_window: timedelta = timedelta(minutes=45)

    def provisional_delay(self, hour: int) -> timedelta:
        minutes = next(
            (minutes for start, minutes in reversed(self.provisional_windows) if hour >= start),
            self.provisional_windows[-1][1],
        )

        return timedelta(minutes=minutes)


POLICY = DetectionPolicy()


def next_confirmation_boundary(
    start: datetime, zone: ZoneInfo, policy: DetectionPolicy = POLICY
) -> tuple[date, datetime]:
    """Return the local confirmation date and first cutoff strictly after start."""
    day = start.astimezone(zone).date()
    hour = time(policy.confirmation_hour)
    boundary = datetime.combine(day, hour, zone).astimezone(UTC)
    if boundary <= start:
        day += ONE_DAY
        boundary = datetime.combine(day, hour, zone).astimezone(UTC)

    return day, boundary


@dataclass(frozen=True)
class Candidate:
    coordinates: list[float]
    arrival: datetime
    departure: datetime | None
    day: date
    provisional: bool = False
    requested: bool = False


@dataclass
class Stay:
    coordinates: list[float]
    arrival: datetime
    departure: datetime | None
    dates: list[date] = field(default_factory=list)
    provisional: Candidate | None = None
    nights: dict[str, Candidate] = field(default_factory=dict)


def _segments(
    fixes: Iterable[Fix], until: datetime, policy: DetectionPolicy
) -> Iterator[tuple[Fix, Fix | None]]:
    anchor: Fix | None = None
    stationary: Fix | None = None
    outlier: Fix | None = None
    for fix in fixes:
        coordinates = fix.data.get("coordinates")
        if fix.recorded_at > until or not fix.data.get("valid") or coordinates is None:
            continue
        if anchor is None or stationary is None:
            anchor = stationary = fix
            continue
        if distance(anchor.data["coordinates"], coordinates) <= policy.drift_radius_metres:
            stationary, outlier = fix, None
            continue
        if (
            outlier is None
            and fix.recorded_at - stationary.recorded_at <= policy.drift_confirmation_window
        ):
            outlier = fix
            continue

        departure = outlier or fix
        yield anchor, departure
        if distance(departure.data["coordinates"], coordinates) > policy.drift_radius_metres:
            yield departure, fix
            anchor = fix
        else:
            anchor = departure

        stationary, outlier = fix, None
    if anchor is not None:
        if outlier is not None:
            yield anchor, outlier
            yield outlier, None
        else:
            yield anchor, None


def candidates(
    fixes: Iterable[Fix],
    until: datetime,
    zone: ZoneInfo,
    *,
    live: bool,
    field_boundaries: bool = False,
    policy: DetectionPolicy = POLICY,
    detect_now: bool = False,
    requested_arrivals: Collection[datetime] = (),
) -> Iterator[Candidate]:
    for anchor, next_fix in _segments(fixes, until, policy):
        arrival = anchor.recorded_at
        coordinates = anchor.data["coordinates"]

        departure = None
        if next_fix:
            departure = next_fix.recorded_at

        end = departure or until
        local_arrival = arrival.astimezone(zone)
        day, boundary = next_confirmation_boundary(arrival, zone, policy)
        first_night = day - ONE_DAY
        confirmed = False

        # A late arrival can qualify after its first boundary. Later boundaries
        # add nights to the same stay and must preserve that first date.
        first_boundary_confirms = arrival + policy.confirmation_inactivity <= boundary <= end
        if (
            field_boundaries
            and not first_boundary_confirms
            and end - arrival >= policy.confirmation_inactivity
        ):
            local_end = end.astimezone(zone)
            overnight_hours = (
                local_end.date() > local_arrival.date()
                or local_arrival.hour < policy.confirmation_hour
            )
            if overnight_hours and (
                departure is not None or local_end.hour >= policy.confirmation_hour
            ):
                yield Candidate(coordinates, arrival, departure, first_night)
                confirmed = True

        while boundary <= end:
            if boundary - arrival >= policy.confirmation_inactivity:
                yield Candidate(coordinates, arrival, departure, day - ONE_DAY)
                confirmed = True

            day += ONE_DAY
            boundary = datetime.combine(day, time(policy.confirmation_hour), zone).astimezone(UTC)

        requested = detect_now or arrival in requested_arrivals
        if (
            live
            and departure is None
            and not confirmed
            and (requested or until - arrival >= policy.provisional_delay(local_arrival.hour))
        ):
            yield Candidate(
                coordinates, arrival, None, first_night, provisional=True, requested=requested
            )


def detect_finished_nights(fixes: list[Fix], zone: ZoneInfo, now: datetime) -> list[Candidate]:
    if not fixes:
        return []

    until = min(now, fixes[-1].recorded_at)

    return list(candidates(fixes, until, zone, live=False))


def observed_departures(fixes: Iterable[Fix], until: datetime) -> dict[datetime, datetime]:
    return {
        anchor.recorded_at: departure.recorded_at
        for anchor, departure in _segments(fixes, until, POLICY)
        if departure is not None
    }


def group(candidates: Iterable[Candidate]) -> list[Stay]:
    stays: list[Stay] = []
    previous_day: date | None = None
    for candidate in candidates:
        if (
            previous_day != candidate.day - ONE_DAY
            or distance(stays[-1].coordinates, candidate.coordinates) > STAY_RADIUS_METRES
        ):
            stays.append(Stay(candidate.coordinates, candidate.arrival, candidate.departure))

        stay = stays[-1]
        stay.departure = candidate.departure
        stay.nights[candidate.day.isoformat()] = candidate
        if candidate.provisional:
            stay.provisional = candidate
        else:
            stay.dates.append(candidate.day)

        previous_day = candidate.day

    return stays


def detection_checkpoints(
    fixes: Iterable[Fix], start: datetime, end: datetime, zone: ZoneInfo
) -> list[datetime]:
    """Schedule the same inactivity thresholds while accelerating an observation stream."""
    checkpoints = {end}
    for anchor, departure in _segments(fixes, end, POLICY):
        arrival = anchor.recorded_at

        if departure:
            boundary = departure.recorded_at
        else:
            boundary = end
        if boundary <= start:
            continue

        local = arrival.astimezone(zone)
        for delay in (POLICY.provisional_delay(local.hour), POLICY.confirmation_inactivity):
            at = arrival + delay
            if start < at <= boundary:
                checkpoints.add(at)

        day = max(local.date(), start.astimezone(zone).date())
        while day <= boundary.astimezone(zone).date():
            at = datetime.combine(day, time(POLICY.confirmation_hour), zone).astimezone(UTC)
            if start < at <= boundary:
                checkpoints.add(at)

            day += ONE_DAY

    return sorted(checkpoints)
