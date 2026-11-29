"""Reconcile automatic candidates with persistent accommodation records."""

from bisect import bisect_right
from collections.abc import Iterable, Sequence
from datetime import UTC, date, datetime, timedelta
from hashlib import md5
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import and_, exists, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from knut_vandrar_backend.maps.geometry import distance
from knut_vandrar_backend.models.enums import AccommodationType
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.overnight import OvernightLookup, OvernightStay
from knut_vandrar_backend.models.tracking import GarminPoint
from knut_vandrar_backend.overnights.detect import (
    ONE_DAY,
    POLICY,
    STAY_RADIUS_METRES,
    Candidate,
    Stay,
    candidates,
    group,
)
from knut_vandrar_backend.overnights.location import (
    LOCATION_RETRY_INTERVAL,
    check_location,
    nearest_trail_point,
    project_to_land,
)
from knut_vandrar_backend.overnights.poi import (
    DEFAULT,
    AccommodationMatch,
    accommodation_cache_prefix,
    resolve_accommodation,
)
from knut_vandrar_backend.tracking.garmin import Fix, utc
from knut_vandrar_backend.tracking.routes import compiled_route


def mark_recorded(hike: Hike, at: datetime) -> None:
    if not hike.overnight_stays_recorded:
        hike.overnights_recorded_at = at
        hike.overnight_stays_recorded = True


def read_stays(db: Session, hike_id: UUID, *, verified_only: bool = False) -> list[OvernightStay]:
    query = (
        select(OvernightStay)
        .where(OvernightStay.hike_id == hike_id, OvernightStay.deleted.is_(False))
        .order_by(OvernightStay.arrival_at, OvernightStay.id)
    )
    if verified_only:
        matched = exists().where(
            OvernightLookup.key == OvernightStay.enrichment_key,
            OvernightLookup.failed.is_(False),
            or_(
                OvernightLookup.accommodation_type == OvernightStay.accommodation_type,
                and_(
                    OvernightLookup.accommodation_type == AccommodationType.PAID_SHELTER_OR_HUT,
                    OvernightStay.accommodation_type == AccommodationType.FREE_SHELTER_OR_HUT,
                ),
            ),
        )
        query = query.where(
            OvernightStay.location_status == "land",
            or_(OvernightStay.provisional_date.is_(None), OvernightStay.manual.is_(True), matched),
        )
    return list(db.scalars(query))


def tracked_fixes(db: Session, hike: Hike, start: datetime, end: datetime) -> list[Fix]:
    points = db.scalars(
        select(GarminPoint)
        .where(
            GarminPoint.hike_id == hike.id,
            GarminPoint.recorded_at >= start,
            GarminPoint.recorded_at <= end,
        )
        .order_by(GarminPoint.recorded_at, GarminPoint.source_id)
    )
    return [Fix(p.source_id, utc(p.recorded_at), utc(p.retrieved_at), p.data) for p in points]


def source_dates(row: OvernightStay) -> set[str]:
    return {*row.overnight_dates, *([row.provisional_date] if row.provisional_date else [])}


def clear_provisional(db: Session, hike: Hike) -> None:
    for row in read_stays(db, hike.id):
        if row.provisional_date is None:
            continue
        if not row.overnight_dates and not row.manual:
            db.delete(row)
        else:
            row.provisional_date = None
            row.stationary_since = None


def location_key(longitude: float, latitude: float) -> str:
    coordinates = f"{longitude!r},{latitude!r}".encode()
    return accommodation_cache_prefix() + md5(coordinates, usedforsecurity=False).hexdigest()


def project_stay_to_land(
    db: Session, hike: Hike, point: list[float], now: datetime
) -> list[float] | None:
    try:
        route = compiled_route(db, hike).index
    except ValueError:
        trail_point = None
    else:
        trail_point = nearest_trail_point(route, point, now)
    return project_to_land(point, now, trail_point=trail_point)


def _apply(
    db: Session,
    hike: Hike,
    row: OvernightStay,
    stay: Stay,
    dates: list[str],
    nearby_fixes: Sequence[Fix],
) -> None:
    longitude, latitude = stay.coordinates[:2]
    now = datetime.now(UTC)
    if (
        (row.latitude, row.longitude) != (latitude, longitude)
        or row.location_checked_at is None
        or (
            row.location_status == "unverified"
            and now - utc(row.location_checked_at) >= LOCATION_RETRY_INTERVAL
        )
    ):
        row.location_status = check_location(latitude, longitude, now)
        row.location_checked_at = now
    if row.location_status == "water":
        # Use only observed fixes from the same stationary cluster. POIs remain manual choices.
        for fix in nearby_fixes:
            point = fix.data.get("coordinates")
            if (
                fix.data.get("valid")
                and point is not None
                and distance(stay.coordinates, point) <= POLICY.drift_radius_metres
                and check_location(point[1], point[0], now) == "land"
            ):
                longitude, latitude = point[:2]
                row.location_status = "land"
                row.location_checked_at = now
                break
    if row.location_status == "water":
        projected = project_stay_to_land(db, hike, [longitude, latitude], now)
        if projected is not None:
            longitude, latitude = projected
            row.location_status = "land"
            row.location_checked_at = now
    row.longitude, row.latitude = longitude, latitude
    row.arrival_at = stay.arrival
    row.departure_at = stay.departure
    row.overnight_dates = dates
    row.provisional_date = stay.provisional.day.isoformat() if stay.provisional else None
    row.stationary_since = stay.provisional.arrival if stay.provisional else None
    refresh_accommodation(db, row, now)


