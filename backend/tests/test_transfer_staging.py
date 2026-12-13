"""Disposable, offline controls for the external-byte portion of a transfer."""

import os
import sqlite3
import stat
from contextlib import closing
from dataclasses import replace
from hashlib import sha256
from pathlib import Path

import pytest

from knut_vandrar_backend.media.inventory import PINS, pin_inventory
from knut_vandrar_backend.media.manifest import Manifest, MediaFile
from knut_vandrar_backend.media.progress import BLOCK_SIZE
from knut_vandrar_backend.media.storage import STAGING, file_key
from scripts.preservation.evidence import Evidence, capture_files
from scripts.preservation.staging import stage_files, verify_files


def put(root: Path, name: str, data: bytes) -> Path:
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)

    return path


def snapshot(root: Path) -> dict[str, tuple[bytes, int, int]]:
    return {
        str(path.relative_to(root)): (
            path.read_bytes(),
            path.stat().st_ino,
            path.stat().st_ctime_ns,
        )
        for path in root.rglob("*")
        if path.is_file()
    }


def test_one_physical_copy_preserves_every_owner_pin_and_unclaimed_file(tmp_path: Path) -> None:
    source, target = tmp_path / "source", tmp_path / "staging"
    data = b"q" * (2 * BLOCK_SIZE + 17)
    key = file_key(sha256(data).hexdigest())
    put(source, key, data)
    photo = Evidence(
        evidence_class="original-photo",
        namespace="media",
        owner="a",
        role="original",
        relative_name=key,
        lineage="stored-gallery",
    )
    pin = MediaFile(file_key(sha256(b"pinned").hexdigest()), 6, sha256(b"pinned").hexdigest())
    put(source, pin.path, b"pinned")
    manifest = Manifest.create([pin], "synthetic", "065")
    for kind in ("incoming", "rollback", "backup"):
        pin_inventory(source, kind, manifest)

    draft = ".track-drafts/12345678-0000-0000-0000-000000000001/"
    put(source, draft + file_key(sha256(data).hexdigest(), kind="tracks"), data)
    put(source, f"images/{STAGING}/file-partial", b"interrupted")
    put(source, "unclaimed/Ångermanland/older file", b"opaque")
    put(source, "empty-file", b"")
    expected = capture_files(source, "media", (photo, replace(photo, owner="b")))
    logo = replace(
        photo,
        namespace="database",
        evidence_class="database-logo",
        relative_name="location/logo",
        size=4,
        sha256=sha256(b"logo").hexdigest(),
    )
    before = snapshot(source)
    stage_files(source, target, "media", (*expected, logo))
    verify_files(source, target, "media", (*expected, logo))
    assert snapshot(source) == before
    staged = snapshot(target)
    assert staged.keys() == before.keys()
    for path, (content, inode, _) in staged.items():
        assert content == before[path][0]
        assert inode != before[path][1]
        assert (target / path).stat().st_mode & 0o077 == 0

    assert target.stat().st_mode & 0o077 == 0
    member = target / pin.path
    member.unlink()
    with pytest.raises(ValueError, match="Missing evidence bytes"):
        verify_files(source, target, "media", expected)

    member.write_bytes(b"pinned")
    # Same inventory ID and same members, but the original pin metadata is irreplaceable.
    altered = replace(manifest, application="different")
    (target / PINS / f"backup-{manifest.inventory_id}.json").write_bytes(altered.encode())
    with pytest.raises(ValueError, match="Evidence mismatch"):
        verify_files(source, target, "media", expected)


def test_closed_snapshot_includes_uncheckpointed_sqlite_commits(tmp_path: Path) -> None:
    source, target = tmp_path / "snapshot", tmp_path / "staging"
    seed = tmp_path / "seed"
    with closing(sqlite3.connect(seed)) as db:
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("PRAGMA wal_autocheckpoint=0")
        db.execute("CREATE TABLE example (name TEXT)")
        db.execute("INSERT INTO example VALUES ('committed')")
        db.commit()
        for suffix in ("", "-wal", "-shm"):
            put(source, "preview.sqlite" + suffix, Path(str(seed) + suffix).read_bytes())

    ref = Evidence(
        evidence_class="session-preview",
        namespace="preview",
        relative_name="preview.sqlite",
        owner="preview",
        role="attempts",
        lineage="stationary-snapshot",
    )
    expected = capture_files(source, "preview", [ref])
    assert len(expected) == 3
    stage_files(source, target, "preview", expected)
    # Open a third disposable restore so that SQLite cannot change either evidence set.
    for suffix in ("", "-wal"):
        put(tmp_path, "recovered" + suffix, (target / ("preview.sqlite" + suffix)).read_bytes())

    with closing(sqlite3.connect(tmp_path / "recovered")) as db:
        assert db.execute("SELECT name FROM example").fetchone() == ("committed",)

    verify_files(source, target, "preview", expected)


