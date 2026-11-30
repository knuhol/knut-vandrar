"""Totals from successive trustworthy fixes, excluding gaps and GPS jumps."""

from itertools import pairwise

from knut_vandrar_backend.maps.geometry import distance
from knut_vandrar_backend.tracking.garmin import Fix


def tracking_totals(fixes: list[Fix]) -> tuple[float | None, int | None]:
    metres = 0.0
    ascent = 0.0
    valid_pairs = 0
    elevation_pairs = 0
    for first, last in pairwise(fixes):
        if first.data.get("recording_segment") != last.data.get("recording_segment"):
            continue
        a, b = first.data.get("coordinates"), last.data.get("coordinates")
        seconds = (last.recorded_at - first.recorded_at).total_seconds()
        if not a or not b or not 0 < seconds <= 45 * 60:
            continue
        step = distance(a, b)
        if step / seconds > 6:
            continue
        valid_pairs += 1
        metres += step
        low, high = first.data.get("elevation"), last.data.get("elevation")
        if low is not None and high is not None:
            ascent += max(0, high - low)
            elevation_pairs += 1
    return (
        metres / 1000 if valid_pairs else None,
        round(ascent) if elevation_pairs and elevation_pairs == valid_pairs else None,
    )
