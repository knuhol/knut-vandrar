"""Derive stage boundaries and statistics from the oriented map geometry."""

from dataclasses import dataclass
from typing import Any
from uuid import UUID

from knut_vandrar_backend.tracking.match import Route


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


def route_stages(features: list[dict[str, Any]], index: Route) -> tuple[Stage, ...]:
    stages = []
    first = 0
    for feature in features:
        lines = feature["geometry"]["coordinates"]
        last = first + len(lines) - 1
        end = index.line_ends[last]
        changes = [
            b[2] - a[2]
            for line in lines
            for a, b in zip(line, line[1:], strict=False)
            if len(a) > 2 and len(b) > 2
        ]
        metadata = feature["properties"]
        stages.append(
            Stage(
                track_id=metadata["track_id"],
                number=str(metadata.get("stage") or "").strip(),
                start=metadata.get("start"),
                end=metadata.get("end"),
                distance_metres=end - (index.line_ends[first - 1] if first else 0),
                ascent_metres=sum(max(change, 0) for change in changes) if changes else None,
                descent_metres=sum(max(-change, 0) for change in changes) if changes else None,
                first_line=first,
                last_line=last,
                endpoint_metres=end,
                label=metadata.get("label"),
                route_name=metadata.get("route_name"),
            )
        )
        first = last + 1
    return tuple(stages)
