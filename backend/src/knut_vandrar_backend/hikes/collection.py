"""Lifecycle-specific facts used by the public hike collection."""

from datetime import datetime, timedelta
from math import ceil
from typing import Literal
from zoneinfo import ZoneInfoNotFoundError

from knut_vandrar_backend.hikes.lifecycle import TERMINAL, hike_zone, instant
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.overnights.detect import next_confirmation_boundary

HikeCategory = Literal["long_distance", "multi_day", "day"]


def collection_period(hike: Hike) -> tuple[datetime | None, datetime | None]:
    if hike.status in TERMINAL:
        start, end = hike.actual_start_at, hike.actual_end_at
    else:
        start, end = hike.planned_start_at, hike.planned_end_at
    return instant(start) if start else None, instant(end) if end else None


def collection_distance(hike: Hike) -> float | None:
    distance = (hike.automation or {}).get("distance", {})
    source = distance.get("source")
    if hike.status in TERMINAL and source == "planned":
        return None
    if hike.status not in TERMINAL and source not in {None, "manual", "planned"}:
        planned = distance.get("alternatives", {}).get("planned")
        return float(planned[0]) if planned else None
    return float(hike.distance_km) if hike.distance_km is not None else None


def collection_duration(start: datetime | None, end: datetime | None) -> timedelta | None:
    return end - start if start is not None and end is not None and end > start else None


def collection_overnights(
    hike: Hike, start: datetime | None, end: datetime | None, *, confirmed_stay: bool
) -> bool | None:
    if hike.status in TERMINAL and confirmed_stay:
        return True
    if collection_duration(start, end) is None or start is None or end is None:
        return None
    try:
        zone = hike_zone(hike)
    except ZoneInfoNotFoundError:
        return None
    if zone is None:
        return None
    crosses_night = next_confirmation_boundary(start, zone)[1] <= end
    if not crosses_night:
        return False
    # The planned window describes an intended overnight. Actual windows alone
    # cannot distinguish an overnight stay from hiking through the night.
    return True if hike.status not in TERMINAL else None


def experience_category(
    distance: float | None, elapsed: timedelta | None, overnight: bool | None
) -> HikeCategory | None:
    if (distance is not None and distance > 100) or (
        elapsed is not None and elapsed > timedelta(days=5)
    ):
        return "long_distance"
    if distance is None or elapsed is None or overnight is None:
        return None
    return "multi_day" if overnight else "day"


def collection_minutes(elapsed: timedelta | None) -> int | None:
    return ceil(elapsed.total_seconds() / 60) if elapsed is not None else None


def collection_endpoint(hike: Hike, *, start: bool) -> list[float] | None:
    if not start and hike.status == HikeStatus.ABORTED:
        latitude, longitude = hike.stop_latitude, hike.stop_longitude
    else:
        endpoint = "start" if start else "end"
        latitude = hike.start_latitude if start else hike.end_latitude
        longitude = hike.start_longitude if start else hike.end_longitude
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