def test_interrupted_sync_leaves_source_and_incomplete_generation_intact(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    source, target = tmp_path / "source", tmp_path / "staging"
    put(source, "unknown/file", b"original")
    expected = capture_files(source, "archives")
    original = snapshot(source)
    sync = os.fsync
    durable = []

    def interrupted(fd: int) -> None:
        if stat.S_ISREG(os.fstat(fd).st_mode):
            raise OSError("interrupted")

        sync(fd)

    def record_sync(fd: int) -> None:
        sync(fd)
        durable.append(os.fstat(fd).st_ino)

    monkeypatch.setattr(os, "fsync", interrupted)
    with pytest.raises(ValueError, match="safely stage"):
        stage_files(source, target, "archives", expected)

    partial = snapshot(target)
    monkeypatch.setattr(os, "fsync", record_sync)
    with pytest.raises(ValueError, match="absent"):
        stage_files(source, target, "archives", expected)

    assert snapshot(target) == partial
    fresh = tmp_path / "fresh"
    stage_files(source, fresh, "archives", expected)
    assert durable == [
        path.stat().st_ino for path in (fresh / "unknown/file", fresh / "unknown", fresh, tmp_path)
    ]
    assert snapshot(source) == original


@pytest.mark.parametrize("side", ["source", "staging", "both"])
@pytest.mark.parametrize("mutation", ["changed", "truncated", "extra", "removed"])
def test_verify_reopens_both_stores_against_frozen_capture(
    tmp_path: Path, side: str, mutation: str
) -> None:
    source, target = tmp_path / "source", tmp_path / "staging"
    put(source, "original", b"raw")
    expected = capture_files(source, "replay")
    stage_files(source, target, "replay", expected)
    roots = [source, target]
    if side != "both":
        roots = [tmp_path / side]

    for root in roots:
        if mutation == "extra":
            put(root, "unknown", b"raw")
        elif mutation == "removed":
            (root / "original").unlink()
        elif mutation == "changed":
            put(root, "original", b"bad")
        else:
            put(root, "original", b"ra")

    with pytest.raises(ValueError):
        verify_files(source, target, "replay", expected)


def test_namespace_and_store_boundaries_are_checked_before_writing(tmp_path: Path) -> None:
    source, target = tmp_path / "source", tmp_path / "staging"
    put(source, "file", b"original")
    before = snapshot(source)
    expected = capture_files(source, "archives")
    entry = expected[0]
    for wrong in (
        replace(entry, relative_name="../outside"),
        replace(entry, namespace="preview"),
        replace(entry, evidence_class="secret-custody"),
        replace(entry, size=None),
    ):
        with pytest.raises(ValueError):
            stage_files(source, target, "archives", (wrong,))

        assert not target.exists()

    with pytest.raises(ValueError, match="disjoint"):
        stage_files(source, source / "nested", "archives", expected)

    with pytest.raises(ValueError, match="disjoint"):
        verify_files(source, source, "archives", expected)

    alias = tmp_path / "alias"
    alias.symlink_to(source)
    with pytest.raises(ValueError):
        stage_files(source, alias / "new", "archives", expected)

    with pytest.raises(ValueError):
        stage_files(alias, target, "archives", expected)

    assert not target.exists()
    assert sorted(p.name for p in source.iterdir()) == ["file"]
    assert snapshot(source) == before


@pytest.mark.parametrize("kind", ["file-link", "directory-link", "hard-link", "fifo"])
def test_replaced_source_never_follows_links_or_special_files(tmp_path: Path, kind: str) -> None:
    source, target = tmp_path / "source", tmp_path / "staging"
    original = put(source, "nested/file", b"one")
    outside = put(tmp_path, "outside/file", b"two")
    expected = capture_files(source, "archives")
    original.unlink()
    if kind == "file-link":
        original.symlink_to(outside)
    elif kind == "directory-link":
        original.parent.rmdir()
        original.parent.symlink_to(outside.parent)
    elif kind == "hard-link":
        original.hardlink_to(outside)
    else:
        os.mkfifo(original)

    with pytest.raises(ValueError):
        stage_files(source, target, "archives", expected)

    assert not (target / "nested/file").exists()
    assert outside.read_bytes() == b"two"


def test_replaced_output_is_detected_before_success(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    source, target = tmp_path / "source", tmp_path / "staging"
    put(source, "file", b"source")
    outside = put(tmp_path, "elsewhere", b"private")
    expected = capture_files(source, "archives")
    sync = os.fsync

    def substitute(fd: int) -> None:
        sync(fd)
        if stat.S_ISREG(os.fstat(fd).st_mode):
            (target / "file").rename(target / "interrupted")
            (target / "file").symlink_to(outside)

    monkeypatch.setattr(os, "fsync", substitute)
    with pytest.raises(ValueError, match="changed during copy"):
        stage_files(source, target, "archives", expected)

    assert outside.read_bytes() == b"private"


def test_unstable_source_is_rejected_even_if_the_written_bytes_match(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    source, target = tmp_path / "source", tmp_path / "staging"
    original = put(source, "file", b"captured")
    expected = capture_files(source, "archives")
    sync = os.fsync

    def change_source(fd: int) -> None:
        sync(fd)
        if stat.S_ISREG(os.fstat(fd).st_mode):
            # Simulate another writer violating the stationary snapshot precondition.
            original.write_bytes(b"modified")

    monkeypatch.setattr(os, "fsync", change_source)
    with pytest.raises(ValueError, match="Evidence file changed"):
        stage_files(source, target, "archives", expected)

    assert (target / "file").read_bytes() == b"captured"
    assert original.read_bytes() == b"modified"
