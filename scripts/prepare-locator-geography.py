"""Reduce Natural Earth polygon shapefiles to the locator's coordinate format."""

import argparse
import gzip
import json
from collections import defaultdict
from collections.abc import Iterator
from itertools import pairwise
from pathlib import Path
from struct import iter_unpack, unpack_from
from typing import TypedDict
from zipfile import ZipFile

Point = tuple[float, float]


class Region(TypedDict):
    names: dict[str, str]
    designation: str
    rings: list[list[Point]]


def fields(data: bytes) -> Iterator[dict[str, str]]:
    count, header, size = unpack_from("<IHH", data, 4)
    descriptors = []
    offset = 1
    for index in range(32, header - 1, 32):
        name = data[index : index + 11].split(b"\0")[0].decode()
        width = data[index + 16]
        descriptors.append((name, offset, offset + width))
        offset += width
    for index in range(count):
        record = data[header + index * size : header + (index + 1) * size]
        yield {
            name: record[start:end]
            .split(b"\0")[0]
            .decode("utf-8", errors="replace")
            .strip()
            for name, start, end in descriptors
        }


def polygons(data: bytes) -> Iterator[list[list[Point]]]:
    position = 100
    while position < len(data):
        _, length = unpack_from(">2i", data, position)
        record = data[position + 8 : position + 8 + 2 * length]
        position += 8 + 2 * length
        kind = unpack_from("<i", record)[0]
        if kind != 5:
            raise ValueError(f"Expected Polygon, received {kind}")
        rings, count = unpack_from("<2i", record, 36)
        starts = [*unpack_from(f"<{rings}i", record, 44), count]
        points = list(iter_unpack("<2d", record[44 + rings * 4 :]))
        yield [points[a:b] for a, b in pairwise(starts)]


def simplify(points: list[Point], tolerance: float) -> list[Point]:
    """Douglas–Peucker with bounded distance to a segment."""
    a, b = points[0], points[-1]
    dx, dy = b[0] - a[0], b[1] - a[1]
    length = dx * dx + dy * dy
    furthest = 0
    maximum = tolerance * tolerance
    for index, (x, y) in enumerate(points[1:-1], 1):
        fraction = ((x - a[0]) * dx + (y - a[1]) * dy) / length if length else 0
        along = min(1, max(0, fraction))
        distance = (x - a[0] - along * dx) ** 2 + (y - a[1] - along * dy) ** 2
        if distance > maximum:
            furthest, maximum = index, distance
    if furthest:
        return simplify(points[: furthest + 1], tolerance)[:-1] + simplify(
            points[furthest:], tolerance
        )
    return [a, b]


def read(
    path: Path, tolerance: float, country_key: str, *, decimals: int = 2
) -> Iterator[tuple[str, list[list[Point]], dict[str, str]]]:
    with ZipFile(path) as source:
        name = next(name[:-4] for name in source.namelist() if name.endswith(".dbf"))
        version = source.read(f"{name}.VERSION.txt").decode().strip()
        if version != "5.1.1":
            raise ValueError(f"Expected Natural Earth 5.1.1, received {version}")
        for row, rings in zip(
            fields(source.read(f"{name}.dbf")),
            polygons(source.read(f"{name}.shp")),
            strict=True,
        ):
            code = row[country_key]
            if len(code) != 2 or not code.isalpha():
                continue
            simplified = [simplify(ring, tolerance) for ring in rings]
            yield (
                code.upper(),
                [
                    [(round(x, decimals), round(y, decimals)) for x, y in ring[:-1]]
                    for ring in simplified
                    if len(ring) >= 4
                ],
                row,
            )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("countries", type=Path)
    parser.add_argument("regions", type=Path, nargs="?")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    if args.regions is None:
        route_countries: dict[str, list[list[Point]]] = defaultdict(list)
        for code, rings, _ in read(args.countries, 0.002, "ISO_A2_EH", decimals=3):
            route_countries[code].extend(rings)
        data = json.dumps(route_countries, separators=(",", ":"), sort_keys=True) + "\n"
        args.output.write_bytes(gzip.compress(data.encode(), mtime=0))
        return

    countries: dict[str, list[list[Point]]] = defaultdict(list)
    regions: dict[str, list[Region]] = defaultdict(list)
    for code, rings, _ in read(args.countries, 0.075, "ISO_A2_EH"):
        countries[code].extend(rings)
    for code, rings, row in read(args.regions, 0.065, "iso_a2"):
        if rings:
            names = {
                locale: name
                for locale in ("en", "sv", "cs")
                if (
                    name := row.get(f"name_{locale}")
                    or (row.get("name") if locale == "en" else None)
                )
            }
            designation = row.get("type_en", "").split("|", 1)[0].strip()
            regions[code].append(
                {"names": names, "designation": designation, "rings": rings}
            )
    for name, data in [("countries", countries), ("regions", regions)]:
        (args.output / f"{name}.json").write_text(
            json.dumps(data, separators=(",", ":"), sort_keys=True) + "\n"
        )


if __name__ == "__main__":
    main()
