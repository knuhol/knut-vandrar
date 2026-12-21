"""Refresh a bounded batch of route-country projections outside public requests."""

from collections.abc import Iterable, Iterator, Sequence
from datetime import UTC, datetime, timedelta
from xml.etree.ElementTree import ParseError

from sqlalchemy import String, and_, cast, or_, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.database.session import SessionLocal
from knut_vandrar_backend.hikes.lifecycle import TERMINAL, instant, tracking_window
from knut_vandrar_backend.hikes.reconcile import selected_route
from knut_vandrar_backend.maps.route_countries import route_countries
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike, HikeRouteCountries
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking.garmin import Fix
from knut_vandrar_backend.tracking.imported_evidence import ImportedEvidence
from knut_vandrar_backend.tracking.store import inreach_fixes


def route_evidence(db: Session, hike: Hike, now: datetime) -> Iterable[Sequence[float]]:
    """Use actual positions when available and the selected template otherwise."""
    if hike.status != HikeStatus.PLANNED:
        actual = _actual_route_evidence(db, hike, now)
        first = next(actual, None)
        if first is not None:
            yield first
            yield from actual

            return

    if route := selected_route(db, hike):
        for planned_line in route.lines:
            yield from planned_line


def _actual_route_evidence(db: Session, hike: Hike, now: datetime) -> Iterator[Sequence[float]]:
    """Prefer the recording, extending it with later fixes while the hike is ongoing."""
    start, end = tracking_window(hike)
    if hike.actual_start_at:
        actual_start = instant(hike.actual_start_at)
        if start is None or start < actual_start:
            start = actual_start

    if hike.status in TERMINAL and hike.actual_end_at:
        actual_end = instant(hike.actual_end_at)
        if end is None or end > actual_end:
            end = actual_end

    until = now
    if end is not None:
        until = min(end, now)

    original = ImportedEvidence(db, hike, "recorded", settings.media_root)

    try:
        parts = original.parts
    except (OSError, ParseError, ValueError):
        parts = []

    has_recording = False
    last_recorded_at = None
    for part in parts:
        for line in part.segments:
            for point in line:
                if not point.in_window(start, until):
                    continue

                has_recording = True
                timestamp = point.recorded_at
                if timestamp and (last_recorded_at is None or timestamp > last_recorded_at):
                    last_recorded_at = timestamp

                yield point.coordinates

    if has_recording and hike.status in TERMINAL:
        return

    if original.normalized is not None:
        try:
            normalized_fixes = original.eligible(since=start, until=until)
        except (OSError, ValueError):
            normalized_fixes = []

        normalized_positions = _fix_positions(normalized_fixes, start, last_recorded_at)
        first = next(normalized_positions, None)
        if first is not None:
            yield first
            yield from normalized_positions

            return

    try:
        fixes = inreach_fixes(db, hike, until=until)
    except (OSError, ParseError, ValueError):
        return

    yield from _fix_positions(fixes, start, last_recorded_at)


def _fix_positions(
    fixes: Iterable[Fix], start: datetime | None, last_recorded_at: datetime | None
) -> Iterator[Sequence[float]]:
    for fix in fixes:
        if not fix.data["valid"]:
            continue
        if start is not None and instant(fix.recorded_at) < start:
            continue
        if last_recorded_at is not None and instant(fix.recorded_at) <= last_recorded_at:
            continue

        coordinates = fix.data.get("coordinates")
        if coordinates:
            yield coordinates


def refresh_route_countries(db: Session, now: datetime, *, limit: int = 8) -> int:
    entries = db.execute(
        select(Hike, HikeRouteCountries)
        .outerjoin(HikeRouteCountries, HikeRouteCountries.hike_id == Hike.id)
        .where(
            or_(
                HikeRouteCountries.hike_id.is_(None),
                HikeRouteCountries.hike_updated_at != Hike.updated_at,
                HikeRouteCountries.status != cast(Hike.status, String),
                HikeRouteCountries.checked_at < now - timedelta(days=1),
                and_(
                    Hike.status.in_((HikeStatus.ONGOING, HikeStatus.PLANNED)),
                    HikeRouteCountries.checked_at < now - timedelta(seconds=30),
                ),
            )
        )
        .order_by(HikeRouteCountries.checked_at.asc().nulls_first(), Hike.id)
        .limit(limit)
        .with_for_update(of=Hike, skip_locked=True)
    ).all()
    for hike, previous in entries:
        try:
            countries = route_countries(route_evidence(db, hike, now))
        except (OSError, ValueError):
            # Unusable route evidence supplies no country.
            countries = []

        snapshot = previous or HikeRouteCountries(hike_id=hike.id)
        snapshot.status = hike.status
        snapshot.hike_updated_at = hike.updated_at
        snapshot.checked_at = now
        snapshot.country_codes = countries
        db.add(snapshot)

    return len(entries)


def refresh_route_country_batch() -> None:
    with SessionLocal.begin() as db:
        refresh_route_countries(db, datetime.now(UTC))
