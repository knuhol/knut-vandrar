"""Validate and apply actual route datasets in the caller's transaction."""

import hashlib
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from functools import partial
from pathlib import Path
from uuid import UUID
from xml.etree import ElementTree as ET

from pydantic import BaseModel, ConfigDict, model_validator
from sqlalchemy.orm import Session

from knut_vandrar_backend.hikes.errors import HikeConflict, HikeFieldError, OversizedHikeFile
from knut_vandrar_backend.hikes.operations import ImportedHike, record_operation, saved_operation
from knut_vandrar_backend.hikes.values import DatasetOutcome
from knut_vandrar_backend.media.storage import publish_bytes
from knut_vandrar_backend.media.transactions import protect_transaction
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tracking import (
    HikeMapShareFile,
    HikeNormalizedEvidence,
    ImportedSource,
)
from knut_vandrar_backend.tracking.candidates import ImportedCandidates
from knut_vandrar_backend.tracking.garmin import MAX_KML_BYTES, Fix, parse_kml_import
from knut_vandrar_backend.tracking.imported_evidence import ImportedEvidence, ImportedInputs
from knut_vandrar_backend.tracking.recordings import (
    RecordingRead,
    identical_recording,
    read_members,
    recorded_files,
    recorded_fixes,
    recording_members,
    replace_recording,
)
from knut_vandrar_backend.tracking.store import has_raw_live
from knut_vandrar_backend.tracks.gpx import MAX_GPX_BYTES
from knut_vandrar_backend.tracks.import_zip import MAX_ARCHIVE_BYTES
from knut_vandrar_backend.tracks.uploads import RouteFile

DatasetRole = ImportedSource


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
    duplicates: int
    removed: bool
    changed: bool


@dataclass(frozen=True)
class PreparedDataset:
    outcome: AppliedDataset
    publish: Callable[[], None] | None = None


@dataclass(frozen=True)
class DatasetChanges:
    applied: dict[DatasetRole, AppliedDataset]
    inputs: ImportedInputs

    @property
    def changed(self) -> bool:
        return any(result.changed for result in self.applied.values())


def check_file_size(field: str, actual: int, limit: int) -> None:
    if actual > limit:
        raise OversizedHikeFile(
            field, f"The upload is {actual:,} bytes. The limit is {limit:,} bytes."
        )


def bounded_recording_members(file: RouteFile) -> dict[str, bytes]:
    raw = file.decode()

    if file.filename.lower().endswith(".zip"):
        limit = MAX_ARCHIVE_BYTES
    else:
        limit = MAX_GPX_BYTES

    check_file_size("recorded", len(raw), limit)

    return recording_members(file.filename, raw)


def recording_input(file: RouteFile | None) -> RecordingRead:
    if not file:
        return RecordingRead([], 0, [])

    try:
        return read_members(bounded_recording_members(file))
    except (ValueError, ET.ParseError) as error:
        raise HikeFieldError("recorded", str(error)) from error


@dataclass(frozen=True)
class MapShareImport:
    filename: str
    data: bytes
    fixes: list[Fix]
    duplicates: int


def bounded_kml(file: RouteFile) -> bytes:
    if not file.filename.lower().endswith(".kml"):
        raise ValueError("Upload an inReach KML file.")

    raw = file.decode()
    check_file_size("mapshare", len(raw), MAX_KML_BYTES)

    return raw


def parse_mapshare(filename: str, raw: bytes) -> MapShareImport:
    fixes, duplicates = parse_kml_import(raw, datetime.now(UTC))
    if not any(fix.data.get("valid") for fix in fixes):
        raise ValueError("The inReach export contains no valid observations.")

    return MapShareImport(filename, raw, fixes, duplicates)


def kml_input(file: RouteFile | None) -> MapShareImport | None:
    if not file:
        return None

    try:
        return parse_mapshare(file.filename, bounded_kml(file))
    except (ValueError, ET.ParseError) as error:
        raise HikeFieldError("mapshare", str(error)) from error


def replace_mapshare(db: Session, hike: Hike, upload: MapShareImport | None, root: Path) -> None:
    if normalized := db.get(HikeNormalizedEvidence, (hike.id, "mapshare")):
        db.delete(normalized)
    if upload:
        protect_transaction(db, root)
        db.merge(
            HikeMapShareFile(
                hike_id=hike.id,
                filename=upload.filename,
                evidence_origin="original-kml",
                digest=publish_bytes(root, upload.data, kind="mapshare"),
                retrieved_at=upload.fixes[0].retrieved_at,
                duplicates=upload.duplicates,
            )
        )
    elif previous := db.get(HikeMapShareFile, hike.id):
        db.delete(previous)


