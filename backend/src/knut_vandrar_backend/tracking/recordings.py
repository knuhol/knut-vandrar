"""Parse recorded GPX and retain its original segments and eligible timed evidence."""

import hashlib
import math
import re
from dataclasses import dataclass
from datetime import datetime
from functools import cached_property, lru_cache
from pathlib import Path, PurePosixPath

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.hikes.lifecycle import tracking_window
from knut_vandrar_backend.maps.geometry import track_bytes
from knut_vandrar_backend.maps.progress import route_metrics
from knut_vandrar_backend.media.transactions import protect_transaction
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tracking import GarminPoint, HikeRecordedFile, ObservationSource
from knut_vandrar_backend.tracking.garmin import Fix
from knut_vandrar_backend.tracks.gpx import NS, parse_gpx, recording_time, store, track_path
from knut_vandrar_backend.tracks.import_zip import read_gpx_archive


@dataclass(frozen=True)
class RecordedPoint:
    coordinates: list[float]
    recorded_at: datetime | None

    def in_window(self, start: datetime | None, end: datetime | None) -> bool:
        if self.recorded_at is None:
            return True
        return (start is None or self.recorded_at >= start) and (
            end is None or self.recorded_at <= end
        )


@dataclass(frozen=True)
class RecordingPart:
    name: str
    filename: str
    data: bytes
    segments: list[list[RecordedPoint]]

    @cached_property
    def digest(self) -> str:
        return hashlib.sha256(self.data).hexdigest()


@dataclass(frozen=True)
class RecordingRead:
    parts: list[RecordingPart]
    duplicates: int
    filenames: list[str]
    overlapping_recordings: bool = False


def read_part(filename: str, data: bytes) -> RecordingPart:
    root, _ = parse_gpx(data)
    segments = []
    for element in root.findall(f".//{NS}trkseg"):
        segment = []
        for point in element.findall(NS + "trkpt"):
            coordinates = [float(point.attrib["lon"]), float(point.attrib["lat"])]
            raw_height = point.findtext(NS + "ele")
            elevation = float(raw_height) if raw_height else None
            if elevation is not None and math.isfinite(elevation):
                coordinates.append(elevation)
            segment.append(RecordedPoint(coordinates, recording_time(point)))
        if segment:
            segments.append(segment)
    name = root.findtext(f"{NS}metadata/{NS}name") or root.findtext(f"{NS}trk/{NS}name")
    return RecordingPart(name or "", filename, data, segments)


def recording_order(parts: list[RecordingPart]) -> tuple[list[RecordingPart], bool]:
    if len(parts) < 2:
        return parts, False
    intervals = []
    for part in parts:
        times = [point.recorded_at for line in part.segments for point in line if point.recorded_at]
        if times:
            intervals.append((min(times), max(times), part))
    intervals.sort(key=lambda interval: interval[0])
    distinct_starts: dict[datetime, set[str]] = {}
    overlaps = False
    latest_end = None
    seen: set[str] = set()
    for start, end, part in intervals:
        digest = part.digest
        distinct_starts.setdefault(start, set()).add(digest)
        if digest in seen:
            continue
        seen.add(digest)
        if latest_end is not None and start < latest_end:
            overlaps = True
        latest_end = max(latest_end, end) if latest_end is not None else end
    if len(intervals) == len(parts) and all(
        len(digests) == 1 for digests in distinct_starts.values()
    ):
        return [part for _, _, part in intervals], overlaps

    numbered: dict[int, RecordingPart] = {}
    for part in parts:
        match = re.fullmatch(r"([0-9]{1,9})_.+\.gpx", PurePosixPath(part.filename).name, re.I)
        if match is None or int(match[1]) in numbered:
            raise ValueError(
                "Recording order is ambiguous. Include distinct first trackpoint timestamps "
                "or give each GPX file a unique numeric prefix, such as 001_route.gpx."
            )
        numbered[int(match[1])] = part
    return [numbered[number] for number in sorted(numbered)], overlaps


def read_recording(filename: str, data: bytes) -> RecordingRead:
    if not filename.lower().endswith((".zip", ".gpx")):
        raise ValueError("Upload an actual GPX file or a ZIP of GPX files.")
    members = read_gpx_archive(data) if filename.lower().endswith(".zip") else {filename: data}
    result: dict[str, RecordingPart] = {}
    parts, overlaps = recording_order([read_part(name, raw) for name, raw in members.items()])
    duplicates = 0
    for part in parts:
        digest = part.digest
        if digest in result:
            duplicates += sum(map(len, part.segments))
        else:
            result[digest] = part
    return RecordingRead(
        list(result.values()), duplicates, [part.filename for part in parts], overlaps
    )


