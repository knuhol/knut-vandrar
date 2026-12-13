"""Lossless GPX-to-GeoJSON conversion independent of any map renderer."""

import hashlib
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from xml.etree.ElementTree import Element

from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.models.enums import HikeStatus, RouteDirection
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.track import TrackCollection, TrackRoute
from knut_vandrar_backend.tracks.gpx import MAX_GPX_BYTES, NS, parse_gpx, track_path
from knut_vandrar_backend.tracks.itinerary import select_itinerary
from knut_vandrar_backend.tracks.metadata import stage_label
from knut_vandrar_backend.tracks.selection import validate_selection

EARTH_RADIUS_METRES = 6_371_008.8
WEB_MERCATOR_LIMIT_DEGREES = 85.05112878

type RouteCoordinate = list[float]
type TrackSegment = list[RouteCoordinate]


@dataclass(frozen=True)
class SelectedTracks:
    collection: TrackCollection
    routes: tuple[TrackRoute, ...]


def route_data(
    db: Session,
    hike: Hike,
    media_root: Path,
    circular_threshold_metres: float,
    *,
    include_elevation: bool = False,
    selection: SelectedTracks | None = None,
) -> dict[str, Any]:
    """Return stages in hiking order, preserving every GPX segment boundary."""
    selected = selection if selection is not None else selected_tracks(db, hike)
    itinerary = select_itinerary(
        selected.routes, hike.start_stage, hike.end_stage, hike.route_direction
    )

    if not itinerary.stages:
        raise ValueError("Route template contains no stages")

    features: list[dict[str, Any]] = []
    files: list[tuple[str, bool]] = []
    points: list[RouteCoordinate] = []

    for stage in itinerary.stages:
        reverse = itinerary.reverse_file(stage)
        files.append((stage.digest, reverse))
        raw = track_bytes(media_root, stage.digest)
        lines = segments(raw, include_elevation=include_elevation)

        if reverse:
            lines = [line[::-1] for line in reversed(lines)]

        features.append(_stage_feature(stage, lines, itinerary.direction))

        for line in lines:
            points.extend(line)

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
        "circular": distance(start, finish) <= circular_threshold_metres,
        "files": tuple(files),
    }


def distance(start: RouteCoordinate, end: RouteCoordinate) -> float:
    """Return surface distance in metres for [longitude, latitude, …] in degrees.

    Ignore any elevation so a GPX sample and a two-dimensional fix are comparable.
    """
    start_latitude = math.radians(start[1])
    end_latitude = math.radians(end[1])
    latitude_delta = end_latitude - start_latitude
    longitude_delta = math.radians(end[0] - start[0])

    haversine = (
        math.sin(latitude_delta / 2) ** 2
        + math.cos(start_latitude) * math.cos(end_latitude) * math.sin(longitude_delta / 2) ** 2
    )
    half_angle = math.asin(min(1, math.sqrt(haversine)))

    return EARTH_RADIUS_METRES * 2 * half_angle


def bounds(points: list[RouteCoordinate]) -> list[list[float]]:
    """Frame the shortest longitude span. The east edge may exceed 180 degrees."""
    longitudes = sorted({point[0] % 360 for point in points})
    gap_index = _largest_longitude_gap(longitudes)
    west = longitudes[(gap_index + 1) % len(longitudes)]
    east = longitudes[gap_index]

    if east < west:
        east += 360

    if west > 180:
        west, east = west - 360, east - 360

    south = min(point[1] for point in points)
    north = max(point[1] for point in points)

    return [[west, south], [east, north]]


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
    """Reject missing, oversized or digest-mismatched assets before parsing GPX."""
    try:
        with track_path(media_root, digest).open("rb") as file:
            raw = file.read(MAX_GPX_BYTES + 1)
    except FileNotFoundError as error:
        raise ValueError(f"Missing GPX asset {digest}") from error
    if len(raw) > MAX_GPX_BYTES or hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError(f"Invalid GPX asset {digest}")

    return raw


def segments(data: bytes, *, include_elevation: bool = False) -> list[TrackSegment]:
    """Validate GPX before reading the disconnected lines in file order."""
    root, _ = parse_gpx(data)

    return track_segments(root, include_elevation=include_elevation)


def track_segments(root: Element, *, include_elevation: bool) -> list[TrackSegment]:
    """Read map geometry from an already validated GPX document."""
    result: list[TrackSegment] = []

    for segment in root.findall(f".//{NS}trkseg"):
        points = [
            _track_point(point, include_elevation=include_elevation)
            for point in segment.findall(NS + "trkpt")
        ]

        if len(points) < 2:
            raise ValueError("GPX contains an empty or single-point segment")
        if any(abs(point[1]) > WEB_MERCATOR_LIMIT_DEGREES for point in points):
            raise ValueError("Route exceeds the Web Mercator latitude limit")

        result.append(points)

    if not result:
        raise ValueError("No track segments in GPX")

    return result


def _track_point(point: Element, *, include_elevation: bool) -> RouteCoordinate:
    coordinates = [float(point.attrib["lon"]), float(point.attrib["lat"])]
    elevation = point.findtext(NS + "ele")

    if include_elevation and elevation is not None:
        height = float(elevation)
        if math.isfinite(height):
            coordinates.append(height)

    return coordinates


def _stage_feature(
    stage: TrackRoute, lines: list[TrackSegment], direction: RouteDirection
) -> dict[str, Any]:
    """Labels follow itinerary direction even when a file was recorded backwards."""
    fields = {**stage.details, **stage.overrides}
    start_name, end_name = fields.get("start"), fields.get("end")

    if direction == RouteDirection.BACKWARD:
        start_name, end_name = end_name, start_name

    return {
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


def _largest_longitude_gap(longitudes: list[float]) -> int:
    """Exclude the widest gap, choosing the last index on ties for stable framing."""
    gaps = []

    for index, longitude in enumerate(longitudes):
        next_index = (index + 1) % len(longitudes)
        next_longitude = longitudes[next_index]
        if next_index == 0:
            next_longitude += 360
        gaps.append((next_longitude - longitude, index))

    _, gap_index = max(gaps)

    return gap_index
