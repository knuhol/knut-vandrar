"""Project a stopping fix onto oriented geometry without joining track segments."""

import math
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from knut_vandrar_backend.maps.elevation import ElevationTotals
from knut_vandrar_backend.maps.geometry import RouteCoordinate, TrackSegment, distance


@dataclass(frozen=True)
class StopProjection:
    coordinates: RouteCoordinate
    stage_id: UUID
    line: int
    edge: int
    fraction: float
    offset_metres: float

    def marker(self) -> dict[str, Any]:
        return {"coordinates": self.coordinates, "line": self.line, "edge": self.edge}


def _longitude_delta(longitude: float, origin: float) -> float:
    return (longitude - origin + 180) % 360 - 180


def stop_candidates(
    features: list[dict[str, Any]], latitude: float, longitude: float
) -> list[StopProjection]:
    """Keep the nearest projection per stage and count edges within each separate line."""
    if not -90 <= latitude <= 90 or not -180 <= longitude <= 180:
        raise ValueError("Invalid stopping coordinates")

    origin = [longitude, latitude]
    scale = math.cos(math.radians(latitude))
    line_index = 0
    candidates = []

    for feature in features:
        stage_id = feature["properties"]["track_id"]
        best = None

        for line in feature["geometry"]["coordinates"]:
            for edge, (start, end) in enumerate(zip(line, line[1:], strict=False)):
                point, fraction = _closest_point(origin, start, end, scale)
                offset = distance(origin, point)
                if best is None or offset < best.offset_metres:
                    best = StopProjection(point, stage_id, line_index, edge, fraction, offset)

            line_index += 1

        if best is not None:
            candidates.append(best)

    return sorted(candidates, key=lambda match: match.offset_metres)


def _closest_point(
    origin: RouteCoordinate, start: RouteCoordinate, end: RouteCoordinate, scale: float
) -> tuple[RouteCoordinate, float]:
    """Project onto a single edge, taking the shorter longitude span across the dateline."""
    longitude, latitude = origin
    start_lon, start_lat = start[:2]
    end_lon, end_lat = end[:2]

    delta = _longitude_delta(end_lon, start_lon)
    dx = delta * scale
    dy = end_lat - start_lat
    length_squared = dx * dx + dy * dy

    fraction = 0.0
    if length_squared:
        relative_x = _longitude_delta(start_lon, longitude) * scale
        relative_y = start_lat - latitude
        along_edge = -(relative_x * dx + relative_y * dy) / length_squared
        fraction = max(0.0, min(1.0, along_edge))

    point = [
        _longitude_delta(start_lon + fraction * delta, 0),
        start_lat + fraction * dy,
    ]

    return point, fraction


def project_stop(
    features: list[dict[str, Any]], latitude: float, longitude: float, stage: UUID | None = None
) -> StopProjection | None:
    """Without an explicit stage, ties within one centimetre need a stage choice."""
    candidates = stop_candidates(features, latitude, longitude)
    if stage is not None:
        return next((candidate for candidate in candidates if candidate.stage_id == stage), None)
    if not candidates:
        return None

    if len(candidates) > 1:
        first, second = candidates[:2]
        if math.isclose(first.offset_metres, second.offset_metres, abs_tol=0.01):
            return None

    return candidates[0]


@dataclass(frozen=True)
class GeometryMetrics:
    distance: float
    elevation: ElevationTotals
    edges: int

    @property
    def complete_elevation(self) -> bool:
        return self.edges > 0 and self.elevation.pairs == self.edges


def geometry_metrics(
    lines: list[TrackSegment], stop: StopProjection | None = None
) -> GeometryMetrics:
    metres = 0.0
    edges = 0
    elevation = ElevationTotals()
    for line_index, line in enumerate(lines):
        measured = line
        if stop is not None and stop.line == line_index:
            measured = line[: stop.edge + 1]
            if stop.fraction > 0:
                start, end = line[stop.edge : stop.edge + 2]
                endpoint = stop.coordinates[:2]
                if len(start) > 2 and len(end) > 2:
                    height_change = end[2] - start[2]
                    endpoint.append(start[2] + height_change * stop.fraction)

                measured.append(endpoint)

        edges += max(0, len(measured) - 1)
        metres += sum(
            distance(start, end) for start, end in zip(measured, measured[1:], strict=False)
        )
        elevation.add_samples(_height(point) for point in measured)
        if stop is not None and stop.line == line_index:
            break

    return GeometryMetrics(metres, elevation, edges)


def route_metrics(
    lines: list[TrackSegment], stop: StopProjection | None = None
) -> tuple[float, float | None]:
    measured = geometry_metrics(lines, stop)
    if measured.complete_elevation:
        return measured.distance, measured.elevation.ascent

    return measured.distance, None


def _height(point: RouteCoordinate) -> float | None:
    if len(point) > 2:
        return point[2]

    return None
