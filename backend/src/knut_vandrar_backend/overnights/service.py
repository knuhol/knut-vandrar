"""Reconcile automatic candidates with persistent accommodation records."""

from bisect import bisect_right
from collections.abc import Iterable, Sequence
from datetime import UTC, date, datetime, timedelta
from hashlib import md5
from uuid import UUID, uuid4, uuid5

from sqlalchemy import and_, exists, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from knut_vandrar_backend.hikes.automation import reconcile_group
from knut_vandrar_backend.hikes.lifecycle import hike_zone
from knut_vandrar_backend.maps.geometry import distance
from knut_vandrar_backend.models.enums import AccommodationType
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.overnight import NightEvidence, OvernightLookup, OvernightStay
from knut_vandrar_backend.overnights.detect import (
    ONE_DAY,
    POLICY,
    STAY_RADIUS_METRES,
    Candidate,
    Stay,
    candidates,
    group,
    observed_departures,
)
from knut_vandrar_backend.overnights.location import (
    LOCATION_RETRY_INTERVAL,
    check_location,
    project_toward_route,
)
from knut_vandrar_backend.overnights.poi import (
    DEFAULT,
    AccommodationMatch,
    accommodation_cache_prefix,
    resolve_accommodation,
)
from knut_vandrar_backend.tracking.garmin import Fix, utc
from knut_vandrar_backend.tracking.routes import compiled_route

ACCOMMODATION_LOOKUP_BACKOFF = timedelta(minutes=30)


def read_stays(
    db: Session, hike_id: UUID, *, verified_only: bool = False, for_update: bool = False
) -> list[OvernightStay]:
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
                    OvernightLookup.accommodation_type == AccommodationType.RENTAL_WILDERNESS_HUT,
                    OvernightStay.accommodation_type == AccommodationType.SHELTER,
                ),
            ),
        )
        query = query.where(
            OvernightStay.location_status == "land",
            or_(OvernightStay.provisional_date.is_(None), OvernightStay.manual.is_(True), matched),
        )
    if for_update:
        query = query.with_for_update()

    rows = db.scalars(query)
    if verified_only:
        # Keep retrospective anchors available to the editor for future reconciliation.
        return [row for row in rows if not row.retrospective_dates or source_dates(row)]

    return list(rows)


def source_dates(row: OvernightStay) -> set[str]:
    dates = set(row.overnight_dates)
    if row.provisional_date:
        dates.add(row.provisional_date)

    return dates


def night_evidence(row: OvernightStay, day: str) -> NightEvidence:
    # Existing rows have no reliable original GPS anchor or review decision.
    return {"id": str(uuid5(row.id, day)), **(row.field_nights or {}).get(day, {})}


def reviewed_nights(row: OvernightStay) -> set[str]:
    return {
        day for day, evidence in (row.field_nights or {}).items() if evidence.get("reviewed_at")
    }


def capture_night(evidence: NightEvidence, candidate: Candidate) -> NightEvidence:
    arrival = candidate.arrival.isoformat()
    departure = None
    if candidate.departure:
        departure = candidate.departure.isoformat()

    captured: NightEvidence = {
        **evidence,
        "detected": evidence.get("detected", candidate.coordinates[:2]),
        "detected_arrival": evidence.get("detected_arrival", arrival),
        "arrival": arrival,
        "departure": departure,
    }
    if candidate.requested:
        captured["requested"] = True

    return captured


def overlaps_night(row: OvernightStay, day: str, candidate: Candidate) -> bool:
    evidence = night_evidence(row, day)
    if evidence.get("detected_arrival") == candidate.arrival.isoformat():
        return True

    origin = evidence.get("detected", [row.longitude, row.latitude])
    if distance(origin, candidate.coordinates) > STAY_RADIUS_METRES:
        return False

    if row.arrival_at:
        arrival = utc(row.arrival_at)
    else:
        arrival = None

    if row.departure_at:
        departure = utc(row.departure_at)
    else:
        departure = None
    if stamp := evidence.get("arrival"):
        arrival = datetime.fromisoformat(stamp)
    if stamp := evidence.get("departure"):
        departure = datetime.fromisoformat(stamp)

    return not (
        (departure and departure <= candidate.arrival)
        or (arrival and candidate.departure and candidate.departure <= arrival)
    )


def location_key(longitude: float, latitude: float) -> str:
    coordinates = f"{longitude!r},{latitude!r}".encode()

    return accommodation_cache_prefix() + md5(coordinates, usedforsecurity=False).hexdigest()


def project_stay_to_land(
    db: Session, hike: Hike, point: list[float], now: datetime
) -> list[float] | None:
    try:
        route = compiled_route(db, hike).index
    except ValueError:
        route = None

    return project_toward_route(point, now, route)


