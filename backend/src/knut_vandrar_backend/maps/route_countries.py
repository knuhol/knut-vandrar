"""Classify observed route points using local Natural Earth country boundaries."""

import gzip
import json
from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from functools import cached_property, lru_cache
from importlib.resources import files
from math import cos, floor, isfinite, radians

type Point = tuple[float, float]
type Edge = tuple[Point, Point]
# Ignore positions within roughly 650 metres of a generalised boundary.
BORDER_BUFFER = 0.006


@dataclass
class Ring:
    points: list[Point]

    @cached_property
    def bounds(self) -> tuple[float, float, float, float]:
        xs, ys = zip(*self.points, strict=True)

        return min(xs), min(ys), max(xs), max(ys)

    @cached_property
    def edges(self) -> dict[int, list[Edge]]:
        bands: dict[int, list[Edge]] = defaultdict(list)
        for first, last in zip(self.points, self.points[1:] + self.points[:1], strict=True):
            lower = floor(min(first[1], last[1]) - BORDER_BUFFER)
            upper = floor(max(first[1], last[1]) + BORDER_BUFFER)
            for band in range(lower, upper + 1):
                bands[band].append((first, last))

        return bands

    def classify(self, x: float, y: float, longitude_scale: float) -> tuple[bool, bool]:
        west, south, east, north = self.bounds
        longitude_buffer = BORDER_BUFFER / longitude_scale
        if not (
            west - longitude_buffer <= x <= east + longitude_buffer
            and south - BORDER_BUFFER <= y <= north + BORDER_BUFFER
        ):
            return False, False

        inside = False
        for (ax, ay), (bx, by) in self.edges.get(floor(y), ()):
            if (ay > y) != (by > y):
                crossing = ax + (bx - ax) * (y - ay) / (by - ay)
                if x < crossing:
                    inside = not inside

            if (
                min(ax, bx) - longitude_buffer <= x <= max(ax, bx) + longitude_buffer
                and min(ay, by) - BORDER_BUFFER <= y <= max(ay, by) + BORDER_BUFFER
                and near_edge(x, y, (ax, ay), (bx, by), longitude_scale)
            ):
                return inside, True

        return inside, False


def near_edge(x: float, y: float, start: Point, end: Point, longitude_scale: float) -> bool:
    start_x, start_y = start
    end_x, end_y = end
    dx = (end_x - start_x) * longitude_scale
    dy = end_y - start_y
    px = (x - start_x) * longitude_scale
    py = y - start_y
    length_squared = dx * dx + dy * dy

    if length_squared:
        fraction = min(1.0, max(0.0, (px * dx + py * dy) / length_squared))
    else:
        fraction = 0.0

    distance_squared = (px - fraction * dx) ** 2 + (py - fraction * dy) ** 2

    return distance_squared < BORDER_BUFFER**2


@lru_cache(maxsize=1)
def boundaries() -> dict[str, list[Ring]]:
    asset = files("knut_vandrar_backend.maps").joinpath("route-country-boundaries.json.gz")

    countries = json.loads(gzip.decompress(asset.read_bytes()))
    by_country = {}
    for code, rings in countries.items():
        if not rings:
            continue

        by_country[code] = [Ring(list(map(tuple, ring))) for ring in rings]

    return by_country


@lru_cache(maxsize=8192)
def candidate_rings(x: int, y: int) -> list[tuple[str, Ring]]:
    candidates = []
    for code, rings in boundaries().items():
        for ring in rings:
            west, south, east, north = ring.bounds
            if x - 1 <= east and west <= x + 2 and y - 1 <= north and south <= y + 2:
                candidates.append((code, ring))

    return candidates


def point_country(point: Sequence[float]) -> str | None:
    x, y = point[:2]
    if not isfinite(x) or not isfinite(y) or not -90 <= y <= 90:
        return None

    x = (x + 180) % 360 - 180
    scale = max(0.05, cos(radians(y)))
    matches: set[str] = set()
    for code, ring in candidate_rings(floor(x), floor(y)):
        inside, uncertain = ring.classify(x, y, scale)
        if uncertain:
            return None
        if inside:
            matches.symmetric_difference_update((code,))

    if len(matches) == 1:
        return next(iter(matches))

    return None


def route_countries(points: Iterable[Sequence[float]]) -> list[str]:
    """Preserve first-observed order and leave ambiguous border positions unassigned."""
    observed: dict[str, None] = {}
    for point in points:
        code = point_country(point)
        if code:
            observed[code] = None

    return list(observed)
