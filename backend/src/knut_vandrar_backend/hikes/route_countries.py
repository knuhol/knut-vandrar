"""Refresh a bounded batch of route-country projections outside public requests."""

from collections.abc import Iterable, Sequence
from datetime import UTC, datetime, timedelta

from sqlalchemy import String, and_, cast, or_, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.database.session import SessionLocal
from knut_vandrar_backend.hikes.lifecycle import TERMINAL, instant, tracking_window
from knut_vandrar_backend.hikes.reconcile import selected_route
from knut_vandrar_backend.maps.route_countries import route_countries
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike, HikeRouteCountries
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking.imported_evidence import ImportedEvidence
from knut_vandrar_backend.tracking.store import inreach_fixes


def route_evidence(db: Session, hike: Hike, now: datetime) -> Iterable[Sequence[float]]:
    if hike.status == HikeStatus.PLANNED:
        if route := selected_route(db, hike):
            yield from (point for line in route.lines for point in line)
        return

    start, end = tracking_window(hike)
    if hike.actual_start_at:
        actual_start = instant(hike.actual_start_at)
        start = max(start, actual_start) if start else actual_start
    if hike.status in TERMINAL and hike.actual_end_at:
        actual_end = instant(hike.actual_end_at)
        end = min(end, actual_end) if end else actual_end
    until = min(end, now) if end else now
    original = ImportedEvidence(db, hike, "recorded", settings.media_root)

    try:
        parts = original.parts
    except (OSError, ValueError):
        parts = []
    has_recording = False
    last_recorded_at = None
    for part in parts:
        for point in (point for line in part.segments for point in line):
            if point.in_window(start, until):
                has_recording = True
                if point.recorded_at and (
                    last_recorded_at is None or point.recorded_at > last_recorded_at
                ):
                    last_recorded_at = point.recorded_at
                yield point.coordinates
    if has_recording and hike.status in TERMINAL:
        return

    fixes = (
        original.eligible(since=start, until=until)
        if original.normalized is not None
        else inreach_fixes(db, hike, until=until)
    )
    for fix in fixes:
        if (
            fix.data["valid"]
            and (start is None or instant(fix.recorded_at) >= start)
            and (last_recorded_at is None or instant(fix.recorded_at) > last_recorded_at)
            and (coordinates := fix.data.get("coordinates"))
        ):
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
            # A missing original or unusable template supplies no confirmed country.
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
