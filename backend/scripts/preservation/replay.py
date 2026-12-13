"""Verify historical replay associations without activating a replay or changing its cursor."""

import os
from hashlib import sha256
from pathlib import Path
from uuid import UUID
from xml.etree.ElementTree import ParseError

from sqlalchemy import Connection, text

from knut_vandrar_backend.tracking.garmin import MAX_KML_BYTES, parse_kml
from scripts.preservation.evidence import directory_chain, regular_file_at


def _fixture_revision(root: Path, logical_root: Path, fixture: UUID) -> str:
    # Match tracking.fixtures.load_recording, including the last occurrence of a repeated fix.
    # Only the restored directory is opened. The runtime mount belongs in the revision string.
    versions = []
    valid: dict[str, bool] = {}
    with directory_chain(root / str(fixture)) as chain:
        directory = chain[-1]
        before = os.fstat(directory).st_ctime_ns
        for name in sorted(os.listdir(directory)):
            if not name.endswith(".kml"):
                continue
            info = os.stat(name, dir_fd=directory, follow_symlinks=False)
            with regular_file_at(directory, name, info) as stream:
                for fix in parse_kml(stream.read(MAX_KML_BYTES + 1)):
                    valid[fix.source_id] = bool(fix.data.get("valid"))
            versions.append((logical_root / str(fixture) / name, info.st_mtime_ns, info.st_size))
        if before != os.fstat(directory).st_ctime_ns:
            raise ValueError("Replay directory changed")
    if not any(valid.values()):
        raise ValueError("Missing or unusable replay fixture")

    return sha256(repr(tuple(versions)).encode()).hexdigest()


def check_replays(db: Connection, root: Path, logical_root: Path) -> None:
    """Bind each operational replay to its original logical path and measured KML versions."""
    if not logical_root.is_absolute() or ".." in logical_root.parts:
        raise ValueError("Expected an absolute replay runtime root")
    rows = db.execute(
        text("""
        SELECT fixture_id, fixture_revision,
               (verified_at IS NOT NULL OR position IS NOT NULL OR end_at IS NOT NULL
                OR running_since IS NOT NULL) AS tested
        FROM hike_replays
    """)
    )
    revisions: dict[UUID, str] = {}
    for row in rows:
        try:
            fixture = UUID(str(row.fixture_id))
            if fixture not in revisions:
                revisions[fixture] = _fixture_revision(root, logical_root, fixture)
        except (OSError, ValueError, ParseError):
            raise ValueError("Missing or unusable replay fixture") from None
        # A newly duplicated hike has an association but no successful field test yet.
        if (row.tested or row.fixture_revision is not None) and row.fixture_revision != revisions[
            fixture
        ]:
            raise ValueError("Replay fixture revision mismatch")
