"""Read immutable imported evidence through a file and calendar independent adapter."""

from dataclasses import dataclass, field
from datetime import datetime
from functools import cached_property
from pathlib import Path

from sqlalchemy.orm import Session

from knut_vandrar_backend.hikes.lifecycle import tracking_window
from knut_vandrar_backend.media.storage import file_key, media_path
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tracking import (
    HikeMapShareFile,
    HikeNormalizedEvidence,
    HikeRecordedFile,
    ImportedSource,
)
from knut_vandrar_backend.tracking.garmin import Fix, parse_kml_import, utc
from knut_vandrar_backend.tracking.normalized_evidence import read_normalized_evidence
from knut_vandrar_backend.tracking.recordings import (
    RecordingPart,
    recorded_files,
    recorded_fixes,
    stored_recordings,
)


@dataclass
class ImportedInputs:
    """Upload inputs retained only for the operation that has already parsed them."""

    recorded: list[RecordingPart] | None = None
    mapshare: list[Fix] | None = None
    timed: dict[ImportedSource, list[Fix]] = field(default_factory=dict)


def mapshare_fixes(fixes: list[Fix]) -> list[Fix]:
    return [
        Fix(f"mapshare:{fix.source_id}", fix.recorded_at, fix.retrieved_at, fix.data)
        for fix in fixes
    ]


def filter_fixes(
    fixes: list[Fix],
    start: datetime | None,
    end: datetime | None,
    *,
    since: datetime | None = None,
    until: datetime | None = None,
) -> list[Fix]:
    lower = max((value for value in (start, since) if value is not None), default=None)
    upper = min((value for value in (end, until) if value is not None), default=None)

    return [
        fix
        for fix in fixes
        if fix.data.get("valid")
        and (lower is None or fix.recorded_at >= lower)
        and (upper is None or fix.recorded_at <= upper)
    ]


class ImportedEvidence:
    def __init__(
        self,
        db: Session,
        hike: Hike,
        role: ImportedSource,
        root: Path,
        inputs: ImportedInputs | None = None,
    ) -> None:
        self.db = db
        self.hike = hike
        self.role = role
        self.root = root
        self.inputs = inputs or ImportedInputs()

    @cached_property
    def files(self) -> list[HikeRecordedFile]:
        if self.role == "recorded":
            return recorded_files(self.db, self.hike.id)

        return []

    @cached_property
    def kml(self) -> HikeMapShareFile | None:
        if self.role == "mapshare":
            return self.db.get(HikeMapShareFile, self.hike.id)

        return None

    @cached_property
    def normalized(self) -> HikeNormalizedEvidence | None:
        return self.db.get(HikeNormalizedEvidence, (self.hike.id, self.role))

    @cached_property
    def digests(self) -> list[str]:
        originals = [file.digest for file in self.files]
        if self.kml is not None:
            originals.append(self.kml.digest)

        if self.normalized:
            return [*originals, self.normalized.digest]

        return originals

    @cached_property
    def parts(self) -> list[RecordingPart]:
        if self.inputs.recorded is not None:
            return self.inputs.recorded

        return stored_recordings(self.db, self.hike.id, self.root, self.files)

    @cached_property
    def fixes(self) -> list[Fix]:
        if self.role in self.inputs.timed:
            return self.inputs.timed[self.role]
        if self.normalized is not None:
            return read_normalized_evidence(self.root, self.role, self.normalized.digest)
        if self.role == "recorded":
            fixes = recorded_fixes(self.parts)
        elif self.inputs.mapshare is not None:
            fixes = mapshare_fixes(self.inputs.mapshare)
        elif self.kml is not None:
            path = media_path(self.root, file_key(self.kml.digest, kind="mapshare"))
            raw = path.read_bytes()
            retrieved_at = None
            if self.kml.retrieved_at is not None:
                retrieved_at = utc(self.kml.retrieved_at)

            imported, _ = parse_kml_import(raw, retrieved_at)
            fixes = mapshare_fixes(imported)
        else:
            fixes = []

        self.inputs.timed[self.role] = fixes

        return fixes

    def eligible(
        self, *, since: datetime | None = None, until: datetime | None = None
    ) -> list[Fix]:
        return filter_fixes(self.fixes, *tracking_window(self.hike), since=since, until=until)
