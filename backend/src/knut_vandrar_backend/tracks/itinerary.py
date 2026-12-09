"""Resolve a hike's traversal without changing a template's itinerary or stage identities."""

from collections.abc import Sequence
from dataclasses import dataclass
from uuid import UUID

from knut_vandrar_backend.models.enums import RouteDirection
from knut_vandrar_backend.models.track import TrackRoute


class RouteScopeError(ValueError):
    def __init__(self, field: str, message: str):
        super().__init__(message)
        self.field = field


@dataclass(frozen=True)
class Itinerary:
    direction: RouteDirection
    stages: tuple[TrackRoute, ...]

    def reverse_file(self, stage: TrackRoute) -> bool:
        return bool(stage.reverse_geometry) != (self.direction == RouteDirection.BACKWARD)


def select_itinerary(
    stages: Sequence[TrackRoute],
    start_stage: UUID | None,
    end_stage: UUID | None,
    direction: RouteDirection | None,
) -> Itinerary:
    ordered = tuple(sorted(stages, key=lambda stage: stage.position))
    if (start_stage is None) != (end_stage is None):
        raise RouteScopeError(
            "start_stage" if start_stage is None else "end_stage", "Choose both stage boundaries."
        )
    if start_stage is not None and end_stage is not None:
        indices = {stage.id: index for index, stage in enumerate(ordered)}
        for field, stage_id in (("start_stage", start_stage), ("end_stage", end_stage)):
            if stage_id not in indices:
                raise RouteScopeError(field, "Choose a stage from the selected route template.")
        start, end = indices[start_stage], indices[end_stage]
        if start != end:
            inferred = RouteDirection.FORWARD if start < end else RouteDirection.BACKWARD
            if direction is not None and direction != inferred:
                raise RouteScopeError(
                    "route_direction", "Direction must follow the selected stage order."
                )
            direction = inferred
        ordered = ordered[min(start, end) : max(start, end) + 1]
    if direction is None:
        raise RouteScopeError("route_direction", "Choose Forward or Backward.")
    if direction == RouteDirection.BACKWARD:
        ordered = ordered[::-1]
    return Itinerary(direction, ordered)
