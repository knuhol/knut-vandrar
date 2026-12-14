"""Exercise the restore CLI with genuine PostgreSQL archives and killed endpoints."""

import argparse
import os
import shutil
import signal
import sys
from collections.abc import Iterator
from contextlib import contextmanager, redirect_stdout
from io import StringIO
from pathlib import Path
from typing import Any
from uuid import UUID

import pytest
from sqlalchemy import Connection, create_engine, event, text

from knut_vandrar_backend.database.revision import supported_schema
from knut_vandrar_backend.database.session import create_database_engine
from knut_vandrar_backend.media import endpoint
from knut_vandrar_backend.media.cli import Endpoint, database_restore, reconcile_restore
from knut_vandrar_backend.media.database_backup import write_database_zip
from knut_vandrar_backend.media.manifest import Manifest
from knut_vandrar_backend.media.presentation import Reporter
from knut_vandrar_backend.media.progress import Progress
from knut_vandrar_backend.media.restore import maintenance
from knut_vandrar_backend.media.restore_identity import RestoreOperation
from tests import test_media_transaction_recovery as media_recovery
from tests.test_media_transaction_recovery import ENDPOINT, Native

native_media = media_recovery.native_media

HEAD = supported_schema()
INCOMING = UUID(int=801)
PREVIOUS = UUID(int=802)


class NativeEndpoint(Endpoint):
    loss = "none"

    def command(self, service: str, *args: str) -> list[str]:
        if service == "postgres":
            return list(args)
        if args[0] == "restore-reconcile" and self.loss == "unreachable":
            return [sys.executable, "-c", "raise SystemExit(255)"]
        if args[0] == "cutover" and self.loss != "none":
            return [
                sys.executable,
                "-m",
                "tests.test_database_restore_recovery",
                self.loss,
                args[1],
            ]

        return [sys.executable, *ENDPOINT, args[0], "test", *args[1:]]


def native_endpoint(
    native: Native, monkeypatch: pytest.MonkeyPatch, report: Reporter
) -> NativeEndpoint:
    engine, env, _ = native
    for name in ("pg_dump", "pg_restore", "createdb"):
        if shutil.which(name) is None:
            pytest.fail(f"Native restore tests require {name} on PATH", pytrace=False)

    for key in ("DATABASE_URL", "POSTGRES_PORT", "PYTHONPATH", "MEDIA_ROOT"):
        monkeypatch.setenv(key, env[key])

    monkeypatch.setenv(
        "PGHOST", str(engine.url.query.get("host") or engine.url.host or "127.0.0.1")
    )
    monkeypatch.setenv("PGPORT", str(engine.url.port))
    monkeypatch.setenv("PGUSER", engine.url.username or "")
    monkeypatch.setenv("PGPASSWORD", engine.url.password or "")

    return NativeEndpoint(Path.cwd(), "local", None, report)


def archive(
    native: Native, target: NativeEndpoint, output: Path, revision: str, declared: str
) -> None:
    engine, _, _ = native
    with engine.begin() as db:
        db.execute(text("DELETE FROM alembic_version"))
        if revision:
            db.execute(text("INSERT INTO alembic_version VALUES (:rev)"), {"rev": revision})

    dump = output.with_suffix(".dump")
    with dump.open("wb") as stream:
        target.pg("pg_dump", "--format=custom", f"--dbname={engine.url.database}", output=stream)

    with dump.open("rb") as source, output.open("wb") as stream:
        write_database_zip(
            stream, source, Manifest.create([], "test", declared), dump.stat().st_size
        )

    with engine.begin() as db:
        db.execute(text("DELETE FROM alembic_version"))
        db.execute(text("INSERT INTO alembic_version VALUES (:rev)"), {"rev": HEAD})


@pytest.mark.parametrize(
    ("dry_run", "revision", "declared", "active", "message"),
    [
        pytest.param(
            True,
            "065_hike_route_countries",
            "065_hike_route_countries",
            HEAD,
            "is incompatible",
            id="dry-run-alpha",
        ),
        pytest.param(
            False,
            "065_hike_route_countries",
            "065_hike_route_countries",
            HEAD,
            "is incompatible",
            id="restore-alpha",
        ),
        pytest.param(
            True, "beta_future", "beta_future", HEAD, "is incompatible", id="future-archive"
        ),
        pytest.param(
            False,
            "055_unified_tags",
            HEAD,
            HEAD,
            "differs from PostgreSQL dump schema",
            id="wrong-manifest",
        ),
        pytest.param(
            True, "", HEAD, HEAD, "exactly one valid Alembic revision", id="missing-revision"
        ),
        pytest.param(
            False,
            HEAD,
            HEAD,
            "065_hike_route_countries",
            "Incompatible database revision",
            id="wrong-destination-generation",
        ),
    ],
)
def test_archive_schema_blocks_before_confirmation_or_staging(
    native_media: Native,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    dry_run: bool,
    revision: str,
    declared: str,
    active: str,
    message: str,
) -> None:
    engine, _, _ = native_media
    destination = engine.url.database or ""
    output = tmp_path / "restore.zip"
    with Reporter(stream=StringIO()) as report:
        target = native_endpoint(native_media, monkeypatch, report)
        archive(native_media, target, output, revision, declared)
        with engine.begin() as db:
            db.execute(text("UPDATE alembic_version SET version_num = :active"), {"active": active})

        before = database_names(engine.connect())
        with pytest.raises(ValueError, match=message):
            database_restore(
                target, argparse.Namespace(source=output, dry_run=dry_run), report, destination
            )

        assert database_names(engine.connect()) == before
        assert isinstance(report.stream, StringIO)
        assert "Type " not in report.stream.getvalue()
        assert "Creating a staging database" not in report.stream.getvalue()


