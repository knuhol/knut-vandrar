"""The database ZIP is self-contained and atomically published."""

import json
from io import BytesIO, StringIO
from pathlib import Path
from zipfile import ZipFile

import pytest

from knut_vandrar_backend.media import progress
from knut_vandrar_backend.media.cli import (
    Endpoint,
    default_output,
    local_temporary,
    restore_source_environment,
    zip_output,
)
from knut_vandrar_backend.media.database_backup import (
    BACKUP_NAME,
    DUMP_NAME,
    read_database_zip,
    snapshot_manifest,
    verify_dump,
    write_database_zip,
)
from knut_vandrar_backend.media.manifest import Manifest
from knut_vandrar_backend.media.presentation import Reporter
from knut_vandrar_backend.media.progress import BLOCK_SIZE, Progress


def test_database_zip_round_trip_and_streaming_progress(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    dump = b"data" * BLOCK_SIZE
    manifest = Manifest.create([], "test-revision", "test_schema")
    output = zip_output(tmp_path / "custom" / "database")
    seen: list[Progress] = []
    ticks = iter(range(50))
    monkeypatch.setattr(progress, "monotonic", lambda: float(next(ticks)))
    with local_temporary(output) as (temporary, stream):
        write_database_zip(
            stream, BytesIO(dump), manifest, len(dump), seen.append, source_environment="prod"
        )
        stream.flush()
        with read_database_zip(temporary) as (backup, archive):
            assert backup.manifest == manifest
            assert restore_source_environment(backup, None) == "prod"
            with pytest.raises(ValueError, match="differs from the backup metadata"):
                restore_source_environment(backup, "dev")
            assert set(archive.namelist()) == {DUMP_NAME, BACKUP_NAME, "manifest.json"}
            restored = BytesIO()
            verify_dump(archive, backup, seen.append, output=restored)
            assert restored.getvalue() == dump

    assert list(output.parent.iterdir()) == [output]
    assert snapshot_manifest(output) == manifest
    assert zip_output(output) == output
    assert any(
        item.event == "sample" and 0 < item.data < len(dump) and item.files == 0 for item in seen
    )


def test_database_zip_rejects_bad_payload_and_unexpected_members(tmp_path: Path) -> None:
    output = tmp_path / "backup.zip"
    dump = b"database dump"
    with output.open("wb") as stream:
        write_database_zip(
            stream,
            BytesIO(dump),
            Manifest.create([], "revision", "schema"),
            len(dump),
            source_environment="local",
        )

    with ZipFile(output) as archive:
        members = {name: archive.read(name) for name in archive.namelist()}

    with ZipFile(output, "w") as archive:
        for name, data in members.items():
            if name == DUMP_NAME:
                archive.writestr(name, b"x" * len(data))
            else:
                archive.writestr(name, data)

    with (
        read_database_zip(output) as (backup, archive),
        pytest.raises(ValueError, match="dump checksum mismatch"),
    ):
        verify_dump(archive, backup)

    with ZipFile(output, "a") as archive:
        archive.writestr("unexpected", b"unrelated")

    with pytest.raises(ValueError, match="Database ZIP must contain"), read_database_zip(output):
        pytest.fail("unexpected contents")


def test_legacy_backup_requires_declared_environment_for_restore(tmp_path: Path) -> None:
    buffer = BytesIO()
    manifest = Manifest.create([], "revision", "schema")
    write_database_zip(buffer, BytesIO(b"dump"), manifest, 4, source_environment="prod")
    path = tmp_path / "legacy.zip"
    with ZipFile(buffer) as archive, ZipFile(path, "w") as legacy:
        metadata = json.loads(archive.read(BACKUP_NAME))
        metadata.pop("source_environment")
        metadata["version"] = 1
        legacy.writestr(BACKUP_NAME, json.dumps(metadata))
        for name in (DUMP_NAME, "manifest.json"):
            legacy.writestr(name, archive.read(name))

    with read_database_zip(path) as (backup, _):
        with pytest.raises(ValueError, match="Supply --source-env"):
            restore_source_environment(backup, None)

        assert restore_source_environment(backup, "prod") == "prod"


def test_interrupted_archive_is_not_published(tmp_path: Path) -> None:
    output = default_output(tmp_path, Endpoint(tmp_path, "local", None))
    assert output.parent == tmp_path / "backups"
    assert output.name.startswith("knut-vandrar-local-") and output.name.endswith("Z.zip")
    with pytest.raises(KeyboardInterrupt), local_temporary(output) as (_, stream):
        stream.write(b"partial data")
        raise KeyboardInterrupt

    assert not list(output.parent.iterdir())


def test_redirected_progress_uses_no_control_codes() -> None:
    stream = StringIO()
    with Reporter(stream=stream) as report:
        report.header("Database backup", {"Source": "local"})
        report.start("Dumping PostgreSQL").finish()
        report.summary(
            "Database backup completed successfully", {"Size": report.bytes(458_000_000)}
        )

    text = stream.getvalue()
    assert "\033" not in text and "\r" not in text
    assert "%" not in text
    assert "458.0 MB" in text
