"""Lossless GPX-to-GeoJSON conversion independent of any map renderer."""

import hashlib
import math
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from xml.etree.ElementTree import Element

from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.track import TrackCollection, TrackRoute
from knut_vandrar_backend.tracks.gpx import MAX_GPX_BYTES, NS, parse_gpx, track_path
from knut_vandrar_backend.tracks.selection import validate_selection
from knut_vandrar_backend.tracks.sources import SINGLE_GPX_ID


def segments(data: bytes, *, include_elevation: bool = False) -> list[list[list[float]]]:
    root, _ = parse_gpx(data)
    return track_segments(root, include_elevation=include_elevation)


def track_segments(root: Element, *, include_elevation: bool) -> list[list[list[float]]]:
    """Read map geometry from an already validated GPX document."""
    result = []
    for segment in root.findall(f".//{NS}trkseg"):
        points = []
        for point in segment.findall(NS + "trkpt"):
            coordinates = [float(point.attrib["lon"]), float(point.attrib["lat"])]
            elevation = point.findtext(NS + "ele")
            if include_elevation and elevation is not None:
                height = float(elevation)
                if math.isfinite(height):
                    coordinates.append(height)
            points.append(coordinates)
        if len(points) < 2:
            raise ValueError("GPX contains an empty or single-point segment")
        if any(abs(point[1]) > 85.05112878 for point in points):
            raise ValueError("Route exceeds the Web Mercator latitude limit")
        result.append(points)
    if not result:
        raise ValueError("No track segments in GPX")
    return result


def distance(a: list[float], b: list[float]) -> float:
    lat1, lat2 = math.radians(a[1]), math.radians(b[1])
    dlat, dlon = lat2 - lat1, math.radians(b[0] - a[0])
    value = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return 6_371_008.8 * 2 * math.asin(min(1, math.sqrt(value)))


@dataclass(frozen=True)
class SelectedTracks:
    collection: TrackCollection
    routes: tuple[TrackRoute, ...]


def selected_tracks(db: Session, hike: Hike) -> SelectedTracks:
    if hike.track_collection_id is None:
        raise ValueError("No route template selected")
    collection = validate_selection(db, hike.id, hike.location_id, hike.track_collection_id)
    assert collection is not None
    return collection_tracks(db, collection)


def collection_tracks(db: Session, collection: TrackCollection) -> SelectedTracks:
    rows = db.scalars(
        select(TrackRoute)
        .where(TrackRoute.collection_id == collection.id)
        .order_by(TrackRoute.source_id)
    )
    return SelectedTracks(collection, tuple(rows))


class StageBoundaryError(ValueError):
    def __init__(self, fields: list[str], message: str):
        super().__init__(message)
        self.fields = fields


def resolve_stage_range(
    routes: list[TrackRoute], start: int | None, end: int | None, *, include_remaining: bool = False
) -> list[TrackRoute]:
    if start is None and end is None:
        return routes
    if start is None or end is None:
        raise StageBoundaryError(
            ["start_stage" if start is None else "end_stage"],
            "Choose both stage boundaries or leave both empty",
        )
    stages = []
    for route in routes:
        value = str({**route.details, **route.overrides}.get("stage", ""))
        match = re.fullmatch(r"(\d+)(?:[A-Za-z]+|(?:\.\d+)+)?", value)
        stages.append(int(match.group(1)) if match else None)
    missing = [
        field
        for field, stage in (("start_stage", start), ("end_stage", end))
        if stage not in stages
    ]
    if missing:
        raise StageBoundaryError(missing, "Stage is missing in the selected route template.")
    # Trail networks can skip official numbers along a valid itinerary.
    boundary_indices = [i for i, stage in enumerate(stages) if stage in (start, end)]
    end_index = len(routes) if include_remaining else max(boundary_indices) + 1
    return routes[min(boundary_indices) : end_index]


def collection_routes(selected: SelectedTracks) -> list[TrackRoute]:
    removed = set(selected.collection.details.get("removed_source_ids", []))
    return [route for route in selected.routes if route.source_id not in removed]


