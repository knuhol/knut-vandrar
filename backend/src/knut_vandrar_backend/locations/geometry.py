"""One WGS84 polygon for map display and inclusive Garmin matching."""

import json
import math
from typing import Any

from shapely import Point, Polygon
from shapely.affinity import scale

RADIUS_M = 6_371_008.8
METRES_PER_DEGREE = math.radians(RADIUS_M)
Ring = list[tuple[float, float]]


def unwrap(ring: list[list[float]], origin: float) -> Ring:
    points = []
    previous = origin
    for lon, lat in ring:
        x = lon + 360 * round((previous - lon) / 360)
        points.append((x, lat))
        previous = x

    return points


def shape(data: dict[str, Any]) -> Polygon:
    rings = data["coordinates"]
    outer = unwrap(rings[0], rings[0][0][0])
    holes = [unwrap(ring, outer[0][0]) for ring in rings[1:]]

    return Polygon(outer, holes)


def covers(data: dict[str, Any], lon: float, lat: float) -> bool:
    boundary = shape(data)
    x = lon + 360 * round((boundary.centroid.x - lon) / 360)

    return bool(boundary.covers(Point(x, lat)))


def ring_area(ring: list[tuple[float, ...]]) -> float:
    # Spherical area integral, with longitudes continuous across the date line.
    total = sum(
        math.radians(x2 - x1) * (math.sin(math.radians(y1)) + math.sin(math.radians(y2)))
        for (x1, y1), (x2, y2) in zip(ring, ring[1:], strict=False)
    )
    return abs(total) * RADIUS_M**2 / 2


def valid_position(point: Any) -> bool:
    if (
        not isinstance(point, list)
        or len(point) != 2
        or any(type(n) not in (int, float) for n in point)
    ):
        return False

    return bool(-180 <= point[0] <= 180 and -90 <= point[1] <= 90)


def read_polygon(content: bytes, optimize: bool) -> tuple[dict[str, Any], float]:
    try:
        data = json.loads(content)
    except (ValueError, RecursionError) as error:
        raise ValueError("Invalid GeoJSON file.") from error
    if isinstance(data, dict) and data.get("type") == "FeatureCollection":
        features = data.get("features")
        if not isinstance(features, list) or len(features) != 1:
            raise ValueError("Select exactly one polygon.")
        data = features[0]
    if isinstance(data, dict) and data.get("type") == "Feature":
        data = data.get("geometry")
    if not isinstance(data, dict) or data.get("type") != "Polygon":
        raise ValueError("Select one GeoJSON Polygon.")
    rings = data.get("coordinates")
    if not isinstance(rings, list) or not rings:
        raise ValueError("Missing polygon coordinates.")
    for ring in rings:
        if (
            not isinstance(ring, list)
            or len(ring) < 4
            or ring[0] != ring[-1]
            or not all(map(valid_position, ring))
        ):
            raise ValueError("Use closed rings of longitude and latitude pairs.")
    geometry = {"type": "Polygon", "coordinates": rings}
    polygon = shape(geometry)
    if not polygon.is_valid or polygon.is_empty:
        raise ValueError("Invalid polygon boundary.")
    if optimize:
        # A local metric projection keeps the 10 m tolerance meaningful at Nordic latitudes.
        x_scale = METRES_PER_DEGREE * math.cos(math.radians(polygon.centroid.y))
        projected = scale(polygon, x_scale, METRES_PER_DEGREE, origin=(0, 0))
        simple = projected.simplify(10, preserve_topology=True)
        result = scale(simple, 1 / x_scale, 1 / METRES_PER_DEGREE, origin=(0, 0))
        if not isinstance(result, Polygon) or result.is_empty or not result.is_valid:
            raise ValueError("Optimization produced an invalid polygon.")
        geometry["coordinates"] = [
            [[((x + 180) % 360) - 180, y] for x, y in ring.coords]
            for ring in (result.exterior, *result.interiors)
        ]
        polygon = shape(geometry)
        if not polygon.is_valid or polygon.is_empty:
            raise ValueError("Optimization produced an invalid polygon.")

    area = ring_area(list(polygon.exterior.coords)) - sum(
        ring_area(list(r.coords)) for r in polygon.interiors
    )
    if area <= 0:
        raise ValueError("The polygon must enclose an area.")

    return geometry, area
