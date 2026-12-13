"""Shared historical Garmin fixtures and their recorded timeline."""

from bisect import bisect_right
from dataclasses import dataclass
from datetime import datetime, timedelta
from functools import lru_cache
from hashlib import sha256
from pathlib import Path
from uuid import UUID
from xml.etree.ElementTree import ParseError

from knut_vandrar_backend.tracking.garmin import Fix, read_kml


class ReplaySourceError(Exception):
    """The selected historical recording cannot be used."""


class ReplayUnavailable(ReplaySourceError):
    """The recording or local replay tools are unavailable."""


class InvalidRecording(ReplaySourceError):
    """The recording could not be read as usable tracking data."""


@dataclass(frozen=True)
class Recording:
    fixes: tuple[Fix, ...]
    revision: str

    @property
    def start(self) -> datetime:
        return self.fixes[0].recorded_at - timedelta(minutes=1)

    @property
    def end(self) -> datetime:
        return self.fixes[-1].recorded_at

    def between(self, after: datetime, through: datetime) -> tuple[Fix, ...]:
        start = bisect_right(self.fixes, after, key=lambda fix: fix.recorded_at)
        end = bisect_right(self.fixes, through, key=lambda fix: fix.recorded_at)

        return self.fixes[start:end]


@lru_cache(maxsize=4)
def _recording(paths: tuple[tuple[Path, int, int], ...]) -> Recording:
    # Later KML files replace repeated source IDs before chronological ordering.
    by_id = {}
    for path, _, _ in paths:
        for fix in read_kml(path):
            by_id[fix.source_id] = fix

    timeline = sorted(by_id.values(), key=lambda fix: (fix.recorded_at, fix.source_id))
    revision = sha256(repr(paths).encode()).hexdigest()

    return Recording(tuple(timeline), revision)


def load_recording(root: Path, source: UUID, *, operational: bool = False) -> Recording:
    try:
        versions = []
        for path in sorted((root / str(source)).glob("*.kml")):
            info = path.stat()
            versions.append((path, info.st_mtime_ns, info.st_size))
        paths = tuple(versions)
        if not paths:
            raise ReplayUnavailable("Historical replay is unavailable")
        recording = _recording(paths)
    except (OSError, ValueError, ParseError) as exc:
        raise InvalidRecording("Historical replay data could not be loaded") from exc
    if not recording.fixes or (
        operational and not any(fix.data.get("valid") for fix in recording.fixes)
    ):
        raise InvalidRecording("Historical replay contains no usable tracking data")

    return recording
