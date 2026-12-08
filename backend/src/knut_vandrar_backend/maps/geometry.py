"""Lossless GPX-to-GeoJSON conversion independent of any map renderer."""

import hashlib
import math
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
from knut_vandrar_backend.tracks.itinerary import select_itinerary
from knut_vandrar_backend.tracks.metadata import stage_label
from knut_vandrar_backend.tracks.selection import validate_selection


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
        .order_by(TrackRoute.position)
    )
    return SelectedTracks(collection, tuple(rows))


def track_bytes(media_root: Path, digest: str) -> bytes:
    try:
        with track_path(media_root, digest).open("rb") as file:
            raw = file.read(MAX_GPX_BYTES + 1)
    except FileNotFoundError as error:
        raise ValueError(f"Missing GPX asset {digest}") from error
    if len(raw) > MAX_GPX_BYTES or hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError(f"Invalid GPX asset {digest}")
    return raw


def route_data(
    db: Session,
    hike: Hike,
    media_root: Path,
    circular_threshold: float,
    *,
    include_elevation: bool = False,
    selection: SelectedTracks | None = None,
) -> dict[str, Any]:
    selected = selection if selection is not None else selected_tracks(db, hike)
    itinerary = select_itinerary(
        selected.routes, hike.start_stage, hike.end_stage, hike.route_direction
    )
    if not itinerary.stages:
        raise ValueError("Route template contains no stages")

    features: list[dict[str, Any]] = []
    files = []
    for stage in itinerary.stages:
        reverse = itinerary.reverse_file(stage)
        files.append((stage.digest, reverse))
        lines = segments(track_bytes(media_root, stage.digest), include_elevation=include_elevation)
        if reverse:
            lines = [line[::-1] for line in lines[::-1]]
        fields = {**stage.details, **stage.overrides}
        start_name, end_name = fields.get("start"), fields.get("end")
        if itinerary.direction == "backward":
            start_name, end_name = end_name, start_name
        features.append(
            {
                "type": "Feature",
                "properties": {
                    "sourceId": stage.source_id,
                    "stage": fields.get("stage"),
                    "label": stage_label(fields.get("stage"), start_name, end_name),
                    "route_name": fields.get("route_name"),
                    "track_id": stage.id,
                    "start": start_name,
                    "end": end_name,
                },
                "geometry": {"type": "MultiLineString", "coordinates": lines},
            }
        )
    points = [p for f in features for line in f["geometry"]["coordinates"] for p in line]
    start, finish = points[0], points[-1]
    return {
        "completed": hike.status == HikeStatus.COMPLETED,
        "geojson": {"type": "FeatureCollection", "features": features},
        "bounds": bounds(points),
        "labels": {
            "start": features[0]["properties"]["start"],
            "finish": features[-1]["properties"]["end"],
        },
        "start": start,
        "finish": finish,
        "circular": distance(start, finish) <= circular_threshold,
        "files": tuple(files),
    }


def bounds(points: list[list[float]]) -> list[list[float]]:
    # Unwrap longitude for framing at the antimeridian; preserve original coordinates.
    longitudes = sorted({point[0] % 360 for point in points})
    gaps = [
        (longitudes[(i + 1) % len(longitudes)] + (360 if i == len(longitudes) - 1 else 0) - lon, i)
        for i, lon in enumerate(longitudes)
    ]
    _, gap_index = max(gaps)
    west = longitudes[(gap_index + 1) % len(longitudes)]
    east = longitudes[gap_index] + (360 if longitudes[gap_index] < west else 0)
    if west > 180:
        west, east = west - 360, east - 360
    return [[west, min(p[1] for p in points)], [east, max(p[1] for p in points)]]
