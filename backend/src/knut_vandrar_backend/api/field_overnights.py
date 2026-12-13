"""Individual field attention and writes over grouped overnight records."""

from datetime import UTC, date, datetime
from hashlib import sha256
from typing import Literal
from uuid import UUID, uuid4

from fastapi import HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.schemas.overnight import OvernightPoiRead
from knut_vandrar_backend.hikes.lifecycle import hike_zone
from knut_vandrar_backend.models.enums import AccommodationType
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.overnight import NightEvidence, OvernightStay
from knut_vandrar_backend.overnights.location import check_location
from knut_vandrar_backend.overnights.poi import nearby_pois
from knut_vandrar_backend.overnights.service import night_evidence, read_stays, source_dates
from knut_vandrar_backend.tracking.garmin import utc


class FieldNight(BaseModel):
    id: UUID
    revision: str
    number: int | None
    date: date
    confirmed: bool
    attention: bool
    ongoing: bool
    arrival_at: datetime | None
    departure_at: datetime | None
    accommodation_type: AccommodationType
    name: str | None
    has_detection_location: bool


class FieldPoi(OvernightPoiRead):
    automatic: bool


class SnapToPoi(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class FieldNightReview(BaseModel):
    revision: str
    name: str | None = Field(default=None, max_length=300)
    accommodation_type: AccommodationType
    snap: SnapToPoi | None = None


type StoredNight = tuple[FieldNight, OvernightStay, NightEvidence]


def _timestamp(
    evidence: NightEvidence, field: Literal["arrival", "departure"], stored: datetime | None
) -> datetime | None:
    if field in evidence:
        value = evidence[field]

        if value:
            return datetime.fromisoformat(value)

        return None

    if stored is not None:
        return utc(stored)

    return None


def _revision(row: OvernightStay, day: str, evidence: NightEvidence) -> str:
    values = (
        day,
        row.name,
        row.accommodation_type,
        row.longitude,
        row.latitude,
        _timestamp(evidence, "arrival", row.arrival_at),
    )

    return sha256(repr(values).encode()).hexdigest()


def field_nights(db: Session, hike: Hike, *, write: bool = False) -> list[StoredNight]:
    zone = hike_zone(hike)
    if zone is None:
        return []

    start_day = None
    if hike.actual_start_at is not None:
        start_day = utc(hike.actual_start_at).astimezone(zone).date()

    nights: list[StoredNight] = []
    for row in read_stays(db, hike.id, for_update=write):
        for day in sorted(source_dates(row)):
            night_date = date.fromisoformat(day)
            evidence = night_evidence(row, day)
            confirmed = day != row.provisional_date

            if not confirmed:
                arrival = row.stationary_since
            else:
                arrival = row.arrival_at

            if confirmed:
                departure = _timestamp(evidence, "departure", row.departure_at)
            else:
                departure = None

            ongoing = not confirmed or (departure is None and "departure" in evidence)
            automatic = not row.manual or day not in (row.manual_dates or [])

            number = None
            if start_day is not None and night_date >= start_day:
                number = (night_date - start_day).days + 1

            nights.append(
                (
                    FieldNight(
                        id=UUID(evidence["id"]),
                        revision=_revision(row, day, evidence),
                        number=number,
                        date=night_date,
                        confirmed=confirmed,
                        attention=automatic and not evidence.get("reviewed_at"),
                        ongoing=ongoing,
                        arrival_at=_timestamp(evidence, "arrival", arrival),
                        departure_at=departure,
                        accommodation_type=AccommodationType(row.accommodation_type),
                        name=row.name,
                        has_detection_location=bool(evidence.get("detected")),
                    ),
                    row,
                    evidence,
                )
            )

    nights.sort(
        key=lambda entry: (
            entry[0].date,
            entry[0].arrival_at or datetime.min.replace(tzinfo=UTC),
            entry[0].id,
        )
    )

    return nights


def _find_night(db: Session, hike: Hike, night_id: UUID, *, write: bool = False) -> StoredNight:
    item = next(
        (entry for entry in field_nights(db, hike, write=write) if entry[0].id == night_id), None
    )
    if item is None or not item[0].attention:
        raise HTTPException(
            409,
            "This overnight stay no longer needs field review. Check the standard editor for the saved record.",
        )

    return item


def _nearby(evidence: NightEvidence) -> list[FieldPoi]:
    if not (origin := evidence.get("detected")):
        return []

    now = datetime.now(UTC)
    try:
        candidates = nearby_pois(origin[1], origin[0])
    except (OSError, ValueError, TypeError, IndexError, KeyError) as exc:
        raise HTTPException(503, "Nearby accommodation data is unavailable. Try again.") from exc

    return [
        FieldPoi(
            latitude=poi.latitude,
            longitude=poi.longitude,
            accommodation_type=poi.accommodation_type,
            name=poi.name,
            distance_metres=poi.distance_metres,
            location_status=check_location(poi.latitude, poi.longitude, now),
            automatic=poi.automatic,
        )
        for poi in candidates
    ]


def nearby_accommodation(db: Session, hike: Hike, night_id: UUID) -> list[FieldPoi]:
    _, _, evidence = _find_night(db, hike, night_id)

    return _nearby(evidence)


def _night_for_write(db: Session, hike: Hike, night_id: UUID, revision: str) -> StoredNight:
    night, row, evidence = _find_night(db, hike, night_id, write=True)
    if revision != night.revision:
        raise HTTPException(
            409, "The saved overnight details changed. Review the current values before retrying."
        )

    return night, row, evidence


def _split_night(db: Session, row: OvernightStay, day: str, remaining: set[str]) -> OvernightStay:
    row.overnight_dates = [value for value in row.overnight_dates if value != day]
    if row.provisional_date == day:
        row.provisional_date = None
        row.stationary_since = None

    row.field_nights = {key: value for key, value in (row.field_nights or {}).items() if key != day}
    row.arrival_at = _timestamp(row.field_nights.get(min(remaining), {}), "arrival", row.arrival_at)
    row.departure_at = _timestamp(
        row.field_nights.get(max(remaining), {}), "departure", row.departure_at
    )
    separated = OvernightStay(
        id=uuid4(),
        hike_id=row.hike_id,
        latitude=row.latitude,
        longitude=row.longitude,
        location_status=row.location_status,
        location_checked_at=row.location_checked_at,
        accommodation_type=row.accommodation_type,
        name=row.name,
    )
    db.add(separated)

    return separated


def reject_night(db: Session, hike: Hike, night_id: UUID, revision: str) -> None:
    night, row, evidence = _night_for_write(db, hike, night_id, revision)
    day = night.date.isoformat()
    remaining = source_dates(row) - {day}
    if remaining:
        row = _split_night(db, row, day, remaining)

    row.arrival_at, row.departure_at = night.arrival_at, night.departure_at
    row.overnight_dates = [day]
    row.provisional_date = None
    row.stationary_since = None
    row.field_nights = {day: {**evidence, "rejected": True}}
    row.enrichment_key = None
    row.deleted = True


def review_night(db: Session, hike: Hike, night_id: UUID, body: FieldNightReview) -> None:
    night, row, evidence = _night_for_write(db, hike, night_id, body.revision)
    now = datetime.now(UTC)
    day = night.date.isoformat()

    if body.name:
        name = body.name.strip() or None
    else:
        name = None

    poi = None
    if body.snap:
        poi = next(
            (
                poi
                for poi in _nearby(evidence)
                if (poi.latitude, poi.longitude) == (body.snap.latitude, body.snap.longitude)
            ),
            None,
        )
        if poi is None:
            raise HTTPException(422, "Choose an accommodation from the current nearby results.")
        if poi.location_status == "water":
            raise HTTPException(422, "Select overnight coordinates on land.")

    reviewed: NightEvidence = {**evidence, "reviewed_at": now.isoformat()}
    changed = (row.name, row.accommodation_type) != (
        name,
        body.accommodation_type,
    ) or poi is not None
    remaining = source_dates(row) - {day}
    if night.confirmed and not changed:
        row.field_nights = {**(row.field_nights or {}), day: reviewed}

        return

    if remaining:
        # Only split a grouped stay when this night must keep its own accommodation or confirmation.
        row = _split_night(db, row, day, remaining)
    if poi is not None:
        row.latitude, row.longitude = poi.latitude, poi.longitude
        row.location_checked_at, row.location_status = now, poi.location_status
    if night.arrival_at:
        reviewed.setdefault("arrival", night.arrival_at.isoformat())

    reviewed["follow_departure"] = True
    row.name = name
    row.accommodation_type = body.accommodation_type
    row.arrival_at, row.departure_at = night.arrival_at, night.departure_at
    row.overnight_dates = row.manual_dates = [day]
    row.manual = True
    row.provisional_date = None
    row.stationary_since = None
    row.enrichment_key = None
    row.field_nights = {day: reviewed}
