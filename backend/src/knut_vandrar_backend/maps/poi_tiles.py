"""Read POI points and water polygons from OpenMapTiles vector tiles."""

import gzip
import json
from collections.abc import Iterator
from functools import lru_cache
from http.client import HTTPMessage
from io import BytesIO
from math import asinh, atan, degrees, floor, pi, radians, sinh, tan
from typing import IO
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from knut_vandrar_backend.maps.config import load_config

MAX_TILE_BYTES = 750_000
MAX_UNCOMPRESSED_BYTES = 8_000_000
MERCATOR_LIMIT = 85.05112878
USER_AGENT = "Knut-vandrar overnight lookup (https://knut.vandrar.se)"


def _https_origin(url: str) -> tuple[str, int]:
    parsed = urlsplit(url)
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or parsed.username is not None
        or parsed.password is not None
    ):
        raise ValueError("Map tile URLs must use HTTPS without credentials")

    return parsed.hostname, parsed.port or 443


class _SameOriginRedirects(HTTPRedirectHandler):
    def redirect_request(
        self, req: Request, fp: IO[bytes], code: int, msg: str, headers: HTTPMessage, newurl: str
    ) -> Request | None:
        if _https_origin(newurl) != _https_origin(req.full_url):
            raise ValueError("Cross-origin map tile redirects are not allowed")

        return super().redirect_request(req, fp, code, msg, headers, newurl)


_opener = build_opener(_SameOriginRedirects())


def read_url(url: str) -> bytes:
    _https_origin(url)
    request = Request(url, headers={"User-Agent": USER_AGENT})
    with _opener.open(request, timeout=8) as response:
        data = bytes(response.read(MAX_TILE_BYTES + 1))
    if len(data) > MAX_TILE_BYTES:
        raise ValueError("Map tile exceeds download limit")
    if data.startswith(b"\x1f\x8b"):
        with gzip.GzipFile(fileobj=BytesIO(data)) as compressed:
            data = compressed.read(MAX_UNCOMPRESSED_BYTES + 1)
        if len(data) > MAX_UNCOMPRESSED_BYTES:
            raise ValueError("Map tile exceeds decompression limit")

    return data


@lru_cache(maxsize=2)
def tile_index(day: int) -> tuple[str, int]:
    _, style, _ = load_config()
    source = style["sources"]["openmaptiles"]["url"]
    data = json.loads(read_url(source))
    template, zoom = data["tiles"][0], data["maxzoom"]
    if (
        not isinstance(template, str)
        or _https_origin(template) != _https_origin(source)
        or not all(marker in urlsplit(template).path for marker in ("{z}", "{x}", "{y}"))
        or type(zoom) is not int
        or zoom < 0
    ):
        raise ValueError("Invalid map tile index")

    return template, min(zoom, 14)


def _varint(raw: bytes, index: int) -> tuple[int, int]:
    value = 0
    for shift in range(0, 70, 7):
        if index >= len(raw):
            break

        byte = raw[index]
        index += 1
        value |= (byte & 127) << shift
        if byte < 128:
            return value, index

    raise ValueError("Invalid map tile varint")


def _fields(raw: bytes) -> Iterator[tuple[int, int | bytes]]:
    index = 0
    while index < len(raw):
        key, index = _varint(raw, index)
        wire = key & 7
        if wire == 0:
            value, index = _varint(raw, index)
            yield key >> 3, value
            continue
        if wire == 2:
            length, index = _varint(raw, index)
        elif wire == 1:
            length = 8
        elif wire == 5:
            length = 4
        else:
            raise ValueError("Invalid map tile field")

        end = index + length
        if end > len(raw):
            raise ValueError("Truncated map tile")

        yield key >> 3, raw[index:end]
        index = end


def _packed(raw: bytes) -> Iterator[int]:
    index = 0
    while index < len(raw):
        value, index = _varint(raw, index)
        yield value


def _poi_points(
    raw: bytes, layer_name: bytes = b"poi"
) -> Iterator[tuple[int, int, int, dict[str, str], int | None]]:
    for number, layer in _fields(raw):
        if number != 3 or not isinstance(layer, bytes):
            continue

        fields = list(_fields(layer))
        if (1, layer_name) not in fields:
            continue

        keys = [
            value.decode() for field, value in fields if field == 3 and isinstance(value, bytes)
        ]
        values = [
            next(
                (
                    tag.decode()
                    for kind, tag in _fields(value)
                    if kind == 1 and isinstance(tag, bytes)
                ),
                "",
            )
            for field, value in fields
            if field == 4 and isinstance(value, bytes)
        ]
        extent = next(
            (value for field, value in fields if field == 5 and isinstance(value, int)), 4096
        )
        if extent <= 0:
            raise ValueError("Invalid map tile extent")

        for field, feature in fields:
            if field != 2 or not isinstance(feature, bytes):
                continue

            attributes = dict(_fields(feature))
            identifier = attributes.get(1)
            tags = attributes.get(2, b"")
            geometry = attributes.get(4, b"")
            if (
                attributes.get(3) != 1
                or not isinstance(tags, bytes)
                or not isinstance(geometry, bytes)
            ):
                continue

            tags_iterator = _packed(tags)
            properties = {
                keys[key]: values[value]
                for key, value in zip(tags_iterator, tags_iterator, strict=True)
                if keys[key] in {"name", "class", "subclass", "name:en", "name:sv", "name:cs"}
            }
            feature_id = None
            if isinstance(identifier, int):
                feature_id = identifier

            commands = _packed(geometry)
            command = next(commands, 0)
            if command & 7 != 1:
                continue

            x = y = 0
            for _ in range(command >> 3):
                dx, dy = next(commands, None), next(commands, None)
                if dx is None or dy is None:
                    raise ValueError("Truncated POI geometry")

                x += (dx >> 1) ^ -(dx & 1)
                y += (dy >> 1) ^ -(dy & 1)
                # Keep each POI in its own tile, excluding copies in adjacent tile buffers.
                if 0 <= x < extent and 0 <= y < extent:
                    yield (
                        x,
                        y,
                        extent,
                        properties,
                        feature_id,
                    )


