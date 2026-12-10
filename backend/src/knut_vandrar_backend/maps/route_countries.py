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
            if (ay > y) != (by > y) and x < ax + (bx - ax) * (y - ay) / (by - ay):
                inside = not inside
            if (
                min(ax, bx) - longitude_buffer <= x <= max(ax, bx) + longitude_buffer
                and min(ay, by) - BORDER_BUFFER <= y <= max(ay, by) + BORDER_BUFFER
                and near_edge(x, y, (ax, ay), (bx, by), longitude_scale)
            ):
                return inside, True
        return inside, False


def near_edge(x: float, y: float, a: Point, b: Point, longitude_scale: float) -> bool:
    dx = (b[0] - a[0]) * longitude_scale
    dy = b[1] - a[1]
    px = (x - a[0]) * longitude_scale
    py = y - a[1]
    length = dx * dx + dy * dy
    fraction = min(1.0, max(0.0, (px * dx + py * dy) / length)) if length else 0
    return (px - fraction * dx) ** 2 + (py - fraction * dy) ** 2 < BORDER_BUFFER**2


@lru_cache(maxsize=1)
def boundaries() -> dict[str, list[Ring]]:
    asset = files("knut_vandrar_backend.maps").joinpath("route-country-boundaries.json.gz")
    return {
        code: [Ring([tuple(point) for point in ring]) for ring in rings]
        for code, rings in json.loads(gzip.decompress(asset.read_bytes())).items()
        if rings
    }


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
    return next(iter(matches)) if len(matches) == 1 else None


def route_countries(points: Iterable[Sequence[float]]) -> list[str]:
    return list(dict.fromkeys(code for point in points if (code := point_country(point))))