def _apply(
    db: Session,
    hike: Hike,
    row: OvernightStay,
    stay: Stay,
    dates: list[str],
    nearby_fixes: Sequence[Fix],
) -> None:
    row.arrival_at = stay.arrival
    row.departure_at = stay.departure
    row.overnight_dates = dates

    if stay.provisional:
        row.provisional_date = stay.provisional.day.isoformat()
    else:
        row.provisional_date = None

    if stay.provisional:
        row.stationary_since = stay.provisional.arrival
    else:
        row.stationary_since = None
    if reviewed_nights(row):
        return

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


def reconcile_stay_accommodation(db: Session, row: OvernightStay, now: datetime) -> None:
    """Apply the retrospective group with the same durable POI cache used by Field."""
    row.enrichment_key = None
    alternatives: dict[str, AccommodationMatch] = {"tent": DEFAULT}
    if row.latitude is not None and row.longitude is not None:
        row.location_status = check_location(row.latitude, row.longitude, now)
        row.location_checked_at = now
        if row.location_status == "land":
            key = location_key(row.longitude, row.latitude)
            row.enrichment_key = key
            cached = db.get(OvernightLookup, key)
            if cached is None or (
                cached.failed and now - utc(cached.checked_at) >= ACCOMMODATION_LOOKUP_BACKOFF
            ):
                match = resolve_accommodation(
                    row.latitude, row.longitude, int(now.timestamp() // 60)
                )
                save_accommodation_lookup(db, key, match, now)
                cached = db.get(OvernightLookup, key, populate_existing=True)

            match = accommodation_match(cached)
            if match is not None and match != DEFAULT:
                alternatives["osm"] = match

    reconcile_group(row, "accommodation", alternatives)


def accommodation_match(cached: OvernightLookup | None) -> AccommodationMatch | None:
    if cached is None or cached.failed:
        return None

    kind = AccommodationType(cached.accommodation_type)
    if kind == AccommodationType.RENTAL_WILDERNESS_HUT:
        kind = AccommodationType.SHELTER

    return kind, cached.name


def refresh_accommodation(db: Session, row: OvernightStay, now: datetime) -> None:
    if reviewed_nights(row):
        return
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
    row.accommodation_type, row.name = accommodation_match(cached) or DEFAULT


def _extend_manual_stays(
    existing: list[OvernightStay], derived: Iterable[Candidate], *, preserve_unmatched: bool
) -> Iterable[Candidate]:
    manual = [row for row in existing if row.manual and not row.deleted]
    by_date = {}
    for row in manual:
        if not preserve_unmatched:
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
            row.overnight_dates = sorted({*row.overnight_dates, day})
            if row.provisional_date == day:
                row.provisional_date = None
                row.stationary_since = None

        row.field_nights = {
            **(row.field_nights or {}),
            day: capture_night(night_evidence(row, day), candidate),
        }
        by_date[candidate.day] = row


def reconcile(
    db: Session,
    hike: Hike,
    fixes: Iterable[Fix],
    until: datetime,
    *,
    live: bool,
    preserve_unmatched: bool = False,
    field_boundaries: bool = False,
    detect_now: bool = False,
) -> list[OvernightStay]:
    # The caller locks the hike before reading fixes and reconciling.
    existing = list(
        db.scalars(
            select(OvernightStay)
            .where(OvernightStay.hike_id == hike.id)
            .order_by(OvernightStay.id)
            .with_for_update()
        )
    )
    zone = hike_zone(hike)
    if zone is None:
        return existing

    field_confirmed = {
        row: {
            day: evidence
            for day, evidence in (row.field_nights or {}).items()
            if evidence.get("follow_departure")
        }
        for row in existing
        if row.manual and not row.deleted
    }
    field_confirmed = {row: nights for row, nights in field_confirmed.items() if nights}
    field_rejected = {
        row: {day for day, evidence in (row.field_nights or {}).items() if evidence.get("rejected")}
        for row in existing
        if row.deleted
    }

    protected: set[str] = set()
    for protected_stay in existing:
        if protected_stay.deleted:
            protected.update(source_dates(protected_stay) - field_rejected[protected_stay])
        elif protected_stay.manual and protected_stay not in field_confirmed:
            protected.update(protected_stay.manual_dates or [])
        else:
            continue

        protected.update(protected_stay.suppressed_dates)

    current: dict[str, list[OvernightStay]] = {}
    rejected_by_date: dict[str, list[OvernightStay]] = {}
    for existing_row in existing:
        if existing_row.deleted:
            for day in field_rejected[existing_row]:
                rejected_by_date.setdefault(day, []).append(existing_row)
        elif not existing_row.manual:
            for day in source_dates(existing_row):
                current.setdefault(day, []).append(existing_row)

    ordered_fixes = tuple(fixes)
    requested_arrivals = {
        datetime.fromisoformat(evidence["detected_arrival"])
        for row in existing
        if row.provisional_date and not row.deleted
        if (evidence := night_evidence(row, row.provisional_date)).get("requested")
        and evidence.get("detected_arrival")
    }
    if field_confirmed:
        departures = observed_departures(ordered_fixes, until)
        for confirmed_row, nights in field_confirmed.items():
            for day, evidence in nights.items():
                if detected := evidence.get("detected_arrival"):
                    departure = departures.get(datetime.fromisoformat(detected))
                    if departure is not None:
                        confirmed_row.departure_at = departure
                        confirmed_row.field_nights = {
                            **(confirmed_row.field_nights or {}),
                            day: {**evidence, "departure": departure.isoformat()},
                        }

    def unclaimed_candidates() -> Iterable[Candidate]:
        for candidate in candidates(
            ordered_fixes,
            until,
            zone,
            live=live,
            field_boundaries=field_boundaries,
            detect_now=detect_now,
            requested_arrivals=requested_arrivals,
        ):
            day = candidate.day.isoformat()
            if day in protected or any(
                overlaps_night(row, day, candidate) for row in rejected_by_date.get(day, ())
            ):
                continue

            owner = next(
                (
                    saved
                    for saved, nights in field_confirmed.items()
                    if day in nights and overlaps_night(saved, day, candidate)
                ),
                None,
            )
            if owner is None:
                yield candidate
            elif candidate.departure is not None:
                owner.departure_at = candidate.departure
                owner.field_nights = {
                    **(owner.field_nights or {}),
                    day: {
                        **night_evidence(owner, day),
                        "departure": candidate.departure.isoformat(),
                    },
                }

    derived = group(
        _extend_manual_stays(
            [row for row in existing if row not in field_confirmed],
            unclaimed_candidates(),
            preserve_unmatched=preserve_unmatched,
        )
    )
    retained: set[OvernightStay] = set()
    used_evidence: set[str] = set()
    for stay in derived:
        dates = [day.isoformat() for day in stay.dates]
        matching = {
            day: sorted(
                (prior for prior in current.get(day, []) if overlaps_night(prior, day, candidate)),
                key=lambda row: (
                    night_evidence(row, day).get("detected_arrival")
                    != candidate.arrival.isoformat(),
                    distance([row.longitude, row.latitude], candidate.coordinates),
                ),
            )
            for day, candidate in stay.nights.items()
        }
        row = next(
            (prior for rows in matching.values() for prior in rows if prior not in retained), None
        )
        if row is None:
            row = OvernightStay(id=uuid4(), hike_id=hike.id)
            db.add(row)

        previous = row.field_nights or {}
        protected_reviews = reviewed_nights(row)

        if preserve_unmatched:
            evidence_by_day = dict(previous)
        else:
            evidence_by_day = {day: previous[day] for day in protected_reviews}

        saved_provisional = row.provisional_date
        saved_stationary = row.stationary_since
        saved_departure = row.departure_at

        if preserve_unmatched:
            keep_dates = set(row.overnight_dates or [])
        else:
            keep_dates = protected_reviews

        dates = sorted(set(dates) | keep_dates)
        for day, candidate in stay.nights.items():
            evidence = next(
                (
                    source
                    for prior in matching[day]
                    if (source := night_evidence(prior, day))["id"] not in used_evidence
                ),
                night_evidence(row, day),
            )
            used_evidence.add(evidence["id"])
            evidence_by_day[day] = capture_night(evidence, candidate)

        window_end = min(stay.departure or until, until, stay.arrival + timedelta(minutes=30))
        start_index = bisect_right(ordered_fixes, stay.arrival, key=lambda fix: fix.recorded_at)
        end_index = bisect_right(ordered_fixes, window_end, key=lambda fix: fix.recorded_at)
        nearby = [
            fix for fix in ordered_fixes[start_index:end_index] if fix.recorded_at != stay.departure
        ]
        _apply(db, hike, row, stay, dates, nearby)
        if preserve_unmatched:
            if saved_provisional and saved_provisional not in dates and not row.provisional_date:
                row.provisional_date = saved_provisional
                row.stationary_since = saved_stationary
            if row.departure_at is None:
                row.departure_at = saved_departure

        row.field_nights = evidence_by_day
        retained.add(row)
    if not preserve_unmatched:
        for row in {row for rows in current.values() for row in rows} - retained:
            remaining = {
                day
                for day in reviewed_nights(row)
                if night_evidence(row, day)["id"] not in used_evidence
            }
            if remaining:
                row.overnight_dates = sorted(remaining)
                row.provisional_date = None
                row.stationary_since = None
            else:
                db.delete(row)

    db.flush()

    return read_stays(db, hike.id)
