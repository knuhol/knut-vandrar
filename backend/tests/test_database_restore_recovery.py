"""Exercise the restore CLI with genuine PostgreSQL archives and killed endpoints."""

import argparse
import fcntl
import json
import os
import shutil
import signal
import subprocess
import sys
from collections.abc import Iterator
from contextlib import contextmanager, redirect_stdout
from dataclasses import replace
from datetime import datetime
from io import StringIO
from pathlib import Path
from typing import IO, Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy import Connection, create_engine, event, text
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend.database.revision import supported_schema
from knut_vandrar_backend.database.session import create_database_engine
from knut_vandrar_backend.media import endpoint
from knut_vandrar_backend.media.cli import Endpoint, database_restore, reconcile_restore
from knut_vandrar_backend.media.database_backup import write_database_zip
from knut_vandrar_backend.media.inventory import pins_in
from knut_vandrar_backend.media.manifest import Manifest
from knut_vandrar_backend.media.presentation import Reporter
from knut_vandrar_backend.media.progress import Progress
from knut_vandrar_backend.media.restore import RestoreEvidence, databases, lock_cutover, maintenance
from knut_vandrar_backend.media.restore_identity import RestoreOperation
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.overnight import OvernightStay
from knut_vandrar_backend.overnights import osm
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
        if service == "restrict-staging":
            return [
                "psql",
                "-X",
                "-v",
                "ON_ERROR_STOP=1",
                "--dbname=postgres",
                f'--command=REVOKE CONNECT ON DATABASE "{args[0]}" FROM PUBLIC',
            ]
        if service == "sanitize-restore":
            return [
                "psql",
                "-X",
                "-v",
                "ON_ERROR_STOP=1",
                f"--dbname={args[0]}",
                f"--command=SET kv.preview_schema TO '{args[1]}'",
                "--file=-",
            ]
        if args[0] == "restore-reconcile" and self.loss == "unreachable":
            return [sys.executable, "-c", "raise SystemExit(255)"]
        if args[0] in {"check-maintenance", "check-restore-hold"}:
            return [sys.executable, "-c", "pass"]
        if args[0] == "cutover" and self.loss != "none":
            return [
                sys.executable,
                "-m",
                "tests.test_database_restore_recovery",
                self.loss,
                args[1],
            ]
        if args[0] == "cutover" and self.standalone_restore:
            return [sys.executable, *ENDPOINT, "cutover-quiesced", "test", args[1]]

        return [sys.executable, *ENDPOINT, args[0], "test", *args[1:]]


def native_endpoint(
    native: Native, monkeypatch: pytest.MonkeyPatch, report: Reporter
) -> NativeEndpoint:
    engine, env, _ = native
    for name in ("pg_dump", "pg_restore", "createdb", "psql"):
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

    return NativeEndpoint(Path(__file__).resolve().parents[2], "local", None, report)


