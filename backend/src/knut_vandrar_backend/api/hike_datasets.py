"""Validate and apply actual route datasets in the caller's transaction."""

from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal
from uuid import UUID
from xml.etree import ElementTree as ET

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, model_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.hike_operations import ImportedHike, record_operation
from knut_vandrar_backend.api.schemas.hike import DatasetOutcome
from knut_vandrar_backend.api.tracks import RouteFile
from knut_vandrar_backend.media.storage import publish_bytes
from knut_vandrar_backend.media.transactions import protect_transaction
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tracking import HikeMapShareFile
from knut_vandrar_backend.tracking.garmin import MAX_KML_BYTES, Fix, parse_kml_import
from knut_vandrar_backend.tracking.recordings import (
    RecordingRead,
    read_recording,
    replace_imported_points,
    replace_recording,
)
from knut_vandrar_backend.tracking.store import eligible_points, has_raw_live
from knut_vandrar_backend.tracks.gpx import MAX_GPX_BYTES
from knut_vandrar_backend.tracks.import_zip import MAX_ARCHIVE_BYTES

DatasetRole = Literal["recorded", "mapshare"]


class DatasetEdits(BaseModel):
    model_config = ConfigDict(extra="forbid")
    request_id: UUID
    expected: str
    recorded: RouteFile | None = None
    mapshare: RouteFile | None = None

    @model_validator(mode="after")
    def require_changes(self) -> "DatasetEdits":
        if not self.files():
            raise ValueError("Select a dataset to change.")
        return self

    def files(self) -> dict[DatasetRole, RouteFile | None]:
        files: dict[DatasetRole, RouteFile | None] = {}
        if "recorded" in self.model_fields_set:
            files["recorded"] = self.recorded
        if "mapshare" in self.model_fields_set:
            files["mapshare"] = self.mapshare
        return files


@dataclass(frozen=True)
class AppliedDataset:
    timed: int
    untimed: int
    duplicates: int
    removed: bool


def dataset_field_error(field: str, message: str) -> HTTPException:
    return HTTPException(422, [{"loc": [field], "msg": message}])


def check_file_size(field: str, actual: int, limit: int) -> None:
    if actual > limit:
        raise HTTPException(
            413,
            [
                {
                    "loc": [field],
                    "msg": f"The upload is {actual:,} bytes. The limit is {limit:,} bytes.",
                }
            ],
        )


def recording_input(file: RouteFile | None) -> RecordingRead:
    if not file:
        return RecordingRead([], 0, [])
    try:
        raw = file.decode()
        limit = MAX_ARCHIVE_BYTES if file.filename.lower().endswith(".zip") else MAX_GPX_BYTES
        check_file_size("recorded", len(raw), limit)
        return read_recording(file.filename, raw)
    except (ValueError, ET.ParseError) as error:
        raise dataset_field_error("recorded", str(error)) from error


@dataclass(frozen=True)
class MapShareImport:
    filename: str
    data: bytes
    fixes: list[Fix]
    duplicates: int


def kml_input(file: RouteFile | None) -> MapShareImport | None:
    if not file:
        return None
    try:
        if not file.filename.lower().endswith(".kml"):
            raise ValueError("Upload an inReach KML file.")
        raw = file.decode()
        check_file_size("mapshare", len(raw), MAX_KML_BYTES)
        fixes, duplicates = parse_kml_import(raw, datetime.now(UTC))
        if not any(fix.data.get("valid") for fix in fixes):
            raise ValueError("The inReach export contains no valid observations.")
        return MapShareImport(file.filename, raw, fixes, duplicates)
    except (ValueError, ET.ParseError) as error:
        raise dataset_field_error("mapshare", str(error)) from error


def replace_mapshare(db: Session, hike: Hike, upload: MapShareImport | None, root: Path) -> None:
    protect_transaction(db, root)
    replace_imported_points(db, hike, "mapshare", upload.fixes if upload else [])
    if upload:
        db.merge(
            HikeMapShareFile(
                hike_id=hike.id,
                filename=upload.filename,
                digest=publish_bytes(root, upload.data, kind="mapshare"),
            )
        )
    elif previous := db.get(HikeMapShareFile, hike.id):
        db.delete(previous)


def apply_datasets(
    db: Session, hike: Hike, edits: dict[DatasetRole, RouteFile | None], root: Path
) -> dict[DatasetRole, AppliedDataset]:
    if hike.status == HikeStatus.ONGOING:
        raise HTTPException(409, "Recorded datasets cannot be changed while the hike is ongoing.")
    if edits.get("mapshare") and has_raw_live(db, hike):
        raise HTTPException(409, "This hike already collected live inReach observations.")
    recording = recording_input(edits["recorded"]) if "recorded" in edits else None
    kml = kml_input(edits["mapshare"]) if "mapshare" in edits else None
    result: dict[DatasetRole, AppliedDataset] = {}
    if recording is not None:
        fixes = replace_recording(db, hike, recording.parts, root)
        points = sum(len(line) for part in recording.parts for line in part.segments)
        untimed = sum(
            point.recorded_at is None
            for part in recording.parts
            for line in part.segments
            for point in line
        )
        result["recorded"] = AppliedDataset(
            len(fixes),
            untimed,
            recording.duplicates + points - untimed - len(fixes),
            edits["recorded"] is None,
        )
    if "mapshare" in edits:
        replace_mapshare(db, hike, kml, root)
        result["mapshare"] = (
            AppliedDataset(len(kml.fixes), 0, kml.duplicates, False)
            if kml
            else AppliedDataset(0, 0, 0, True)
        )
    # Concurrent writes must observe even replacements with identical derived values.
    hike.updated_at = datetime.now(UTC)
    return result


def dataset_outcome(
    db: Session, hike: Hike, role: DatasetRole, result: AppliedDataset
) -> DatasetOutcome:
    eligible = (
        db.scalar(
            select(func.count()).select_from(eligible_points(hike, role).order_by(None).subquery())
        )
        or 0
    )
    return DatasetOutcome(
        points=eligible + result.untimed,
        duplicates=result.duplicates,
        excluded=result.timed - eligible,
        removed=result.removed,
    )


class DatasetReceipt(ImportedHike):
    dataset_outcomes: dict[str, DatasetOutcome]


@dataclass(frozen=True)
class AppliedDatasetEdits:
    request_id: UUID
    digest: str
    applied: dict[DatasetRole, AppliedDataset]

    def acknowledge(self, db: Session, hike: Hike) -> dict[str, DatasetOutcome]:
        outcomes: dict[str, DatasetOutcome] = {
            role: dataset_outcome(db, hike, role, result) for role, result in self.applied.items()
        }
        record_operation(
            db, self.request_id, self.digest, DatasetReceipt(id=hike.id, dataset_outcomes=outcomes)
        )
        return outcomes