def database_names(connection: Connection) -> set[str]:
    with connection:
        return set(connection.exec_driver_sql("SELECT datname FROM pg_database").scalars())


def hike_ids(engine_url: str, database: str) -> set[UUID]:
    engine = create_engine(engine_url)
    other = create_database_engine(engine.url.set(database=database))
    engine.dispose()
    try:
        with other.connect() as db:
            return set(db.exec_driver_sql("SELECT id FROM hikes").scalars())
    finally:
        other.dispose()


@pytest.mark.parametrize(
    ("loss", "expected", "switched"),
    [
        ("before", "failed before cutover", False),
        ("during", "failed before cutover", False),
        ("after-commit", "cutover succeeded, verification incomplete", True),
        ("post-check", "cutover succeeded, verification incomplete", True),
        ("ack", "completed", True),
        ("unreachable", "outcome unknown", True),
    ],
)
def test_restore_reconciles_real_rename_and_lost_transport(
    native_media: Native,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    loss: str,
    expected: str,
    switched: bool,
) -> None:
    engine, env, _ = native_media
    destination = engine.url.database or ""
    output = tmp_path / "restore.zip"
    stream = StringIO()
    with Reporter(stream=stream) as report:
        target = native_endpoint(native_media, monkeypatch, report)
        with engine.begin() as db:
            db.execute(
                text(
                    "INSERT INTO hikes(id, published, status, initial_status) VALUES (:id, false, 'planned', 'planned')"
                ),
                {"id": INCOMING},
            )

        archive(native_media, target, output, HEAD, HEAD)
        preflight = database_restore(
            target, argparse.Namespace(source=output, dry_run=True), report, destination
        )
        assert preflight.code == 0
        with engine.begin() as db:
            db.execute(text("UPDATE hikes SET id=:id"), {"id": PREVIOUS})

        monkeypatch.setattr(sys, "stdin", StringIO(f"restore local {destination}\n"))
        target.loss = loss
        result = database_restore(
            target, argparse.Namespace(source=output, dry_run=False), report, destination
        )
        operation = RestoreOperation(result.details["Restore operation"], destination)
        try:
            assert expected in (result.title or "completed")
            if loss == "ack":
                assert result.code == 0
            else:
                assert result.code == 1

            log = stream.getvalue()
            assert log.index(operation.previous) < log.index("Type ")
            if loss == "unreachable":
                assert "may already have changed" in result.details["Recovery"]
                assert f"--reconcile {operation.id}" in result.details["Next action"]
            if switched:
                active_id, retained_id = INCOMING, PREVIOUS
                retained_database = operation.previous
            else:
                active_id, retained_id = PREVIOUS, INCOMING
                retained_database = operation.staged

            assert hike_ids(env["DATABASE_URL"], destination) == {active_id}
            assert hike_ids(env["DATABASE_URL"], retained_database) == {retained_id}

            target.loss = "none"
            reconciled = reconcile_restore(target, report, operation)
            if loss == "unreachable":
                assert reconciled.code == 0

            assert hike_ids(env["DATABASE_URL"], destination) == {active_id}
        finally:
            with maintenance(engine.url) as admin:
                admin.execution_options(isolation_level="AUTOCOMMIT")
                for name in (operation.staged, operation.previous):
                    admin.exec_driver_sql(f"DROP DATABASE IF EXISTS {name} WITH (FORCE)")


def kill() -> None:
    os.kill(os.getpid(), signal.SIGKILL)


def faulted_cutover(mode: str, operation_id: str) -> None:
    def progress(state: Progress) -> None:
        if (
            mode == "before" and state.stage == "Checking the restored database before cutover"
        ) or (
            mode == "after-commit"
            and state.stage == "Switching the active database"
            and state.event == "finish"
        ):
            kill()

    def stop_inside_rename(_db: Connection, _cursor: Any, sql: str, *_args: Any) -> None:
        if sql.startswith('ALTER DATABASE "kv_restore_'):
            kill()

    original_snapshot = endpoint.snapshot
    active_reads = 0

    if mode == "during":
        event.listen(Connection, "before_cursor_execute", stop_inside_rename)
    if mode == "post-check":

        @contextmanager
        def fail_on_second_active_read(database: str | None = None) -> Iterator[Connection]:
            nonlocal active_reads
            if database is None:
                active_reads += 1
                if active_reads == 2:
                    kill()

            with original_snapshot(database) as db:
                yield db

        endpoint.snapshot = fail_on_second_active_read

    endpoint.progress = progress
    if mode in {"ack", "unreachable"}:
        with Path(os.devnull).open("w") as sink, redirect_stdout(sink):
            endpoint.serve("cutover", "test", [operation_id])

        raise SystemExit(255)

    endpoint.serve("cutover", "test", [operation_id])


if __name__ == "__main__":
    faulted_cutover(sys.argv[1], sys.argv[2])