def save_accommodation_lookup(
    db: Session, key: str, match: AccommodationMatch | None, now: datetime
) -> None:
    kind, name = match or DEFAULT
    statement = insert(OvernightLookup).values(
        key=key, checked_at=now, failed=match is None, accommodation_type=kind, name=name
    )
    # Concurrent workers may retry a failure, but a successful match wins.
    db.execute(
        statement.on_conflict_do_update(
            index_elements=[OvernightLookup.key],
            set_={
                "checked_at": statement.excluded.checked_at,
                "failed": statement.excluded.failed,
                "accommodation_type": statement.excluded.accommodation_type,
                "name": statement.excluded.name,
            },
            where=OvernightLookup.failed.is_(True),
        )
    )


def refresh_accommodation(db: Session, row: OvernightStay, now: datetime) -> None:
    if row.location_status != "land":
        row.enrichment_key = None
        row.accommodation_type, row.name = DEFAULT
        return

    key = location_key(row.longitude, row.latitude)
    if key == row.enrichment_key and row.provisional_date is None:
        return
    cached = db.get(OvernightLookup, key)
    if row.provisional_date and (cached is None or cached.failed):
        # A provisional marker can appear as soon as the first lookup succeeds.
        match = resolve_accommodation(row.latitude, row.longitude, int(now.timestamp() // 60))
        if match is not None:
            save_accommodation_lookup(db, key, match, now)
            cached = db.get(OvernightLookup, key, populate_existing=True)

    row.enrichment_key = key
    if cached is None or cached.failed:
        row.accommodation_type, row.name = DEFAULT
        return
    row.accommodation_type = (
        AccommodationType.FREE_SHELTER_OR_HUT
        if cached.accommodation_type == AccommodationType.PAID_SHELTER_OR_HUT
        else cached.accommodation_type
    )
    row.name = cached.name


def _extend_manual_stays(
    existing: list[OvernightStay], derived: Iterable[Candidate]
) -> Iterable[Candidate]:
    manual = [row for row in existing if row.manual and not row.deleted]
    by_date = {}
    for row in manual:
        row.overnight_dates = list(row.manual_dates or [])
        row.provisional_date = None
        row.stationary_since = None
        for day in row.overnight_dates:
            by_date[date.fromisoformat(day)] = row
    for candidate in derived:
        neighbors = (by_date.get(candidate.day - ONE_DAY), by_date.get(candidate.day + ONE_DAY))
        matching = [
            row
            for row in neighbors
            if row
            and distance([row.longitude, row.latitude], candidate.coordinates) <= STAY_RADIUS_METRES
        ]
        if not matching:
            yield candidate
            continue
        row = matching[0]
        day = candidate.day.isoformat()
        if candidate.provisional:
            row.provisional_date = day
            row.stationary_since = candidate.arrival
        else:
            row.overnight_dates = sorted([*row.overnight_dates, day])
        by_date[candidate.day] = row


def reconcile(
    db: Session, hike: Hike, fixes: Iterable[Fix], until: datetime, *, live: bool
) -> list[OvernightStay]:
    # The caller locks the hike before reading fixes and reconciling.
    existing = list(db.scalars(select(OvernightStay).where(OvernightStay.hike_id == hike.id)))
    protected = set().union(
        *(
            set(row.suppressed_dates)
            | (source_dates(row) if row.deleted else set(row.manual_dates or []))
            for row in existing
            if row.manual or row.deleted
        )
    )
    current = {
        day: row
        for row in existing
        if not row.manual and not row.deleted
        for day in source_dates(row)
    }
    ordered_fixes = tuple(fixes)
    candidates_to_reconcile = (
        candidate
        for candidate in candidates(ordered_fixes, until, ZoneInfo(hike.time_zone), live=live)
        if candidate.day.isoformat() not in protected
    )
    derived = group(_extend_manual_stays(existing, candidates_to_reconcile))
    retained: set[OvernightStay] = set()
    for stay in derived:
        dates = [day.isoformat() for day in stay.dates]
        matching = dates + ([stay.provisional.day.isoformat()] if stay.provisional else [])
        row = next(
            (current[day] for day in matching if day in current and current[day] not in retained),
            None,
        )
        if row is None:
            row = OvernightStay(hike_id=hike.id)
            db.add(row)
        window_end = min(stay.departure or until, until, stay.arrival + timedelta(minutes=30))
        start_index = bisect_right(ordered_fixes, stay.arrival, key=lambda fix: fix.recorded_at)
        end_index = bisect_right(ordered_fixes, window_end, key=lambda fix: fix.recorded_at)
        nearby = [
            fix for fix in ordered_fixes[start_index:end_index] if fix.recorded_at != stay.departure
        ]
        _apply(db, hike, row, stay, dates, nearby)
        retained.add(row)
    for row in set(current.values()) - retained:
        db.delete(row)
    if not live or any(row.night_count for row in retained):
        mark_recorded(hike, until)
    db.flush()
    return read_stays(db, hike.id)