def prepare_recording(
    db: Session, hike: Hike, file: RouteFile | None, root: Path, inputs: ImportedInputs
) -> PreparedDataset:
    saved = recorded_files(db, hike.id)
    if file is None:
        changed = bool(saved or db.get(HikeNormalizedEvidence, (hike.id, "recorded")))
        outcome = AppliedDataset(0, removed=True, changed=changed)
        if not changed:
            return PreparedDataset(outcome)

        remove = partial(replace_recording, db, hike, [], root)

        return PreparedDataset(outcome, remove)

    try:
        members = bounded_recording_members(file)
        if (duplicates := identical_recording(members, saved)) is not None:
            summary = ImportedCandidates(ImportedEvidence(db, hike, "recorded", root), None).summary
            original_count = sum(row.point_count or 0 for row in saved)

            return PreparedDataset(
                AppliedDataset(
                    duplicates + max(0, original_count - summary.untimed - summary.observations),
                    removed=False,
                    changed=False,
                )
            )

        recording = read_members(members)
    except (ValueError, ET.ParseError) as error:
        raise HikeFieldError("recorded", str(error)) from error

    fixes = recorded_fixes(recording.parts)
    inputs.recorded = recording.parts
    inputs.timed["recorded"] = fixes
    timed = sum(
        point.recorded_at is not None
        for part in recording.parts
        for line in part.segments
        for point in line
    )

    return PreparedDataset(
        AppliedDataset(recording.duplicates + timed - len(fixes), removed=False, changed=True),
        partial(replace_recording, db, hike, recording.parts, root),
    )


def prepare_mapshare(
    db: Session, hike: Hike, file: RouteFile | None, root: Path, inputs: ImportedInputs
) -> PreparedDataset:
    saved = db.get(HikeMapShareFile, hike.id)
    if file is None:
        changed = bool(saved or db.get(HikeNormalizedEvidence, (hike.id, "mapshare")))
        outcome = AppliedDataset(0, removed=True, changed=changed)
        if not changed:
            return PreparedDataset(outcome)

        remove = partial(replace_mapshare, db, hike, None, root)

        return PreparedDataset(outcome, remove)

    try:
        raw = bounded_kml(file)
        if saved and saved.digest == hashlib.sha256(raw).hexdigest():
            return PreparedDataset(AppliedDataset(saved.duplicates, removed=False, changed=False))

        upload = parse_mapshare(file.filename, raw)
    except (ValueError, ET.ParseError) as error:
        raise HikeFieldError("mapshare", str(error)) from error

    inputs.mapshare = upload.fixes

    return PreparedDataset(
        AppliedDataset(upload.duplicates, removed=False, changed=True),
        partial(replace_mapshare, db, hike, upload, root),
    )


def apply_datasets(
    db: Session, hike: Hike, edits: dict[DatasetRole, RouteFile | None], root: Path
) -> DatasetChanges:
    if hike.status == HikeStatus.ONGOING:
        raise HikeConflict("Recorded datasets cannot be changed while the hike is ongoing.")
    if edits.get("mapshare") and has_raw_live(db, hike):
        raise HikeConflict("This hike already collected live inReach observations.")

    inputs = ImportedInputs()
    handlers = {"recorded": prepare_recording, "mapshare": prepare_mapshare}
    prepared = {role: handlers[role](db, hike, file, root, inputs) for role, file in edits.items()}
    for edit in prepared.values():
        if edit.publish is not None:
            edit.publish()

    result = DatasetChanges({role: edit.outcome for role, edit in prepared.items()}, inputs)
    if result.changed:
        hike.updated_at = datetime.now(UTC)

    return result


def dataset_outcome(
    db: Session, hike: Hike, role: DatasetRole, result: AppliedDataset, root: Path
) -> DatasetOutcome:
    summary = ImportedCandidates(ImportedEvidence(db, hike, role, root), None).summary

    return DatasetOutcome(
        points=summary.eligible + summary.untimed,
        duplicates=result.duplicates,
        excluded=summary.observations - summary.eligible,
        removed=result.removed,
    )


class DatasetReceipt(ImportedHike):
    dataset_outcomes: dict[str, DatasetOutcome]


@dataclass(frozen=True)
class DatasetRequest:
    """The proposed file changes and the fingerprint of their original wire representation."""

    edits: DatasetEdits
    fingerprint: str

    def saved_receipt(self, db: Session) -> DatasetReceipt | None:
        saved = saved_operation(db, self.edits.request_id, self.fingerprint)

        if saved is not None:
            return DatasetReceipt.model_validate(saved.outcome)

        return None

    def acknowledge(
        self, db: Session, hike: Hike, root: Path, changes: DatasetChanges
    ) -> dict[str, DatasetOutcome]:
        outcomes: dict[str, DatasetOutcome] = {
            role: dataset_outcome(db, hike, role, result, root)
            for role, result in changes.applied.items()
        }
        receipt = DatasetReceipt(id=hike.id, dataset_outcomes=outcomes)
        record_operation(db, self.edits.request_id, self.fingerprint, receipt)

        return receipt.dataset_outcomes
