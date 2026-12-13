"""Small source-specific results. Nothing in this module persists timed fixes."""

from collections.abc import Callable
from datetime import date, datetime
from functools import cached_property
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo

from pydantic import BaseModel

from knut_vandrar_backend.hikes.lifecycle import tracking_window
from knut_vandrar_backend.overnights.detect import Candidate, detect_finished_nights
from knut_vandrar_backend.stages.service import project_crossings
from knut_vandrar_backend.tracking.garmin import Fix
from knut_vandrar_backend.tracking.imported_evidence import ImportedEvidence
from knut_vandrar_backend.tracking.recordings import measure_recording
from knut_vandrar_backend.tracking.routes import CompiledRoute
from knut_vandrar_backend.tracking.statistics import tracking_totals


def _iso_time(value: datetime | None) -> str | None:
    if value is None:
        return None

    return value.isoformat()


class SourceSummary(BaseModel):
    first_at: datetime | None = None
    last_at: datetime | None = None
    start: list[float] | None = None
    finish: list[float] | None = None
    distance: float | None = None
    ascent: int | None = None
    observations: int = 0
    eligible: int = 0
    untimed: int = 0

    @property
    def totals(self) -> tuple[float | None, int | None]:
        return self.distance, self.ascent


class NightCandidate(BaseModel):
    day: str
    coordinates: list[float]
    arrival: str
    departure: str | None

    @staticmethod
    def from_candidate(candidate: Candidate) -> "NightCandidate":
        departure = None
        if candidate.departure:
            departure = candidate.departure.isoformat()

        return NightCandidate(
            day=candidate.day.isoformat(),
            coordinates=candidate.coordinates,
            arrival=candidate.arrival.isoformat(),
            departure=departure,
        )

    def as_candidate(self) -> Candidate:
        arrival = datetime.fromisoformat(self.arrival)
        departure = None
        if self.departure:
            departure = datetime.fromisoformat(self.departure)

        return Candidate(
            self.coordinates,
            arrival,
            departure,
            date.fromisoformat(self.day),
        )


class ImportedCandidates:
    def __init__(
        self, evidence: ImportedEvidence, until: datetime | None, *, force: bool = False
    ) -> None:
        self.evidence = evidence
        self.until = until
        self.force = force
        self.hike = evidence.hike
        self.role = evidence.role

    @cached_property
    def window(self) -> list[str | None]:
        return [_iso_time(value) for value in tracking_window(self.hike)]

    @cached_property
    def base_revision(self) -> list[Any]:
        return [1, self.evidence.digests, self.window]

    @cached_property
    def newest(self) -> datetime | None:
        previous = (self.hike.imported_candidates or {}).get(self.role, {})
        if previous.get("identity", [])[:3] == self.base_revision and "newest" in previous:
            value = previous["newest"]

            if value:
                return datetime.fromisoformat(value)

            return None

        if self.evidence.fixes:
            return self.evidence.fixes[-1].recorded_at

        return None

    @cached_property
    def revision(self) -> list[Any]:
        if self.until is not None and self.newest is not None and self.newest > self.until:
            # Imports normally end before a hike is reopened. Avoid invalidating their
            # results at each live poll unless some imported observations can still arrive.
            return [*self.base_revision, self.until.isoformat()]

        return self.base_revision

    @cached_property
    def fixes(self) -> list[Fix]:
        return self.evidence.eligible(until=self.until)

    def saved(self, group: str, dependency: object, calculate: Callable[[], Any]) -> Any:
        if not self.evidence.digests:
            current = self.hike.imported_candidates or {}
            if self.role in current:
                self.hike.imported_candidates = {
                    key: value for key, value in current.items() if key != self.role
                }

            return calculate()

        current = self.hike.imported_candidates or {}
        saved = current.get(self.role, {})
        record = saved.get(group, {})
        if (
            not self.force
            and saved.get("identity") == self.revision
            and record.get("dependency") == dependency
            and "value" in record
        ):
            return record["value"]

        value = calculate()
        if saved.get("identity") != self.revision:
            saved = {
                "identity": self.revision,
                "newest": _iso_time(self.newest) or "",
            }

        self.hike.imported_candidates = {
            **current,
            self.role: {**saved, group: {"dependency": dependency, "value": value}},
        }

        return value

    @cached_property
    def summary(self) -> SourceSummary:
        saved = self.saved("summary", None, self._measure_summary)

        return SourceSummary.model_validate(saved)

    def _measure_summary(self) -> dict[str, Any]:
        first_at = last_at = None
        start = finish = None
        if self.fixes:
            first, last = self.fixes[0], self.fixes[-1]
            first_at, last_at = first.recorded_at, last.recorded_at
            start, finish = first.data["coordinates"], last.data["coordinates"]

        untimed = 0
        totals: tuple[float | None, int | None] | None = None
        if self.role == "recorded":
            # Untimed geometry contributes to the route but cannot establish a fix time.
            geometry = measure_recording(self.evidence.parts, *tracking_window(self.hike))
            if geometry.endpoints:
                start, finish = (list(point) for point in geometry.endpoints)

            if geometry.metrics:
                metres, ascent = geometry.metrics
                rounded_ascent = None
                if ascent is not None:
                    rounded_ascent = round(ascent)

                totals = (metres / 1000, rounded_ascent)

            untimed = self._untimed_point_count()

        if totals is None:
            totals = tracking_totals(self.fixes)

        distance, elevation_gain = totals
        summary = SourceSummary(
            first_at=first_at,
            last_at=last_at,
            start=start,
            finish=finish,
            distance=distance,
            ascent=elevation_gain,
            observations=len(self.evidence.fixes),
            eligible=len(self.fixes),
            untimed=untimed,
        )

        return summary.model_dump(mode="json")

    def _untimed_point_count(self) -> int:
        return sum(
            point.recorded_at is None
            for part in self.evidence.parts
            for line in part.segments
            for point in line
        )

    def crossings(self, route: CompiledRoute) -> dict[UUID, datetime]:
        value = self.saved(
            "crossings",
            [[str(stage.track_id) for stage in route.stages], [list(file) for file in route.files]],
            lambda: {
                str(stage): stamp.isoformat()
                for stage, stamp in project_crossings(route, self.fixes).items()
            },
        )

        return {UUID(stage): datetime.fromisoformat(stamp) for stage, stamp in value.items()}

    def nights(self, zone: ZoneInfo, now: datetime) -> list[Candidate]:
        def calculate() -> list[dict[str, Any]]:
            return [
                NightCandidate.from_candidate(candidate).model_dump()
                for candidate in detect_finished_nights(self.fixes, zone, now)
            ]

        # Historical proposals stop at the most recent fix. A future-dated recording
        # can become eligible as the clock advances and must not freeze its proposals.
        cutoff = None
        if self.newest is not None and self.newest > now:
            cutoff = now.isoformat()

        return [
            NightCandidate.model_validate(value).as_candidate()
            for value in self.saved("nights", [zone.key, cutoff], calculate)
        ]
