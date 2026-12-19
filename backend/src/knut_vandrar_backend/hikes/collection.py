"""Lifecycle-specific facts used by the public hike collection."""

from datetime import datetime, timedelta
from math import ceil
from typing import Literal

from sqlalchemy import and_, case, extract, func, or_, select
from sqlalchemy.orm import Session
from sqlalchemy.sql.elements import ColumnElement

from knut_vandrar_backend.hikes.collection_time import (
    CrossesConfirmation,
    crosses_confirmation,
    postgres_crosses_confirmation,
)
from knut_vandrar_backend.hikes.lifecycle import TERMINAL, optional_instant
from knut_vandrar_backend.hikes.time_zones import IANA_ZONE_NAMES
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.overnight import OvernightStay

HikeCategory = Literal["long_distance", "multi_day", "day"]
HikeCategoryFilter = Literal[HikeCategory, "unknown"]
LONG_DISTANCE_KM = 100
LONG_DURATION = timedelta(days=5)


def collection_period(hike: Hike) -> tuple[datetime | None, datetime | None]:
    if hike.status in TERMINAL:
        start, end = hike.actual_start_at, hike.actual_end_at
    else:
        start, end = hike.planned_start_at, hike.planned_end_at

    return optional_instant(start), optional_instant(end)


def collection_distance(hike: Hike) -> float | None:
    """Use planned alternatives before completion and reject a plan as evidence of actual distance."""
    distance = (hike.automation or {}).get("distance", {})
    source = distance.get("source")
    if hike.status in TERMINAL and source == "planned":
        return None
    if hike.status not in TERMINAL and source not in {None, "manual", "planned"}:
        planned = distance.get("alternatives", {}).get("planned")

        if planned and planned[0] is not None:
            return float(planned[0])

        return None

    if hike.distance_km is not None:
        return float(hike.distance_km)

    return None


def collection_duration(start: datetime | None, end: datetime | None) -> timedelta | None:
    if start is not None and end is not None and end > start:
        return end - start

    return None


def collection_overnights(
    hike: Hike,
    start: datetime | None,
    end: datetime | None,
    *,
    confirmed_stay: bool,
    zone_names: frozenset[str] = IANA_ZONE_NAMES,
) -> bool | None:
    if hike.status in TERMINAL and confirmed_stay:
        return True
    if collection_duration(start, end) is None or start is None or end is None:
        return None

    crosses_night = crosses_confirmation(start, end, hike.time_zone, zone_names)
    if crosses_night is None:
        return None
    if not crosses_night:
        return False
    # The planned window describes an intended overnight. Actual windows alone
    # cannot distinguish an overnight stay from hiking through the night.
    if hike.status not in TERMINAL:
        return True

    return None


def experience_category(
    distance: float | None, elapsed: timedelta | None, overnight: bool | None
) -> HikeCategory | None:
    far_enough = distance is not None and distance > LONG_DISTANCE_KM
    long_enough = elapsed is not None and elapsed > LONG_DURATION
    if far_enough or long_enough:
        return "long_distance"
    if distance is None or elapsed is None or elapsed <= timedelta(0) or overnight is None:
        return None

    if overnight:
        return "multi_day"

    return "day"


def collection_category(
    hike: Hike,
    start: datetime | None,
    end: datetime | None,
    *,
    confirmed_stay: bool,
    zone_names: frozenset[str],
) -> HikeCategory | None:
    overnight = collection_overnights(
        hike, start, end, confirmed_stay=confirmed_stay, zone_names=zone_names
    )
    return experience_category(
        collection_distance(hike), collection_duration(start, end), overnight
    )


def confirmed_stay_condition() -> ColumnElement[bool]:
    return (
        select(OvernightStay.id)
        .where(
            OvernightStay.hike_id == Hike.id,
            OvernightStay.deleted.is_(False),
            func.json_array_length(OvernightStay.overnight_dates) > 0,
        )
        .correlate(Hike)
        .exists()
    )


def category_condition(category: HikeCategoryFilter, db: Session) -> ColumnElement[bool]:
    """Filter the same collection facts in SQL before counting or slicing the listing."""
    dialect = db.get_bind().dialect.name
    terminal = Hike.status.in_(TERMINAL)
    start = case((terminal, Hike.actual_start_at), else_=Hike.planned_start_at)
    end = case((terminal, Hike.actual_end_at), else_=Hike.planned_end_at)
    evidence = Hike.automation["distance"]
    source = evidence["source"].as_string()
    planned = evidence["alternatives"]["planned"][0].as_float()
    distance = case(
        (and_(terminal, source == "planned"), None),
        (and_(~terminal, source.not_in(("manual", "planned"))), planned),
        else_=Hike.distance_km,
    )

    elapsed: ColumnElement[int] | ColumnElement[float]
    if dialect == "sqlite":
        elapsed = func.elapsed_seconds(start, end)
    else:
        elapsed = extract("epoch", end - start)

    long_distance = or_(distance > LONG_DISTANCE_KM, elapsed > LONG_DURATION.total_seconds())
    if category == "long_distance":
        return long_distance
    if dialect == "postgresql":
        crossed = postgres_crosses_confirmation(db, start, end, Hike.time_zone)
    else:
        crossed = CrossesConfirmation(start, end, Hike.time_zone)

    # A missing or invalid window is neutral even with a confirmed stay.
    classified = case(
        (long_distance, "long_distance"),
        (or_(distance.is_(None), elapsed.is_(None), elapsed <= 0), None),
        (and_(terminal, confirmed_stay_condition()), "multi_day"),
        else_=case({True: case((~terminal, "multi_day")), False: "day"}, value=crossed),
    )

    if category == "unknown":
        return classified.is_(None)

    return classified == category


def collection_minutes(elapsed: timedelta | None) -> int | None:
    if elapsed is not None:
        return ceil(elapsed.total_seconds() / 60)

    return None


def collection_endpoint(hike: Hike, *, start: bool) -> list[float] | None:
    """Return longitude first, preferring the stopping position for an aborted hike."""
    if not start and hike.status == HikeStatus.ABORTED:
        latitude, longitude = hike.stop_latitude, hike.stop_longitude
    else:
        if start:
            endpoint = "start"
            latitude, longitude = hike.start_latitude, hike.start_longitude
        else:
            endpoint = "end"
            latitude, longitude = hike.end_latitude, hike.end_longitude

        evidence = (hike.automation or {}).get(f"{endpoint}_coordinates", {})
        source = evidence.get("source")
        alternatives = evidence.get("alternatives", {})
        if hike.status != HikeStatus.PLANNED and source == "planned":
            actual = next(
                (
                    alternatives[key]
                    for key in ("recorded", "live", "mapshare")
                    if key in alternatives
                ),
                None,
            )
            if actual:
                latitude, longitude = actual
        elif hike.status == HikeStatus.PLANNED and source not in {None, "manual", "planned"}:
            planned = alternatives.get("planned")
            if planned:
                latitude, longitude = planned
    if latitude is None or longitude is None:
        return None

    return [float(longitude), float(latitude)]
