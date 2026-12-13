"""Synthetic comparisons with the actual runtime replay revision and private staged copies."""

import os
from collections.abc import Iterator
from dataclasses import replace
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from sqlalchemy import Connection, create_engine, text

from knut_vandrar_backend.tracking.fixtures import load_recording
from scripts.preservation.evidence import Evidence, capture_files
from scripts.preservation.replay import check_replays
from scripts.preservation.staging import stage_files, verify_files
from tests.test_garmin_tracking import _fix, _kml

STAMP = 1_700_000_000_123_456_789


@pytest.fixture
def db() -> Iterator[Connection]:
    engine = create_engine("sqlite://")
    with engine.begin() as conn:
        conn.exec_driver_sql("""
            CREATE TABLE hike_replays (
                hike_id TEXT PRIMARY KEY, fixture_id TEXT NOT NULL, fixture_revision TEXT,
                verified_at TEXT, position TEXT, end_at TEXT, running_since TEXT
            )
        """)
        yield conn

    engine.dispose()


def recording(root: Path, fixture: UUID) -> str:
    directory = root / str(fixture)
    directory.mkdir(parents=True)
    for name, minute in (("second.kml", 10), ("first.kml", 0)):
        path = directory / name
        path.write_bytes(_kml(_fix(minute, 15)))
        os.utime(path, ns=(STAMP, STAMP + minute))

    return load_recording(root, fixture, operational=True).revision


def associate(db: Connection, fixture: UUID, revision: str | None) -> None:
    position = None
    if revision:
        position = "2026-04-04T10:00:00+00:00"

    db.execute(
        text("""
            INSERT INTO hike_replays (hike_id, fixture_id, fixture_revision, position)
            VALUES (:hike, :fixture, :revision, :position)
        """),
        {
            "hike": str(uuid4()),
            "fixture": str(fixture),
            "revision": revision,
            "position": position,
        },
    )


def inventory(root: Path) -> tuple[Evidence, ...]:
    return tuple(
        replace(item, evidence_class="live-and-replay", role="frozen-copy")
        for item in capture_files(root, "replay")
    )


def test_staged_replay_retains_runtime_revision_and_cursor_after_move(
    db: Connection, tmp_path: Path
) -> None:
    logical = tmp_path / "runtime"
    source, staged = tmp_path / "restore", tmp_path / "staging"
    fixture = uuid4()
    revision = recording(logical, fixture)
    associate(db, fixture, revision)
    associate(db, fixture, None)  # A duplicate awaiting a first successful field test.
    before = db.execute(text("SELECT * FROM hike_replays ORDER BY hike_id")).all()
    extra = logical / "detached"
    extra.write_bytes(b"also retain")
    os.utime(extra, ns=(STAMP, STAMP))
    logical.rename(source)
    expected = inventory(source)
    assert sorted(item.mtime_ns for item in expected if item.mtime_ns is not None) == [
        STAMP,
        STAMP,
        STAMP + 10,
    ]
    check_replays(db, source, logical)
    stage_files(source, staged, "replay", expected)
    assert inventory(staged) == expected
    assert load_recording(staged, fixture, operational=True).revision != revision
    check_replays(db, staged, logical)
    assert db.execute(text("SELECT * FROM hike_replays ORDER BY hike_id")).all() == before
    assert not logical.exists()
    with pytest.raises(ValueError, match="revision mismatch"):
        check_replays(db, staged, staged)

    os.utime(staged / extra.name, ns=(STAMP, STAMP + 1))
    with pytest.raises(ValueError, match="modification time"):
        verify_files(source, staged, "replay", expected)


@pytest.mark.parametrize("change", ["missing", "mtime", "size", "link", "fifo", "malformed"])
def test_secondary_file_cannot_change_or_disappear(
    db: Connection, tmp_path: Path, change: str
) -> None:
    fixture = uuid4()
    root = tmp_path / "store"
    associate(db, fixture, recording(root, fixture))
    path = root / str(fixture) / "second.kml"
    if change == "mtime":
        os.utime(path, ns=(STAMP, STAMP + 11))
    elif change == "size":
        path.write_bytes(path.read_bytes() + b" ")
        os.utime(path, ns=(STAMP, STAMP + 10))
    elif change == "malformed":
        path.write_bytes(b"?" * path.stat().st_size)
        os.utime(path, ns=(STAMP, STAMP + 10))
    else:
        path.unlink()
        if change == "link":
            path.symlink_to(path.with_name("first.kml"))
        elif change == "fifo":
            os.mkfifo(path)

    with pytest.raises(ValueError, match="replay fixture|Replay fixture"):
        check_replays(db, root, root)


def test_secondary_associations_require_their_own_fixture_identity(
    db: Connection, tmp_path: Path
) -> None:
    first, second = uuid4(), uuid4()
    revision = recording(tmp_path, first)
    other_revision = recording(tmp_path, second)
    associate(db, first, revision)
    associate(db, second, other_revision)
    check_replays(db, tmp_path, tmp_path)
    # Both fixtures have identical names, timestamps and contents but distinct IDs.
    associate(db, second, revision)
    with pytest.raises(ValueError, match="revision mismatch"):
        check_replays(db, tmp_path, tmp_path)


def test_untested_clone_still_needs_files_and_started_replay_needs_revision(
    db: Connection, tmp_path: Path
) -> None:
    fixture = uuid4()
    associate(db, fixture, None)
    with pytest.raises(ValueError, match="Missing"):
        check_replays(db, tmp_path, tmp_path)

    recording(tmp_path, fixture)
    db.execute(text("UPDATE hike_replays SET position = '2026-04-04T10:00:00+00:00'"))
    with pytest.raises(ValueError, match="revision mismatch"):
        check_replays(db, tmp_path, tmp_path)


def test_equal_size_edit_with_restored_timestamp_fails_byte_verification(tmp_path: Path) -> None:
    fixture = uuid4()
    root, staged = tmp_path / "source", tmp_path / "staged"
    recording(root, fixture)
    expected = inventory(root)
    stage_files(root, staged, "replay", expected)
    path = staged / str(fixture) / "first.kml"
    path.write_bytes(_kml(_fix(0, 16)))
    os.utime(path, ns=(STAMP, STAMP))
    with pytest.raises(ValueError, match="bytes or size"):
        verify_files(root, staged, "replay", expected)