def _fractional_tile_position(lat: float, lon: float, zoom: int) -> tuple[float, float]:
    size = 1 << zoom
    limited = min(MERCATOR_LIMIT, max(-MERCATOR_LIMIT, lat))
    x = (lon + 180) / 360 * size % size
    y = (1 - asinh(tan(radians(limited))) / pi) / 2 * size

    return x, min(size - 1e-8, max(0, y))


def tile_position(lat: float, lon: float, zoom: int) -> tuple[int, int]:
    x, y = _fractional_tile_position(lat, lon, zoom)

    return floor(x), floor(y)


@lru_cache(maxsize=64)
def _read_tile(template: str, zoom: int, x: int, y: int) -> bytes:
    url = template.replace("{z}", str(zoom)).replace("{x}", str(x)).replace("{y}", str(y))

    return read_url(url)


@lru_cache(maxsize=128)
def read_poi_tile(
    template: str, zoom: int, x: int, y: int, layer_name: bytes = b"poi"
) -> tuple[tuple[list[float], dict[str, str], int | None], ...]:
    size = 1 << zoom

    return tuple(
        (
            [
                (x + px / extent) / size * 360 - 180,
                degrees(atan(sinh(pi * (1 - 2 * (y + py / extent) / size)))),
            ],
            tags,
            identifier,
        )
        for px, py, extent, tags, identifier in _poi_points(
            _read_tile(template, zoom, x, y), layer_name
        )
    )


type Ring = tuple[tuple[int, int], ...]


def _polygon_rings(geometry: bytes) -> Iterator[Ring]:
    commands = iter(_packed(geometry))
    x = y = 0
    ring: list[tuple[int, int]] = []
    for command in commands:
        operation, count = command & 7, command >> 3
        if operation in (1, 2) and count and (operation != 1 or (count == 1 and not ring)):
            for _ in range(count):
                dx, dy = next(commands, None), next(commands, None)
                if dx is None or dy is None:
                    raise ValueError("Truncated water geometry")

                x += (dx >> 1) ^ -(dx & 1)
                y += (dy >> 1) ^ -(dy & 1)
                ring.append((x, y))
        elif operation == 7 and count == 1 and len(ring) >= 3:
            yield tuple(ring)
            ring = []
        else:
            raise ValueError("Invalid water polygon")
    if ring:
        raise ValueError("Unclosed water polygon")


@lru_cache(maxsize=128)
def _water_polygons(
    template: str, zoom: int, x: int, y: int
) -> tuple[int, tuple[tuple[Ring, ...], ...]]:
    for number, layer in _fields(_read_tile(template, zoom, x, y)):
        if number != 3 or not isinstance(layer, bytes):
            continue

        fields = list(_fields(layer))
        if (1, b"water") not in fields:
            continue

        extent = next(
            (value for field, value in fields if field == 5 and isinstance(value, int)), 4096
        )
        if extent <= 0:
            raise ValueError("Invalid water tile extent")

        polygons = []
        for field, raw in fields:
            if field == 2 and isinstance(raw, bytes):
                feature = dict(_fields(raw))
                geometry = feature.get(4)
                if feature.get(3) == 3 and isinstance(geometry, bytes):
                    polygons.append(tuple(_polygon_rings(geometry)))

        return extent, tuple(polygons)

    return 4096, ()


def _inside_ring(x: float, y: float, ring: Ring) -> bool:
    inside = False
    previous = ring[-1]
    for current in ring:
        ax, ay = previous
        bx, by = current
        if (ay > y) != (by > y) and x < ax + (y - ay) * (bx - ax) / (by - ay):
            inside = not inside

        previous = current

    return inside


def is_water(template: str, zoom: int, latitude: float, longitude: float) -> bool:
    """Check mapped surface water at a coordinate, respecting islands and polygon holes."""
    if abs(latitude) > MERCATOR_LIMIT:
        raise ValueError("Coordinate is outside map tile coverage")

    world_x, world_y = _fractional_tile_position(latitude, longitude, zoom)
    x, y = floor(world_x), floor(world_y)
    extent, polygons = _water_polygons(template, zoom, x, y)
    px, py = (world_x - x) * extent, (world_y - y) * extent

    return any(sum(_inside_ring(px, py, ring) for ring in polygon) % 2 for polygon in polygons)
