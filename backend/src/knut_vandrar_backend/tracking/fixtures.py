"""Shared historical Garmin fixtures and their recorded timeline."""

from bisect import bisect_right
from dataclasses import dataclass
from datetime import datetime, timedelta
from functools import lru_cache
from hashlib import sha256
from pathlib import Path
from uuid import UUID
from xml.etree.ElementTree import ParseError

from fastapi import HTTPException

from knut_vandrar_backend.tracking.garmin import Fix, read_kml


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
    by_id = {fix.source_id: fix for path, _, _ in paths for fix in read_kml(path)}
    return Recording(
        tuple(sorted(by_id.values(), key=lambda fix: (fix.recorded_at, fix.source_id))),
        sha256(repr(paths).encode()).hexdigest(),
    )


def load_recording(root: Path, source: UUID, *, operational: bool = False) -> Recording:
    try:
        versions = []
        for path in sorted((root / str(source)).glob("*.kml")):
            info = path.stat()
            versions.append((path, info.st_mtime_ns, info.st_size))
        paths = tuple(versions)
        if not paths:
            raise HTTPException(404, "Historical replay is unavailable")
        recording = _recording(paths)
    except (OSError, ValueError, ParseError) as exc:
        raise HTTPException(503, "Historical replay data could not be loaded") from exc
    if not recording.fixes or (
        operational and not any(fix.data.get("valid") for fix in recording.fixes)
    ):
        raise HTTPException(503, "Historical replay contains no usable tracking data")
    return recording
