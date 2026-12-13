"""Validate overnight coordinates against mapped surface water."""

from datetime import UTC, datetime, timedelta
from functools import lru_cache
from math import atan2, cos, pi, radians, sin
from typing import Literal

from knut_vandrar_backend.maps.poi_tiles import is_water, tile_index
from knut_vandrar_backend.tracking.garmin import Fix
from knut_vandrar_backend.tracking.match import Route

type LocationStatus = Literal["land", "water", "unverified"]
LOCATION_RETRY_INTERVAL = timedelta(minutes=30)


@lru_cache(maxsize=2)
def _water_index(window: int) -> tuple[str, int] | None:
    try:
        return tile_index(datetime.now(UTC).date().toordinal())
    except (OSError, ValueError, IndexError, KeyError, TypeError):
        return None


@lru_cache(maxsize=1024)
def _check(latitude: float, longitude: float, window: int) -> LocationStatus:
    index = _water_index(window)
    if index is None:
        return "unverified"

    try:
        template, zoom = index

        if is_water(template, zoom, latitude, longitude):
            return "water"

        return "land"
    except (OSError, ValueError, IndexError, KeyError, TypeError):
        return "unverified"


def check_location(latitude: float, longitude: float, now: datetime) -> LocationStatus:
    return _check(
        latitude, longitude, int(now.timestamp() // LOCATION_RETRY_INTERVAL.total_seconds())
    )


SHORE_SEARCH_METRES = 250
SHORE_PADDING_METRES = 8
TRAIL_PREFERENCE_METRES = 12
SHORE_STEP_METRES = 5
SHORE_BEARINGS = 24


def project_to_land(
    point: list[float], now: datetime, *, trail_point: list[float] | None = None
) -> list[float] | None:
    """Find a nearby shoreline, allowing a small detour toward the trail."""
    longitude, latitude = point[:2]
    latitude_scale = 111_195
    longitude_scale = latitude_scale * cos(radians(latitude))
    if abs(latitude) > 85.05112878:
        return None

    heading = 0.0
    if trail_point is not None:
        delta_lon = (trail_point[0] - longitude + 180) % 360 - 180
        heading = atan2((trail_point[1] - latitude) * latitude_scale, delta_lon * longitude_scale)

    def position(angle: float, metres: float) -> list[float]:
        return [
            (longitude + cos(angle) * metres / longitude_scale + 180) % 360 - 180,
            latitude + sin(angle) * metres / latitude_scale,
        ]

    def status(candidate: list[float]) -> LocationStatus:
        return check_location(candidate[1], candidate[0], now)

    # Search outward so a much farther shore cannot win just because it faces the trail.
    first_distance = None
    choices: list[tuple[float, float, list[float]]] = []
    bearings = [heading + index * 2 * pi / SHORE_BEARINGS for index in range(SHORE_BEARINGS)]
    remaining = set(range(SHORE_BEARINGS))
    for metres in range(SHORE_STEP_METRES, SHORE_SEARCH_METRES + 1, SHORE_STEP_METRES):
        if (
            first_distance is not None
            and metres > first_distance + TRAIL_PREFERENCE_METRES + SHORE_STEP_METRES
        ):
            break

        for index in sorted(remaining):
            angle = bearings[index]
            if status(position(angle, metres)) != "land":
                continue

            lower, upper = float(metres - SHORE_STEP_METRES), float(metres)
            for _ in range(5):
                midpoint = (lower + upper) / 2
                if status(position(angle, midpoint)) == "land":
                    upper = midpoint
                else:
                    lower = midpoint

            padded = position(angle, upper + SHORE_PADDING_METRES)
            if (
                status(position(angle, upper + SHORE_PADDING_METRES / 2)) != "land"
                or status(padded) != "land"
            ):
                continue

            remaining.remove(index)

            if first_distance is None:
                first_distance = upper
            else:
                first_distance = min(first_distance, upper)

            choices.append((upper, min(index, SHORE_BEARINGS - index), padded))
    if first_distance is None:
        return None
    if trail_point is None:
        return min(choices)[2]

    return min(
        (choice for choice in choices if choice[0] <= first_distance + TRAIL_PREFERENCE_METRES),
        key=lambda choice: (choice[1], choice[0]),
    )[2]


def project_toward_route(
    point: list[float], now: datetime, route: Route | None
) -> list[float] | None:
    if route is not None:
        trail_point = _nearest_trail_point(route, point, now)
    else:
        trail_point = None

    return project_to_land(point, now, trail_point=trail_point)


def _nearest_trail_point(route: Route, point: list[float], now: datetime) -> list[float] | None:
    fix = Fix("overnight", now, None, {})
    nearest = min(
        route.candidates(fix, point, max_offset=2 * SHORE_SEARCH_METRES),
        key=lambda candidate: candidate.offset,
        default=None,
    )

    if nearest and nearest.offset > 1:
        return nearest.coordinates

    return None
