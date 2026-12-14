"""Parse recorded GPX and retain its original segments and eligible timed evidence."""

import hashlib
import math
import re
from collections import Counter
from dataclasses import dataclass
from datetime import datetime
from functools import cached_property
from pathlib import Path, PurePosixPath
from uuid import UUID

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.maps.geometry import track_bytes
from knut_vandrar_backend.maps.progress import route_metrics
from knut_vandrar_backend.media.transactions import protect_transaction
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tracking import HikeNormalizedEvidence, HikeRecordedFile
from knut_vandrar_backend.tracking.garmin import Fix, utc
from knut_vandrar_backend.tracks.gpx import NS, parse_gpx, recording_time, store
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

    @cached_property
    def first_at(self) -> datetime | None:
        return min(
            (point.recorded_at for line in self.segments for point in line if point.recorded_at),
            default=None,
        )

    @property
    def point_count(self) -> int:
        return sum(map(len, self.segments))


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

            elevation = None
            if raw_height:
                elevation = float(raw_height)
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

        if latest_end is not None:
            latest_end = max(latest_end, end)
        else:
            latest_end = end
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


def recording_members(filename: str, data: bytes) -> dict[str, bytes]:
    if not filename.lower().endswith((".zip", ".gpx")):
        raise ValueError("Upload an actual GPX file or a ZIP of GPX files.")

    if filename.lower().endswith(".zip"):
        return read_gpx_archive(data)

    return {filename: data}


def read_members(members: dict[str, bytes]) -> RecordingRead:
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
                elevation = None
                if height:
                    elevation = height[0]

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
                            "elevation": elevation,
                            "valid": True,
                            "event": "",
                        },
                    ),
                )

    return sorted(points.values(), key=lambda fix: (fix.recorded_at, fix.source_id))


def recorded_files(db: Session, hike_id: UUID) -> list[HikeRecordedFile]:
    return list(
        db.scalars(
            select(HikeRecordedFile)
            .where(HikeRecordedFile.hike_id == hike_id)
            .order_by(HikeRecordedFile.position)
        )
    )


def stored_recordings(
    db: Session, hike_id: UUID, root: Path, files: list[HikeRecordedFile] | None = None
) -> list[RecordingPart]:
    if files is None:
        rows = recorded_files(db, hike_id)
    else:
        rows = files

    return [read_part(row.filename, track_bytes(root, row.digest)) for row in rows]


def identical_recording(members: dict[str, bytes], files: list[HikeRecordedFile]) -> int | None:
    """Return duplicate points for a valid equivalent repackage without parsing GPX."""
    digests = {name: hashlib.sha256(raw).hexdigest() for name, raw in members.items()}
    counts = Counter(digests.values())
    known = {row.digest: row for row in files}
    if counts.keys() != known.keys() or not all(row.point_count is not None for row in files):
        return None
    if len(digests) > 1:
        starts = {digest: row.first_at for digest, row in known.items()}
        if all(at is not None for at in starts.values()) and (
            len(set(starts.values())) == len(starts)
        ):
            ordered = [
                digest
                for _, digest in sorted(
                    (utc(start), digest) for digest, start in starts.items() if start is not None
                )
                for _ in range(counts[digest])
            ]
        else:
            numbered = {}
            for name, digest in digests.items():
                match = re.fullmatch(r"([0-9]{1,9})_.+\.gpx", PurePosixPath(name).name, re.I)
                if match is None or int(match[1]) in numbered:
                    return None

                numbered[int(match[1])] = digest

            ordered = [numbered[number] for number in sorted(numbered)]
    else:
        ordered = list(digests.values())
    if list(dict.fromkeys(ordered)) != [row.digest for row in files]:
        return None

    return sum(known[key].point_count or 0 for key in ordered) - sum(
        row.point_count or 0 for row in files
    )


def replace_recording(db: Session, hike: Hike, parts: list[RecordingPart], root: Path) -> None:
    if parts:
        protect_transaction(db, root)

    db.execute(delete(HikeRecordedFile).where(HikeRecordedFile.hike_id == hike.id))
    if normalized := db.get(HikeNormalizedEvidence, (hike.id, "recorded")):
        db.delete(normalized)

    for position, part in enumerate(parts):
        db.add(
            HikeRecordedFile(
                hike_id=hike.id,
                position=position,
                filename=part.filename,
                digest=store(root, part.data),
                first_at=part.first_at,
                point_count=part.point_count,
            )
        )

    db.flush()


@dataclass(frozen=True)
class RecordingMeasurements:
    endpoints: tuple[tuple[float, ...], tuple[float, ...]] | None
    metrics: tuple[float, float | None] | None


def measure_recording(
    parts: list[RecordingPart], start: datetime | None, end: datetime | None
) -> RecordingMeasurements:
    lines = []
    for part in parts:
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
    if not lines:
        return RecordingMeasurements(None, None)

    endpoints = (tuple(lines[0][0]), tuple(lines[-1][-1]))
    metrics = None
    if any(len(line) > 1 for line in lines):
        metrics = route_metrics(lines)

    return RecordingMeasurements(endpoints, metrics)
