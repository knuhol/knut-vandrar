"""Project a stopping fix onto oriented geometry without joining track segments."""

import math
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from knut_vandrar_backend.maps.geometry import distance


@dataclass(frozen=True)
class StopProjection:
    coordinates: list[float]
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
            for edge, (a, b) in enumerate(zip(line, line[1:], strict=False)):
                relative_a = _longitude_delta(a[0], longitude)
                delta = _longitude_delta(b[0], a[0])
                ax, ay = relative_a * scale, a[1] - latitude
                dx, dy = delta * scale, b[1] - a[1]
                denominator = dx * dx + dy * dy
                fraction = (
                    max(0.0, min(1.0, -(ax * dx + ay * dy) / denominator)) if denominator else 0.0
                )
                point = [
                    _longitude_delta(a[0] + fraction * delta, 0),
                    a[1] + fraction * dy,
                ]
                offset = distance(origin, point)
                if best is None or offset < best.offset_metres:
                    best = StopProjection(point, stage_id, line_index, edge, fraction, offset)
            line_index += 1
        if best is not None:
            candidates.append(best)
    return sorted(candidates, key=lambda match: match.offset_metres)


def project_stop(
    features: list[dict[str, Any]], latitude: float, longitude: float, stage: UUID | None = None
) -> StopProjection | None:
    candidates = stop_candidates(features, latitude, longitude)
    if stage is not None:
        return next((candidate for candidate in candidates if candidate.stage_id == stage), None)
    if not candidates or (
        len(candidates) > 1
        and math.isclose(candidates[0].offset_metres, candidates[1].offset_metres, abs_tol=0.01)
    ):
        return None
    return candidates[0]


def route_metrics(
    lines: list[list[list[float]]], stop: StopProjection | None = None
) -> tuple[float, float | None]:
    metres = ascent = 0.0
    has_elevation = True
    traversed = False
    for line_index, line in enumerate(lines):
        for edge, (a, b) in enumerate(zip(line, line[1:], strict=False)):
            clipped = stop is not None and (line_index, edge) == (stop.line, stop.edge)
            if clipped:
                assert stop is not None
                if stop.fraction == 0:
                    return metres, ascent if has_elevation and traversed else None
                metres += distance(a, stop.coordinates)
            else:
                metres += distance(a, b)
            traversed = True
            if len(a) > 2 and len(b) > 2:
                ascent += max(b[2] - a[2], 0) * (stop.fraction if clipped and stop else 1)
            else:
                has_elevation = False
            if clipped:
                return metres, ascent if has_elevation and traversed else None
    return metres, ascent if has_elevation and traversed else None
