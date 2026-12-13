"""Read the original Plotaroute stage totals for their associated GPX geometry."""

import math
import re
from dataclasses import dataclass

from knut_vandrar_backend.models.track import TrackRoute

# Plotaroute emits e.g. "10.173 km" and "359m (18.0 m per km)".
_VALUE = r"([0-9]+(?:\.[0-9]+)?)\s*"
_DISTANCE = re.compile(_VALUE + r"(km|mi)", re.IGNORECASE)
_ELEVATION = re.compile(_VALUE + r"(m|ft)(?:\s*\([^)]+\))?", re.IGNORECASE)
_METRES = {"km": 1000.0, "mi": 1609.344, "m": 1.0, "ft": 0.3048}
SOURCE_GEOMETRY_DIGEST = "source_geometry_digest"


@dataclass(frozen=True)
class SuppliedStageMetrics:
    distance: float | None = None
    ascent: float | None = None
    descent: float | None = None


def _metres(value: object, pattern: re.Pattern[str]) -> float | None:
    if not isinstance(value, str) or not (match := pattern.fullmatch(value.strip())):
        return None

    number, unit = match.groups()
    metres = float(number) * _METRES[unit.lower()]

    if math.isfinite(metres):
        return metres

    return None


def source_geometry_digest(stage: TrackRoute) -> str:
    return str(
        stage.details.get(SOURCE_GEOMETRY_DIGEST, stage.details.get("source_digest", stage.digest))
    )


def supplied_stage_metrics(stage: TrackRoute, *, reversed_file: bool) -> SuppliedStageMetrics:
    metadata = stage.details.get("source")
    if not isinstance(metadata, dict) or source_geometry_digest(stage) != stage.digest:
        return SuppliedStageMetrics()

    distance = _metres(metadata.get("Distance"), _DISTANCE) or None
    ascent = _metres(metadata.get("Ascent"), _ELEVATION)
    descent = _metres(metadata.get("Descent"), _ELEVATION)

    if reversed_file:
        return SuppliedStageMetrics(distance, descent, ascent)

    return SuppliedStageMetrics(distance, ascent, descent)
