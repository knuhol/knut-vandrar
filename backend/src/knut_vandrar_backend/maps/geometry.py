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
    if selection is None:
        selection = selected_tracks(db, hike)

    itinerary = select_itinerary(
        selection.routes, hike.start_stage, hike.end_stage, hike.route_direction
    )

    if not itinerary.stages:
        raise ValueError("Route template contains no stages")

    features: list[dict[str, Any]] = []
    files: list[tuple[str, bool]] = []
    points: list[RouteCoordinate] = []

    for stage in itinerary.stages:
        reverse_file = itinerary.reverse_file(stage)
        files.append((stage.digest, reverse_file))

        raw = track_bytes(media_root, stage.digest)
        lines = segments(raw, include_elevation=include_elevation)

        if reverse_file:
            lines.reverse()

            for line in lines:
                line.reverse()

        features.append(_stage_feature(stage, lines, itinerary.direction))

        for line in lines:
            points.extend(line)

    start, finish = points[0], points[-1]
    endpoint_distance = distance(start, finish)
    start_label = features[0]["properties"]["start"]
    finish_label = features[-1]["properties"]["end"]

    return {
        "completed": hike.status == HikeStatus.COMPLETED,
        "geojson": {"type": "FeatureCollection", "features": features},
        "bounds": bounds(points),
        "labels": {"start": start_label, "finish": finish_label},
        "start": start,
        "finish": finish,
        "circular": endpoint_distance <= circular_threshold_metres,
        "files": tuple(files),
    }


def distance(start: RouteCoordinate, end: RouteCoordinate) -> float:
    """Return surface distance in metres for [longitude, latitude, …] in degrees.

    Ignore any elevation so a GPX sample and a two-dimensional fix are comparable.
    """
    start_longitude, start_latitude_degrees = start[:2]
    end_longitude, end_latitude_degrees = end[:2]

    start_latitude = math.radians(start_latitude_degrees)
    end_latitude = math.radians(end_latitude_degrees)
    latitude_delta = end_latitude - start_latitude
    longitude_delta = math.radians(end_longitude - start_longitude)

    latitude_term = math.sin(latitude_delta / 2) ** 2
    longitude_scale = math.cos(start_latitude) * math.cos(end_latitude)
    longitude_term = longitude_scale * math.sin(longitude_delta / 2) ** 2
    haversine = latitude_term + longitude_term

    # Round-off near antipodal points can put the sine just above one.
    half_angle = math.asin(min(1, math.sqrt(haversine)))

    return EARTH_RADIUS_METRES * 2 * half_angle


def bounds(points: list[RouteCoordinate]) -> list[list[float]]:
    """Frame the shortest longitude span. The east edge may exceed 180 degrees."""
    if not points:
        raise ValueError("Cannot frame an empty route")

    wrapped_longitudes: set[float] = set()
    south = math.inf
    north = -math.inf

    for point in points:
        longitude, latitude = point[:2]
        wrapped_longitudes.add(longitude % 360)

        if latitude < south:
            south = latitude

        if latitude > north:
            north = latitude

    longitudes = sorted(wrapped_longitudes)
    gap_index = _largest_longitude_gap(longitudes)
    west_index = (gap_index + 1) % len(longitudes)

    west = longitudes[west_index]
    east = longitudes[gap_index]

    if east < west:
        east += 360

    if west > 180:
        west -= 360
        east -= 360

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

    if len(raw) > MAX_GPX_BYTES:
        raise ValueError(f"Invalid GPX asset {digest}")

    actual_digest = hashlib.sha256(raw).hexdigest()

    if actual_digest != digest:
        raise ValueError(f"Invalid GPX asset {digest}")

    return raw


def segments(data: bytes, *, include_elevation: bool = False) -> list[TrackSegment]:
    """Validate GPX before reading the disconnected lines in file order."""
    root, _ = parse_gpx(data)

    return track_segments(root, include_elevation=include_elevation)


def track_segments(root: Element, *, include_elevation: bool) -> list[TrackSegment]:
    """Read map geometry from an already validated GPX document."""
    track_lines: list[TrackSegment] = []
    segment_elements = root.findall(f".//{NS}trkseg")

    for segment in segment_elements:
        point_elements = segment.findall(NS + "trkpt")
        coordinates = [
            _track_point(point, include_elevation=include_elevation) for point in point_elements
        ]

        if len(coordinates) < 2:
            raise ValueError("GPX contains an empty or single-point segment")

        for coordinate in coordinates:
            latitude = coordinate[1]

            if abs(latitude) > WEB_MERCATOR_LIMIT_DEGREES:
                raise ValueError("Route exceeds the Web Mercator latitude limit")

        track_lines.append(coordinates)

    if not track_lines:
        raise ValueError("No track segments in GPX")

    return track_lines


def _track_point(point: Element, *, include_elevation: bool) -> RouteCoordinate:
    longitude = float(point.attrib["lon"])
    latitude = float(point.attrib["lat"])
    coordinates = [longitude, latitude]

    if not include_elevation:
        return coordinates

    elevation = point.findtext(NS + "ele")
    if elevation is None:
        return coordinates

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
    widest_gap = -math.inf
    gap_index = 0

    for index, longitude in enumerate(longitudes):
        next_index = (index + 1) % len(longitudes)
        next_longitude = longitudes[next_index]

        if next_index == 0:
            next_longitude += 360

        gap = next_longitude - longitude

        if gap >= widest_gap:
            widest_gap = gap
            gap_index = index

    return gap_index