def route_data(
    db: Session,
    hike: Hike,
    media_root: Path,
    circular_threshold: float,
    *,
    include_remaining: bool = False,
    include_elevation: bool = False,
    selection: SelectedTracks | None = None,
) -> dict[str, Any]:
    selected = selection if selection is not None else selected_tracks(db, hike)
    collection = selected.collection
    details = collection.details
    if (
        details.get("incomplete")
        or details.get("errors")
        or not details.get("membership_complete", True)
    ):
        raise ValueError("Route template is incomplete")
    routes = collection_routes(selected)
    staged = len(routes) > 1 and details.get("staged", collection.source_id != SINGLE_GPX_ID)
    orders = [r.details.get("source_order") for r in routes]
    if (
        not routes
        or any(type(order) is not int or order < 0 for order in orders)
        or len(set(orders)) != len(orders)
    ):
        raise ValueError("Route template requires unique, valid Plotaroute ordering")
    routes.sort(key=lambda r: r.details["source_order"])
    routes = resolve_stage_range(
        routes, hike.start_stage, hike.end_stage, include_remaining=include_remaining
    )
    features: list[dict[str, Any]] = []
    for route in routes:
        path = track_path(media_root, route.digest)
        if not path.is_file():
            raise ValueError(f"Missing or oversized GPX for route {route.source_id}")
        with path.open("rb") as file:
            raw = file.read(MAX_GPX_BYTES + 1)
        if len(raw) > MAX_GPX_BYTES:
            raise ValueError(f"Missing or oversized GPX for route {route.source_id}")
        if hashlib.sha256(raw).hexdigest() != route.digest:
            raise ValueError(f"GPX checksum mismatch for route {route.source_id}")
        lines = segments(raw, include_elevation=include_elevation)
        metadata = {**route.details, **route.overrides}
        features.append(
            {
                "type": "Feature",
                "properties": {
                    "sourceId": route.source_id,
                    "stage": metadata.get("stage"),
                    "name": metadata.get("name"),
                    "track_id": route.id,
                    "start": metadata.get("start"),
                    "end": metadata.get("end"),
                },
                "geometry": {"type": "MultiLineString", "coordinates": lines},
            }
        )
    points = [p for f in features for line in f["geometry"]["coordinates"] for p in line]
    # Unwrap longitude for framing at the antimeridian; preserve original GeoJSON coordinates.
    longitudes = sorted({p[0] % 360 for p in points})
    gaps = [
        (longitudes[(i + 1) % len(longitudes)] + (360 if i == len(longitudes) - 1 else 0) - lon, i)
        for i, lon in enumerate(longitudes)
    ]
    _, gap_index = max(gaps)
    west = longitudes[(gap_index + 1) % len(longitudes)]
    east = longitudes[gap_index] + (360 if longitudes[gap_index] < west else 0)
    if west > 180:
        west, east = west - 360, east - 360
    start, finish = points[0], points[-1]
    labels = {}
    # Some collections order stages correctly but store GPX files in opposite directions.
    # Locate each outer boundary without changing file direction or joining segments.
    for key, index, neighbor, default in (("start", 0, 1, 0), ("finish", -1, -2, 1)):
        lines = features[index]["geometry"]["coordinates"]
        endpoints = [lines[0][0], lines[-1][-1]]
        choice = default
        if (
            not details.get("preserve_order")
            and len(features) > 1
            and distance(points[0], points[-1]) > circular_threshold
        ):
            adjacent = features[neighbor]["geometry"]["coordinates"]
            joins = [adjacent[0][0], adjacent[-1][-1]]
            scores = [min(distance(endpoint, join) for join in joins) for endpoint in endpoints]
            if min(scores) <= max(circular_threshold, 50) and abs(scores[0] - scores[1]) > 1:
                choice = 0 if scores[0] > scores[1] else 1
        metadata = {**routes[index].details, **routes[index].overrides}
        labels[key] = metadata.get("start" if choice == 0 else "end") or (
            hike.start_point if key == "start" else hike.end_point
        )
        if key == "start":
            start = endpoints[choice]
        else:
            finish = endpoints[choice]
    # A trail collection's file order need not match this hike's travel direction.
    # Assign endpoints using the hike's stage boundaries; preserve GPX geometry/order.
    first_stage = re.match(
        r"\d+", str({**routes[0].details, **routes[0].overrides}.get("stage", ""))
    )
    if (
        hike.start_stage is not None
        and hike.end_stage is not None
        and hike.start_stage != hike.end_stage
        and first_stage is not None
        and int(first_stage.group()) == hike.end_stage
    ):
        start, finish = finish, start
        labels = {"start": labels["finish"], "finish": labels["start"]}
    return {
        "preserve_order": details.get("preserve_order", False),
        "staged": staged,
        "completed": hike.status == HikeStatus.COMPLETED,
        "geojson": {"type": "FeatureCollection", "features": features},
        "bounds": [[west, min(p[1] for p in points)], [east, max(p[1] for p in points)]],
        "labels": labels,
        "start": start,
        "finish": finish,
        "circular": distance(start, finish) <= circular_threshold,
    }
