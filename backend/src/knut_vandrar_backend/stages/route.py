"""Derive stage boundaries and statistics from the oriented map geometry."""

from dataclasses import dataclass, replace
from typing import Any
from uuid import UUID

from knut_vandrar_backend.maps.progress import StopProjection, geometry_metrics
from knut_vandrar_backend.tracking.match import Route
from knut_vandrar_backend.tracks.source_metrics import SuppliedStageMetrics


@dataclass(frozen=True)
class Stage:
    track_id: UUID
    number: str
    start: str | None
    end: str | None
    distance_metres: float
    ascent_metres: float | None
    descent_metres: float | None
    first_line: int
    last_line: int
    endpoint_metres: float
    label: str | None = None
    route_name: str | None = None
    complete_ascent: bool = True
    complete_descent: bool = True


def route_stages(
    features: list[dict[str, Any]], index: Route, supplied: dict[UUID, SuppliedStageMetrics]
) -> tuple[Stage, ...]:
    stages = []
    first = 0
    for feature in features:
        lines = feature["geometry"]["coordinates"]
        last = first + len(lines) - 1
        end = index.line_ends[last]
        metadata = feature["properties"]
        stage_id = metadata["track_id"]
        original = supplied[stage_id]
        measured = geometry_metrics(lines)

        distance = original.distance
        if distance is None:
            start = 0.0
            if first:
                start = index.line_ends[first - 1]

            distance = end - start

        ascent, descent = original.ascent, original.descent
        if measured.elevation.pairs:
            if ascent is None:
                ascent = measured.elevation.ascent
            if descent is None:
                descent = measured.elevation.descent

        stages.append(
            Stage(
                track_id=stage_id,
                number=str(metadata.get("stage") or "").strip(),
                start=metadata.get("start"),
                end=metadata.get("end"),
                distance_metres=distance,
                ascent_metres=ascent,
                descent_metres=descent,
                first_line=first,
                last_line=last,
                endpoint_metres=end,
                label=metadata.get("label"),
                route_name=metadata.get("route_name"),
                complete_ascent=original.ascent is not None or measured.complete_elevation,
                complete_descent=original.descent is not None or measured.complete_elevation,
            )
        )
        first = last + 1

    return tuple(stages)


def planned_metrics(
    stages: tuple[Stage, ...], lines: list[list[list[float]]], stop: StopProjection | None
) -> tuple[float, float | None, float | None]:
    distance = 0.0
    ascent: float | None = None
    descent: float | None = None
    missing_ascent = missing_descent = False
    for stage in stages:
        stage_stop = None
        if stop is not None and stop.stage_id == stage.track_id:
            stage_stop = stop

        complete = stage_stop is None or (
            stage_stop.line == stage.last_line
            and stage_stop.edge == len(lines[stage.last_line]) - 2
            and stage_stop.fraction == 1
        )
        if stage_stop is not None and not complete:
            clipped = geometry_metrics(
                lines[stage.first_line : stage.last_line + 1],
                replace(stage_stop, line=stage_stop.line - stage.first_line),
            )
            if clipped.edges:
                distance += clipped.distance
                if clipped.complete_elevation:
                    ascent = (ascent or 0) + clipped.elevation.ascent
                    descent = (descent or 0) + clipped.elevation.descent
                else:
                    missing_ascent = missing_descent = True

            break

        distance += stage.distance_metres
        if stage.complete_ascent and stage.ascent_metres is not None:
            ascent = (ascent or 0) + stage.ascent_metres
        else:
            missing_ascent = True
        if stage.complete_descent and stage.descent_metres is not None:
            descent = (descent or 0) + stage.descent_metres
        else:
            missing_descent = True
        if stage_stop is not None:
            break

    if missing_ascent:
        ascent = None
    if missing_descent:
        descent = None

    return distance, ascent, descent