def recorded_fixes(parts: list[RecordingPart]) -> list[Fix]:
    points: dict[str, Fix] = {}
    for part in parts:
        for index, segment in enumerate(part.segments):
            for point in segment:
                stamp = point.recorded_at
                if stamp is None:
                    continue
                x, y, *height = point.coordinates
                key = hashlib.sha256(f"{stamp}:{x}:{y}".encode()).hexdigest()
                points.setdefault(
                    key,
                    Fix(
                        f"recorded:{key}",
                        stamp,
                        stamp,
                        {
                            "recording_segment": f"{part.digest}:{index}",
                            "coordinates": [x, y],
                            "elevation": height[0] if height else None,
                            "valid": True,
                            "event": "",
                        },
                    ),
                )
    return sorted(points.values(), key=lambda fix: fix.recorded_at)


def replace_imported_points(
    db: Session, hike: Hike, source: ObservationSource, fixes: list[Fix]
) -> None:
    db.execute(
        delete(GarminPoint).where(GarminPoint.hike_id == hike.id, GarminPoint.source == source)
    )
    unique = {fix.source_id: fix for fix in fixes}
    for fix in unique.values():
        key = fix.source_id if source == "recorded" else f"mapshare:{fix.source_id}"
        db.add(
            GarminPoint(
                hike_id=hike.id,
                source_id=key,
                source=source,
                recorded_at=fix.recorded_at,
                retrieved_at=fix.retrieved_at,
                data=fix.data,
            )
        )


def replace_recording(db: Session, hike: Hike, parts: list[RecordingPart], root: Path) -> list[Fix]:
    if parts:
        protect_transaction(db, root)
    db.execute(delete(HikeRecordedFile).where(HikeRecordedFile.hike_id == hike.id))
    for position, part in enumerate(parts):
        db.add(
            HikeRecordedFile(
                hike_id=hike.id,
                position=position,
                filename=part.filename,
                digest=store(root, part.data),
            )
        )
    fixes = recorded_fixes(parts)
    replace_imported_points(db, hike, "recorded", fixes)
    db.flush()
    return fixes


def _geometry(
    root: Path,
    digests: tuple[str, ...],
    start: datetime | None,
    end: datetime | None,
) -> list[list[list[float]]]:
    lines = []
    for digest in digests:
        part = read_part("", track_bytes(root, digest))
        for segment in part.segments:
            current = []
            for point in segment:
                if point.in_window(start, end):
                    current.append(point.coordinates)
                elif current:
                    lines.append(current)
                    current = []
            if current:
                lines.append(current)
    return lines


def _recorded_digests(db: Session, hike: Hike) -> tuple[str, ...]:
    return tuple(
        db.scalars(
            select(HikeRecordedFile.digest)
            .where(HikeRecordedFile.hike_id == hike.id)
            .order_by(HikeRecordedFile.position)
        )
    )


def recording_geometry(db: Session, hike: Hike, root: Path) -> list[list[list[float]]]:
    return _geometry(root, _recorded_digests(db, hike), *tracking_window(hike))


@dataclass(frozen=True)
class RecordingMeasurements:
    endpoints: tuple[tuple[float, ...], tuple[float, ...]] | None
    metrics: tuple[float, float | None] | None


@lru_cache(maxsize=32)
def _measurements(
    root: Path,
    files: tuple[tuple[str, int, int, int], ...],
    start: datetime | None,
    end: datetime | None,
) -> RecordingMeasurements:
    # Cache only the small summary. The parsed points are released after measurement.
    lines = _geometry(root, tuple(digest for digest, *_ in files), start, end)
    endpoints = (tuple(lines[0][0]), tuple(lines[-1][-1])) if lines else None
    return RecordingMeasurements(
        endpoints,
        route_metrics(lines) if any(len(line) > 1 for line in lines) else None,
    )


def recording_measurements(db: Session, hike: Hike, root: Path) -> RecordingMeasurements:
    files = []
    for digest in _recorded_digests(db, hike):
        try:
            asset = track_path(root, digest).stat()
        except FileNotFoundError as error:
            raise ValueError(f"Missing GPX asset {digest}") from error
        files.append((digest, asset.st_ino, asset.st_size, asset.st_mtime_ns))
    return _measurements(root, tuple(files), *tracking_window(hike))
