"""Compile and cache an indexed route until the selected GPX inputs change."""

import hashlib
import json
from collections import OrderedDict
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from threading import Lock
from typing import Any
from uuid import UUID

from sqlalchemy.orm import Session

from knut_vandrar_backend.maps.config import load_config
from knut_vandrar_backend.maps.geometry import distance, route_data, selected_tracks
from knut_vandrar_backend.maps.progress import project_stop
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.stages.route import Stage, planned_metrics, route_stages
from knut_vandrar_backend.tracking.match import Projection, Route
from knut_vandrar_backend.tracks.source_metrics import supplied_stage_metrics


@dataclass(frozen=True)
class CompiledRoute:
    revision: str
    lines: list[list[list[float]]]
    bounds: list[list[float]]
    start: list[float]
    finish: list[float]
    labels: dict[str, str | None]
    circular: bool
    index: Route
    stop: dict[str, Any] | None = None
    stages: tuple[Stage, ...] = ()
    files: tuple[tuple[str, bool], ...] = ()
    matched_stop_stage: UUID | None = None
    planned_distance_metres: float | None = None
    planned_ascent_metres: float | None = None
    planned_descent_metres: float | None = None
    optimized_recording: bool = False
    stop_at_stage_end: bool = False


FINISH_TOLERANCE_METRES = 50


def finish_offset(route: CompiledRoute, projection: Projection) -> float | None:
    raw = projection.fix.data["coordinates"]
    if raw is None or route.index.total - projection.distance > FINISH_TOLERANCE_METRES:
        return None

    offset = distance(route.lines[-1][-1][:2], raw)

    if offset <= FINISH_TOLERANCE_METRES:
        return offset

    return None


@lru_cache(maxsize=1)
def presentation() -> tuple[dict[str, Any], dict[str, Any], dict[str, str]]:
    config, style, tokens = load_config()
    for layer in style["layers"]:
        token = style.get("metadata", {}).get("vandrar:tokens", {}).get(layer["id"])
        if token:
            if layer["type"] == "background":
                key = "background-color"
            else:
                key = "fill-color"

            layer.setdefault("paint", {})[key] = tokens[token]
            if layer["type"] == "fill":
                layer["paint"]["fill-opacity"] = 0.22

    return config, style, tokens


# Bounded to the current map working set. Entries are immutable after publication.
_cache: OrderedDict[str, CompiledRoute] = OrderedDict()
_cache_lock = Lock()
_ROUTE_CACHE_SIZE = 16


def compiled_route(db: Session, hike: Hike, *, root: Path | None = None) -> CompiledRoute:
    selection = selected_tracks(db, hike)
    collection = selection.collection
    identity = [
        str(hike.id),
        str(hike.location_id),
        str(collection.id),
        collection.source_id,
        str(collection.hike_id),
        str(collection.location_id),
        hike.route_direction,
        str(hike.start_stage),
        str(hike.end_stage),
        hike.status == HikeStatus.ABORTED,
        str(hike.stop_latitude),
        str(hike.stop_longitude),
        str(hike.stop_stage),
        hike.start_point,
        hike.end_point,
        collection.details,
        [
            [
                str(row.id),
                row.source_id,
                row.digest,
                row.position,
                row.reverse_geometry,
                row.details,
                row.overrides,
            ]
            for row in selection.routes
        ],
    ]
    revision = hashlib.sha256(json.dumps(identity, sort_keys=True).encode()).hexdigest()
    with _cache_lock:
        if cached := _cache.get(revision):
            _cache.move_to_end(revision)

            return cached

    config, _, _ = presentation()
    if root is None:
        root = settings.media_root

    data = route_data(
        db,
        hike,
        root,
        config["circularThresholdMetres"],
        include_elevation=True,
        selection=selection,
    )
    features = data["geojson"]["features"]
    lines = [line for feature in features for line in feature["geometry"]["coordinates"]]
    west, east = data["bounds"][0][0], data["bounds"][1][0]
    index = Route(lines, (west + east) / 2)
    if not index.total:
        raise ValueError("Route template has no measurable distance")

    aborted = hike.status == HikeStatus.ABORTED
    matched = stop = None
    if aborted and hike.stop_latitude is not None and hike.stop_longitude is not None:
        latitude, longitude = float(hike.stop_latitude), float(hike.stop_longitude)
        matched = project_stop(features, latitude, longitude)

        if hike.stop_stage:
            stop = project_stop(features, latitude, longitude, hike.stop_stage)
        else:
            stop = matched

    ordered = {row.id: row for row in selection.routes}
    supplied = {
        feature["properties"]["track_id"]: supplied_stage_metrics(
            ordered[feature["properties"]["track_id"]], reversed_file=reverse
        )
        for feature, (_, reverse) in zip(features, data["files"], strict=True)
    }
    stages = route_stages(features, index, supplied)
    metrics: tuple[float | None, float | None, float | None]

    if aborted and stop is None:
        metrics = (None, None, None)
    else:
        metrics = planned_metrics(stages, lines, stop)

    marker = None
    if stop:
        marker = stop.marker()

    matched_stage = None
    if matched:
        matched_stage = matched.stage_id

    result = CompiledRoute(
        revision,
        lines,
        data["bounds"],
        data["start"],
        data["finish"],
        data["labels"],
        data["circular"],
        index,
        marker,
        stages,
        data["files"],
        matched_stage,
        planned_distance_metres=metrics[0],
        planned_ascent_metres=metrics[1],
        planned_descent_metres=metrics[2],
        optimized_recording=bool(collection.details.get("optimized_recording")),
        stop_at_stage_end=bool(
            stop
            and stop.fraction == 1
            and stop.edge == len(lines[stop.line]) - 2
            and any(
                stage.track_id == stop.stage_id and stage.last_line == stop.line for stage in stages
            )
        ),
    )
    with _cache_lock:
        cached = _cache.setdefault(revision, result)
        _cache.move_to_end(revision)
        if len(_cache) > _ROUTE_CACHE_SIZE:
            _cache.popitem(last=False)

        return cached
