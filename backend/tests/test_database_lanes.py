"""Negative controls for database isolation, migration tooling and the request test lane."""

from pathlib import Path
from shutil import copytree
from uuid import uuid4

import pytest
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.script import ScriptDirectory
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from alembic import command
from knut_vandrar_backend import main
from knut_vandrar_backend.database.base import Base
from knut_vandrar_backend.models.location import LocationTranslation
from tests.postgres import native_url, pytest_sessionstart


@pytest.mark.parametrize("target", ["missing", "sqlite", "unreachable"])
def test_required_native_lane_fails_before_collection(
    target: str, monkeypatch: pytest.MonkeyPatch, tmp_path: Path, request: pytest.FixtureRequest
) -> None:
    monkeypatch.setenv("REQUIRE_NATIVE_POSTGRES_TESTS", "1")
    if target == "missing":
        monkeypatch.delenv("TEST_POSTGRES_URL", raising=False)
    elif target == "sqlite":
        monkeypatch.setenv("TEST_POSTGRES_URL", "sqlite://")
    else:
        monkeypatch.setenv(
            "TEST_POSTGRES_URL",
            f"postgresql://fixture:synthetic@127.0.0.1:5432/kv_test?host={tmp_path}",
        )
    with pytest.raises(pytest.UsageError, match="TEST_POSTGRES_URL") as rejected:
        pytest_sessionstart(request.session)
    assert "synthetic" not in str(rejected.value)


@pytest.mark.parametrize(
    "target",
    [
        "postgresql://fixture@server.invalid:5432/kv_test",
        "postgresql://fixture@/kv_test",
        "postgresql://fixture@127.0.0.1/kv_test",
        "postgresql://fixture@127.0.0.1:5432/postgres",
        "postgresql://fixture@127.0.0.1:5432/kv_test?host=server.invalid",
        "postgresql://fixture@127.0.0.1:5432/kv_test?hostaddr=198.51.100.1",
        "postgresql://fixture@127.0.0.1:5432/kv_test?dbname=other",
        "postgresql://fixture@127.0.0.1:5432/kv_test?service=other",
        "postgresql://fixture@127.0.0.1:5432/kv_test?options=other",
    ],
)
def test_native_selection_refuses_implicit_or_overridden_endpoints(
    target: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("TEST_POSTGRES_URL", target)
    with pytest.raises(pytest.UsageError, match="TEST_POSTGRES_URL") as rejected:
        native_url()
    assert target not in str(rejected.value)


@pytest.mark.parametrize("name", ["PGSERVICE", "PGHOSTADDR", "PGOPTIONS"])
def test_native_selection_refuses_environment_overrides(
    name: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("TEST_POSTGRES_URL", "postgresql://fixture@127.0.0.1:5432/kv_test")
    monkeypatch.setenv(name, "other")
    with pytest.raises(pytest.UsageError, match="libpq"):
        native_url()


def test_native_socket_requires_its_own_private_directory(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    socket = tmp_path / "postgres"
    socket.mkdir(mode=0o700)
    target = f"postgresql+psycopg2://fixture@127.0.0.1:5432/kv_test?host={socket}"
    monkeypatch.setenv("TEST_POSTGRES_URL", target)
    assert native_url()
    socket.chmod(0o755)
    with pytest.raises(pytest.UsageError, match="TEST_POSTGRES_URL"):
        native_url()


def test_sqlite_rejects_an_orphan_on_each_connection(api_database: sessionmaker[Session]) -> None:
    with api_database() as first, api_database() as second:
        for db in (first, second):
            assert db.scalar(text("PRAGMA foreign_keys")) == 1
        for db in (first, second):
            db.add(LocationTranslation(location_id=uuid4(), locale_code="en", name="Orphan"))
            with pytest.raises(IntegrityError, match="FOREIGN KEY"):
                db.flush()


def test_ordinary_request_startup_skips_the_scheduler(
    api_database: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    def unexpected(*args: object) -> None:
        pytest.fail("The request fixture started a background worker or credential check")

    monkeypatch.setattr(main, "run_periodically", unexpected)
    monkeypatch.setattr(main, "validate_garmin_credential", unexpected)
    with TestClient(main.app) as reader:
        assert reader.get("/health").status_code == 200


def test_create_next_revision_on_migrated_postgres(
    migrated_postgres: sessionmaker[Session], tmp_path: Path
) -> None:
    migrations = copytree(Path("alembic"), tmp_path / "alembic")
    config = Config("alembic.ini")
    config.set_main_option("script_location", str(migrations))
    current = ScriptDirectory.from_config(config).get_current_head()
    next_revision = "batch05_fixture"
    command.revision(config, message="Synthetic revision", rev_id=next_revision)
    revision = ScriptDirectory.from_config(config).get_revision(next_revision)
    assert revision is not None and revision.down_revision == current
    with migrated_postgres.begin() as db:
        connection = db.connection()
        config.attributes["connection"] = connection
        command.upgrade(config, next_revision)
        assert MigrationContext.configure(connection).get_current_revision() == next_revision
        # Render the real autogenerator output in the copy as well. Its known archive
        # and type proposals are inspection-only and must never be applied here.
        command.revision(
            config,
            message="Synthetic schema comparison",
            rev_id="batch05_preview",
            autogenerate=True,
        )
        preview = ScriptDirectory.from_config(config).get_revision("batch05_preview")
        assert preview is not None and preview.down_revision == next_revision
        assert callable(preview.module.upgrade)
        assert MigrationContext.configure(connection).get_current_revision() == next_revision
        assert current is not None
        command.downgrade(config, current)
        assert MigrationContext.configure(connection).get_current_revision() == current


def test_native_metadata_differences_match_the_preserved_archive_and_locale_width(
    migrated_postgres: sessionmaker[Session],
) -> None:
    with migrated_postgres() as db:
        differences = compare_metadata(MigrationContext.configure(db.connection()), Base.metadata)
    # Only Batch 11/12 may reconcile these audited exceptions. Never apply this comparison.
    removed = [item[1].name for item in differences if item[0] == "remove_table"]
    types = [
        (change[0], change[2], change[3], str(change[5]), str(change[6]))
        for group in differences
        if isinstance(group, list)
        for change in group
    ]
    assert removed == ["legacy_translation_configuration_snapshots"]
    assert types == [
        ("modify_type", "field_translations", "target_locale", "VARCHAR(10)", "VARCHAR(12)")
    ]
    assert len(differences) == 2, differences
