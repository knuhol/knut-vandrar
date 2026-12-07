"""Parse recorded GPX and retain its original segments and eligible timed evidence."""

import hashlib
import math
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.hikes.lifecycle import tracking_window
from knut_vandrar_backend.maps.geometry import track_bytes
from knut_vandrar_backend.media.transactions import protect_transaction
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tracking import GarminPoint, HikeRecordedFile, ObservationSource
from knut_vandrar_backend.tracking.garmin import Fix
from knut_vandrar_backend.tracks.gpx import NS, parse_gpx, recording_time, store
from knut_vandrar_backend.tracks.import_zip import ordered_gpx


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

    @property
    def digest(self) -> str:
        return hashlib.sha256(self.data).hexdigest()


@dataclass(frozen=True)
class RecordingRead:
    parts: list[RecordingPart]
    duplicates: int
    filenames: list[str]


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


def read_recording(filename: str, data: bytes) -> RecordingRead:
    parts = ordered_gpx(data) if filename.lower().endswith(".zip") else [(filename, data)]
    if not filename.lower().endswith((".zip", ".gpx")):
        raise ValueError("Upload an actual GPX file or a ZIP of GPX files.")
    result: dict[str, RecordingPart] = {}
    duplicates = 0
    for name, raw in parts:
        part = read_part(name, raw)
        digest = part.digest
        if digest in result:
            duplicates += sum(map(len, part.segments))
        else:
            result[digest] = part
    return RecordingRead(list(result.values()), duplicates, [name for name, _ in parts])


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


def recording_geometry(db: Session, hike: Hike, root: Path) -> list[list[list[float]]]:
    start, end = tracking_window(hike)
    rows = db.scalars(
        select(HikeRecordedFile)
        .where(HikeRecordedFile.hike_id == hike.id)
        .order_by(HikeRecordedFile.position)
    )
    lines = []
    for stored in rows:
        part = read_part(stored.filename, track_bytes(root, stored.digest))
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
