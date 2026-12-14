"""Elevation totals over independent, continuous runs of observed heights."""

from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from math import isfinite

HYSTERESIS_METRES = 3.0


def ascent(heights: Iterable[float]) -> float:
    samples = iter(heights)
    anchor = next(samples, None)
    if anchor is None:
        return 0.0

    peak = anchor
    climbing = False
    total = 0.0
    for height in samples:
        if climbing:
            peak = max(peak, height)
            if peak - height >= HYSTERESIS_METRES:
                total += peak - anchor
                anchor = peak = height
                climbing = False
        else:
            anchor = min(anchor, height)
            if height - anchor >= HYSTERESIS_METRES:
                peak = height
                climbing = True
    if climbing:
        total += peak - anchor

    return total


@dataclass
class ElevationTotals:
    ascent: float = 0.0
    descent: float = 0.0
    pairs: int = 0

    def add_run(self, heights: Sequence[float]) -> None:
        if len(heights) < 2:
            return

        self.ascent += ascent(heights)
        self.descent += ascent(reversed(heights))
        self.pairs += len(heights) - 1

    def add_samples(self, heights: Iterable[float | None]) -> None:
        run: list[float] = []
        for height in heights:
            if height is None or not isfinite(height):
                self.add_run(run)
                run.clear()
            else:
                run.append(height)

        self.add_run(run)