def archive(
    native: Native,
    target: NativeEndpoint,
    output: Path,
    revision: str,
    declared: str,
    *,
    source_environment: str = "local",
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
            stream,
            source,
            Manifest.create([], "test", declared),
            dump.stat().st_size,
            source_environment=source_environment,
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


@pytest.mark.parametrize("cleanup_fails", [False, True])
def test_cross_environment_restore_cleans_staging_and_keeps_predecessor(
    native_media: Native, monkeypatch: pytest.MonkeyPatch, tmp_path: Path, cleanup_fails: bool
) -> None:
    engine, _, _ = native_media
    destination = engine.url.database or ""
    output = tmp_path / "restore.zip"
    with engine.begin() as db:
        db.exec_driver_sql(
            "INSERT INTO public.garmin_settings (password_ciphertext) VALUES ('fixture')"
        )
    hike_id = uuid4()
    with Session(engine) as session, session.begin():
        session.add(Hike(id=hike_id, status="planned", initial_status="planned"))
        session.flush()
        session.add(
            OvernightStay(
                hike_id=hike_id,
                latitude=59,
                longitude=15,
                manual=True,
                accommodation_type="shelter",
                overnight_dates=["2026-06-01"],
            )
        )

    with Reporter(stream=StringIO()) as report:
        target = native_endpoint(native_media, monkeypatch, report)
        command = target.command

        def launch(service: str, *args: str) -> list[str]:
            if service == "sanitize-restore" and cleanup_fails:
                return command(service, args[0], "beta_invalid")

            return command(service, *args)

        monkeypatch.setattr(target, "command", launch)
        archive(native_media, target, output, HEAD, HEAD, source_environment="prod")
        preflight = database_restore(
            target, argparse.Namespace(source=output, dry_run=True), report, destination
        )
        assert "Cross-environment cleanup" in preflight.details
        assert "Destination map enrichment" in preflight.details
        with engine.connect() as db:
            assert db.exec_driver_sql("SELECT count(*) FROM garmin_settings").scalar_one() == 1

        monkeypatch.setattr(sys, "stdin", StringIO(f"restore local {destination}\n"))
        result = database_restore(
            target, argparse.Namespace(source=output, dry_run=False), report, destination
        )
        operation = RestoreOperation(result.details["Restore operation"], destination)
        try:
            if cleanup_fails:
                assert result.code == 1 and "Staging custody" in result.details
                with maintenance(engine.url) as admin:
                    public_connect = admin.execute(
                        text("""
                            SELECT EXISTS (
                                SELECT FROM pg_database, LATERAL aclexplode(datacl) AS grant_item
                                WHERE datname = :name AND grantee = 0 AND privilege_type = 'CONNECT'
                            )
                        """),
                        {"name": operation.staged},
                    ).scalar_one()
                    assert not public_connect
                with engine.connect() as db:
                    assert (
                        db.exec_driver_sql("SELECT count(*) FROM garmin_settings").scalar_one() == 1
                    )

                return

            assert result.code == 0, result
            engine.dispose()
            with engine.connect() as db:
                assert db.exec_driver_sql("SELECT count(*) FROM garmin_settings").scalar_one() == 0

            lookups: list[tuple[float, float]] = []

            def public_map(latitude: float, longitude: float, _now: datetime) -> str:
                lookups.append((latitude, longitude))

                return "land"

            monkeypatch.setattr(osm, "SessionLocal", sessionmaker(bind=engine))
            monkeypatch.setattr(osm, "check_location", public_map)
            osm.enrich_next()
            assert lookups == [(59, 15)]

            with maintenance(engine.url) as control:
                lock_cutover(control, RestoreOperation(uuid4().hex[:24], destination))
                busy = reconcile_restore(target, report, operation)
                assert busy.code == 1
                assert busy.details["Prior verification"] == "Passed"
            assert reconcile_restore(target, report, operation).code == 0

            previous = create_database_engine(engine.url.set(database=operation.previous))
            try:
                with previous.connect() as db:
                    statement = "SELECT password_ciphertext FROM garmin_settings"
                    assert db.exec_driver_sql(statement).scalar_one() == "fixture"
            finally:
                previous.dispose()
        finally:
            with maintenance(engine.url) as admin:
                admin.execution_options(isolation_level="AUTOCOMMIT")
                for name in (operation.staged, operation.previous):
                    admin.exec_driver_sql(f"DROP DATABASE IF EXISTS {name} WITH (FORCE)")


def test_live_restore_rejects_an_older_destination_endpoint(
    native_media: Native, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    engine, _, _ = native_media
    output = tmp_path / "restore.zip"
    with Reporter(stream=StringIO()) as report:
        target = native_endpoint(native_media, monkeypatch, report)
        archive(native_media, target, output, HEAD, HEAD)
        command = target.command

        def launch(service: str, *args: str) -> list[str]:
            if args[0] == "restore-schema":
                return [
                    sys.executable,
                    "-c",
                    "import json,sys; print(json.dumps({'database':sys.argv[1], 'schema':sys.argv[2]}))",
                    engine.url.database or "",
                    HEAD,
                ]

            return command(service, *args)

        monkeypatch.setattr(target, "command", launch)
        before = database_names(engine.connect())
        with pytest.raises(ValueError, match="Update the destination backend"):
            database_restore(
                target,
                argparse.Namespace(source=output, dry_run=False),
                report,
                engine.url.database or "",
            )

        assert database_names(engine.connect()) == before


@pytest.mark.parametrize("environment", ["dev", "prod"])
def test_vps_rotation_keeps_three_newest_without_changing_media(
    native_media: Native, monkeypatch: pytest.MonkeyPatch, tmp_path: Path, environment: str
) -> None:
    engine, _, root = native_media
    destination = engine.url.database or ""
    output = tmp_path / "restore.zip"
    state = tmp_path / "restore-state"
    state.mkdir()
    lock_file = state / f"{environment}.lock"
    lock_file.touch()
    # Reverse lexical order so it cannot coincidentally match cutover order.
    operations = [RestoreOperation(char * 24, destination) for char in "edcba"]
    oldest, second, third, fourth, latest = operations
    staging = RestoreOperation("f" * 24, destination).staged

    with Reporter(stream=StringIO()) as report, maintenance(engine.url) as admin:
        admin.execution_options(isolation_level="AUTOCOMMIT")
        target = native_endpoint(native_media, monkeypatch, report)
        target.environment = environment
        target.standalone_restore = True
        monkeypatch.setenv("DEPLOYMENT_ENVIRONMENT", environment)
        archive(native_media, target, output, HEAD, HEAD, source_environment=environment)
        original_archive = output.read_bytes()
        engine.dispose()

        def rotate(operation: RestoreOperation) -> dict[str, Any]:
            result = json.loads(
                target.backend(
                    "restore-rotate", b"", environment, operation.id, destination, str(state)
                )
            )
            assert isinstance(result, dict)

            return result

        def exists(operation: RestoreOperation) -> bool:
            return operation.previous in databases(admin, operation)

        try:
            for operation in operations:
                monkeypatch.setattr(
                    "knut_vandrar_backend.media.cli.uuid4",
                    lambda op=operation: UUID(hex=op.id + "0" * 8),
                )
                monkeypatch.setattr(sys, "stdin", StringIO(f"restore local {destination}\n"))
                result = database_restore(
                    target, argparse.Namespace(source=output, dry_run=False), report, destination
                )
                assert result.code == 0, result
                assert result.details["Restore operation"] == operation.id
                if operation in (oldest, second, third):
                    assert rotate(operation) == {"retired": [], "warning": None}
                elif operation == fourth and environment == "dev":
                    assert rotate(operation) == {"retired": [oldest.previous], "warning": None}
                elif operation == fourth:
                    client_engine = create_database_engine(engine.url.set(database=oldest.previous))
                    try:
                        with client_engine.connect() as client:
                            outcome = rotate(operation)
                            assert outcome["warning"] and outcome["retired"] == []
                            assert all(exists(op) for op in operations[:4])
                            assert client.exec_driver_sql("SELECT 1").scalar_one() == 1
                    finally:
                        client_engine.dispose()

            remaining = operations
            if environment == "dev":
                remaining = operations[1:]
            assert all(exists(op) for op in remaining)
            stale = rotate(fourth)
            assert stale["warning"] and stale["retired"] == []

            other_environment = "prod"
            if environment == "prod":
                other_environment = "dev"

            with pytest.raises(ValueError, match="environment"):
                target.backend(
                    "restore-rotate", b"", other_environment, latest.id, destination, str(state)
                )
            assert all(exists(op) for op in remaining)

            hold = state / f"{environment}.restore"
            hold.touch()
            assert "maintenance hold" in rotate(latest)["warning"]
            assert all(exists(op) for op in remaining)
            hold.unlink()

            with lock_file.open("rb") as lease:
                fcntl.flock(lease, fcntl.LOCK_SH)
                assert "acquired the lock" in rotate(latest)["warning"]
                assert all(exists(op) for op in remaining)

            admin.exec_driver_sql(f"CREATE DATABASE {staging}")
            assert rotate(latest)["warning"]
            assert all(exists(op) for op in remaining)
            admin.exec_driver_sql(f"DROP DATABASE {staging}")

            active = RestoreEvidence.read(databases(admin, latest)[destination][1])
            assert active is not None
            replace(active, media={"valid": 0, "missing": 1, "corrupt": 0}).write(
                admin, destination
            )
            assert rotate(latest)["warning"]
            assert all(exists(op) for op in remaining)
            active.write(admin, destination)

            protected = remaining[0].previous
            admin.exec_driver_sql(f"ALTER DATABASE {protected} ALLOW_CONNECTIONS false")
            assert rotate(latest)["warning"]
            assert all(exists(op) for op in remaining)
            admin.exec_driver_sql(f"ALTER DATABASE {protected} ALLOW_CONNECTIONS true")

            # The third predecessor carries the evidence that identifies the second.
            record = RestoreEvidence.read(databases(admin, third)[third.previous][1])
            assert record is not None
            replace(record, original_oid=record.original_oid + 1).write(admin, third.previous)
            assert rotate(latest)["warning"]
            assert all(exists(op) for op in remaining)
            record.write(admin, third.previous)

            pins = pins_in(root)
            assert pins
            excess = [op.previous for op in remaining[:-3]]
            assert rotate(latest) == {
                "retired": excess,
                "warning": None,
            }
            assert all(exists(op) for op in (third, fourth, latest))
            assert not exists(oldest) and not exists(second)
            assert pins_in(root) == pins
            assert output.read_bytes() == original_archive
            assert rotate(latest) == {"retired": [], "warning": None}
        finally:
            for name in (
                staging,
                *(op.staged for op in operations),
                *(op.previous for op in operations),
            ):
                admin.exec_driver_sql(f"DROP DATABASE IF EXISTS {name} WITH (FORCE)")


def test_vps_cutover_refuses_a_writer_returning_during_staging(
    native_media: Native, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    engine, _, _ = native_media
    destination = engine.url.database or ""
    output = tmp_path / "restore.zip"
    with Reporter(stream=StringIO()) as report, engine.connect() as writer:
        target = native_endpoint(native_media, monkeypatch, report)
        target.environment = "prod"
        target.standalone_restore = True
        archive(native_media, target, output, HEAD, HEAD, source_environment="prod")
        pg = target.pg

        def run(
            *args: str,
            source: IO[bytes] | None = None,
            output: IO[bytes] | int = subprocess.DEVNULL,
        ) -> None:
            pg(*args, source=source, output=output)
            if args[0] == "pg_restore" and any(
                arg.startswith("--dbname=kv_restore_") for arg in args
            ):
                writer.execute(
                    text(
                        "INSERT INTO hikes(id,status,initial_status) VALUES (:id,'planned','planned')"
                    ),
                    {"id": PREVIOUS},
                )
                writer.commit()

        monkeypatch.setattr(target, "pg", run)
        monkeypatch.setattr(sys, "stdin", StringIO(f"restore local {destination}\n"))
        result = database_restore(
            target, argparse.Namespace(source=output, dry_run=False), report, destination
        )
        operation = RestoreOperation(result.details["Restore operation"], destination)
        try:
            assert result.code == 1
            assert result.details["Active database"] == "Original database"
            assert writer.exec_driver_sql("SELECT id FROM hikes").scalar_one() == PREVIOUS
        finally:
            with maintenance(engine.url) as admin:
                admin.execution_options(isolation_level="AUTOCOMMIT")
                admin.exec_driver_sql(f"DROP DATABASE IF EXISTS {operation.staged} WITH (FORCE)")


@pytest.mark.parametrize(
    ("loss", "expected", "switched"),
    [
        ("before", "failed before cutover", False),
        ("during", "failed before cutover", False),
        ("after-commit", "cutover succeeded, verification incomplete", True),
        ("post-check", "cutover succeeded, verification incomplete", True),
        ("ack", "completed", True),
        ("dev-ack", "DEV service readiness could not be verified", True),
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
        if loss == "dev-ack":
            target.environment = "dev"
            target.standalone_restore = True
            target.loss = "ack"
        else:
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
            if loss == "dev-ack":
                assert result.details["Database verification"] == "Passed (reconciled)"
                assert "Unverified" in result.details["DEV service readiness"]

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


def test_location_database_and_media_round_trip(
    native_media: Native,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    api_auth: None,
    api_services: None,
) -> None:
    import json

    from fastapi.testclient import TestClient
    from sqlalchemy.orm import Session, sessionmaker

    from knut_vandrar_backend.main import app
    from knut_vandrar_backend.media.cli import database_dump, media_export, media_import
    from knut_vandrar_backend.media.inventory import check_references, media_references
    from knut_vandrar_backend.media.storage import media_path
    from tests.conftest import mounted_api_database
    from tests.helpers import TEST_WRITE_TOKEN, _png_image, _save_translation
    from tests.test_kv55_domain import publishable_plan
    from tests.test_location_geometry import BOUNDARY

    engine, _, root = native_media
    database = engine.url.database or ""
    sessions = sessionmaker[Session](bind=engine, autoflush=False)
    with (
        mounted_api_database(sessions, monkeypatch),
        TestClient(app, headers={"Authorization": f"Bearer {TEST_WRITE_TOKEN}"}) as editor,
        TestClient(app) as reader,
    ):
        hike, _, _ = publishable_plan(editor)
        place = editor.get("/api/hikes/" + hike).json()["location"]["id"]
        path = f"/api/locations/{place}"
        gallery = path + "/photos"
        assert editor.put(
            path + "/polygon?filename=test.geojson&expected=none",
            content=json.dumps(BOUNDARY).encode(),
        ).is_success
        assert editor.patch(
            path,
            json={
                "changes": [
                    {"path": ["source", "description_markdown"], "before": None, "value": "**Les**"}
                ]
            },
        ).is_success
        assert _save_translation(
            editor, "location", "description_markdown", place, "sv", "**Skog**"
        ).is_success
        source = editor.post(f"/api/hikes/{hike}/photos", content=_png_image((92, 71))).json()["id"]
        group = editor.get(gallery).json()
        inherited = next(item["id"] for item in group["items"] if item["source_id"] == source)
        direct = group["cover_id"]
        assert editor.patch(
            f"{gallery}/{inherited}?source_id={source}",
            json={"changes": [{"path": ["source", "alt"], "before": "", "value": "Les"}]},
        ).is_success
        assert _save_translation(
            editor, "location_photo", "alt", inherited, "sv", "Skog"
        ).is_success
        assert editor.put(
            gallery + "/selection",
            json={
                "visibility": [{"id": inherited, "source_id": source, "visible": True}],
                "cover": {"expected": direct, "photo_id": inherited},
                "featured": {"expected": [], "ids": [direct, inherited]},
            },
        ).is_success
        assert editor.put(
            gallery + "/order",
            json={
                "expected": [direct, inherited],
                "expected_visible": [direct, inherited],
                "ids": [inherited, direct],
            },
        ).is_success
        before = reader.get(path + "/destination?locale=sv").json()
        assert before["cover_id"] == inherited and before["geometry"] == BOUNDARY
        assert before["location"]["description_markdown"] == "**Skog**"
        assert before["featured"][1]["alt"] == "Skog"
        with engine.connect() as db:
            _, keys = media_references(db)
        assert any(k.startswith("tracks/") for k in keys)
        with Reporter(stream=StringIO()) as report:
            target = native_endpoint(native_media, monkeypatch, report)
            db_zip, media_zip = tmp_path / "locations.zip", tmp_path / "media.zip"
            assert database_dump(target, report, database, db_zip).code == 0
            assert (
                media_export(target, argparse.Namespace(snapshot=db_zip), report, media_zip).code
                == 0
            )
            # Only the disposable cluster and temporary volume owned by native_media are changed.
            with engine.begin() as db:
                db.execute(text("DELETE FROM location_photo_positions"))
                db.execute(text("DELETE FROM location_photos"))
                db.execute(text("UPDATE hiking_locations SET published=false, polygon=NULL"))
            for key in keys:
                media_path(root, key).unlink()
            assert reader.get(path + "/destination?locale=sv").status_code == 404
            assert media_import(target, argparse.Namespace(source=media_zip), report).code == 0
            assert check_references(root, keys)[1:] == ([], [])
            engine.dispose()
            monkeypatch.setattr(sys, "stdin", StringIO(f"restore local {database}\n"))
            result = database_restore(
                target, argparse.Namespace(source=db_zip, dry_run=False), report, database
            )
            operation = RestoreOperation(result.details["Restore operation"], database)
            try:
                assert result.code == 0
                assert reader.get(path + "/destination?locale=sv").json() == before
                assert reader.get(before["cover_url"] + "&variant=wide").is_success
                restored = reader.get(gallery + "?locale=sv").json()
                assert [item["id"] for item in restored["items"]] == [inherited, direct]
                assert restored["featured_ids"] == [direct, inherited]
                for key in (direct, inherited):
                    assert editor.get(f"{gallery}/{key}/original").is_success
                assert editor.get(f"/api/photos/{source}").json()["alt"] == ""
                with engine.connect() as db:
                    assert media_references(db)[1] == keys
            finally:
                with maintenance(engine.url) as admin:
                    admin.execution_options(isolation_level="AUTOCOMMIT")
                    admin.exec_driver_sql(
                        f"DROP DATABASE IF EXISTS {operation.previous} WITH (FORCE)"
                    )


if __name__ == "__main__":
    faulted_cutover(sys.argv[1], sys.argv[2])
