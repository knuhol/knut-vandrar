"""Totals from successive trustworthy fixes, excluding gaps and GPS jumps."""

from itertools import pairwise

from knut_vandrar_backend.maps.elevation import ElevationTotals
from knut_vandrar_backend.maps.geometry import distance
from knut_vandrar_backend.tracking.garmin import Fix


def observation_metrics(
    fixes: list[Fix],
) -> tuple[float | None, int | None, int | None]:
    metres = 0.0
    valid_pairs = 0
    elevation = ElevationTotals()
    run: list[float | None] = []
    for first, last in pairwise(fixes):
        a, b = first.data.get("coordinates"), last.data.get("coordinates")
        seconds = (last.recorded_at - first.recorded_at).total_seconds()
        if (
            first.data.get("recording_segment") != last.data.get("recording_segment")
            or not a
            or not b
            or not 0 < seconds <= 45 * 60
        ):
            elevation.add_samples(run)
            run.clear()
            continue

        step = distance(a, b)
        if step / seconds > 6:
            elevation.add_samples(run)
            run.clear()
            continue

        valid_pairs += 1
        metres += step
        if not run:
            run.append(first.data.get("elevation"))

        run.append(last.data.get("elevation"))

    elevation.add_samples(run)

    if not valid_pairs:
        return None, None, None

    kilometres = metres / 1000
    if elevation.pairs != valid_pairs:
        return kilometres, None, None

    return kilometres, round(elevation.ascent), round(elevation.descent)


def tracking_totals(fixes: list[Fix]) -> tuple[float | None, int | None]:
    kilometres, ascent, _ = observation_metrics(fixes)

    return kilometres, ascent
