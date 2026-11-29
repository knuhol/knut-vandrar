"""Compile and cache an indexed route until the selected GPX inputs change."""

import hashlib
import json
import logging
from collections import OrderedDict
from dataclasses import dataclass
from functools import lru_cache
from threading import Lock
from typing import Any

from sqlalchemy.orm import Session

from knut_vandrar_backend.maps.config import load_config
from knut_vandrar_backend.maps.geometry import distance, route_data, selected_tracks
from knut_vandrar_backend.maps.progress import orient_features, project_stop
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.stages.route import Stage, route_stages
from knut_vandrar_backend.tracking.match import Projection, Route

logger = logging.getLogger(__name__)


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


FINISH_TOLERANCE_METRES = 50


def finish_offset(route: CompiledRoute, projection: Projection) -> float | None:
    raw = projection.fix.data["coordinates"]
    if raw is None or route.index.total - projection.distance > FINISH_TOLERANCE_METRES:
        return None
    offset = distance(route.lines[-1][-1][:2], raw)
    return offset if offset <= FINISH_TOLERANCE_METRES else None


@lru_cache(maxsize=1)
def presentation() -> tuple[dict[str, Any], dict[str, Any], dict[str, str]]:
    config, style, tokens = load_config()
    style["sources"]["openmaptiles"]["attribution"] = (
        '<a href="https://openmaptiles.org/">©&nbsp;OpenMapTiles</a> '
        '<a href="https://www.openstreetmap.org/copyright">©&nbsp;OpenStreetMap contributors</a>'
    )
    for layer in style["layers"]:
        token = style.get("metadata", {}).get("vandrar:tokens", {}).get(layer["id"])
        if token:
            key = "background-color" if layer["type"] == "background" else "fill-color"
            layer.setdefault("paint", {})[key] = tokens[token]
            if layer["type"] == "fill":
                layer["paint"]["fill-opacity"] = 0.22
    return config, style, tokens


# Bounded to the current map working set. Entries are immutable after publication.
_cache: OrderedDict[str, CompiledRoute] = OrderedDict()
_cache_lock = Lock()
_ROUTE_CACHE_SIZE = 16


def compiled_route(db: Session, hike: Hike) -> CompiledRoute:
    selection = selected_tracks(db, hike)
    collection = selection.collection
    identity = [
        str(hike.id),
        str(hike.location_id),
        str(collection.id),
        collection.source_id,
        str(collection.hike_id),
        str(collection.location_id),
        hike.start_stage,
        hike.end_stage,
        hike.route_scope,
        hike.status == HikeStatus.ABORTED,
        str(hike.stop_latitude),
        str(hike.stop_longitude),
        hike.stop_stage,
        hike.start_point,
        hike.end_point,
        collection.details,
        [
            [str(row.id), row.source_id, row.digest, row.details, row.overrides]
            for row in selection.routes
        ],
    ]
    revision = hashlib.sha256(json.dumps(identity, sort_keys=True).encode()).hexdigest()
    with _cache_lock:
        if cached := _cache.get(revision):
            _cache.move_to_end(revision)
            return cached

    config, _, _ = presentation()
    data = route_data(
        db,
        hike,
        settings.media_root,
        config["circularThresholdMetres"],
        include_remaining=hike.status == HikeStatus.ABORTED and hike.stop_latitude is not None,
        include_elevation=True,
        selection=selection,
    )
    features = orient_features(data)
    lines = [line for feature in features for line in feature["geometry"]["coordinates"]]
    west, east = data["bounds"][0][0], data["bounds"][1][0]
    index = Route(lines, (west + east) / 2)
    if not index.total:
        raise ValueError("GPX collection has no measurable distance")
    stop = None
    if (
        hike.status == HikeStatus.ABORTED
        and hike.stop_latitude is not None
        and hike.stop_longitude is not None
    ):
        try:
            stop = project_stop(
                features, float(hike.stop_latitude), float(hike.stop_longitude), hike.stop_stage
            )
        except ValueError as exc:
            logger.info("Stop marker unavailable for hike %s: %s", hike.id, exc)
    result = CompiledRoute(
        revision,
        lines,
        data["bounds"],
        data["start"],
        data["finish"],
        data["labels"],
        data["circular"],
        index,
        stop,
        route_stages(features, index) if data["staged"] else (),
    )
    with _cache_lock:
        cached = _cache.setdefault(revision, result)
        _cache.move_to_end(revision)
        if len(_cache) > _ROUTE_CACHE_SIZE:
            _cache.popitem(last=False)
        return cached
