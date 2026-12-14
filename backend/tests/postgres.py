"""Native test fixtures. Each test migrates a newly created schema on a disposable cluster."""

import os
import stat
from collections.abc import Iterator
from ipaddress import ip_address
from pathlib import Path
from uuid import uuid4

import pytest
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from alembic import command
from knut_vandrar_backend.database import dependencies
from knut_vandrar_backend.main import app


def native_url() -> str | None:
    target = os.getenv("TEST_POSTGRES_URL")
    if not target:
        return None
    # libpq can take a second address or connection service from the environment, even
    # when SQLAlchemy supplied an explicit host. No test borrows ambient connection settings.
    if any(
        os.getenv(name)
        for name in (
            "PGHOST",
            "PGHOSTADDR",
            "PGPORT",
            "PGDATABASE",
            "PGSERVICE",
            "PGSERVICEFILE",
            "PGOPTIONS",
            "PGUSER",
            "PGPASSWORD",
            "PGPASSFILE",
        )
    ):
        raise pytest.UsageError("TEST_POSTGRES_URL requires a clean libpq connection environment")
    try:
        url = make_url(target)
        if url.drivername not in {"postgresql", "postgresql+psycopg2"}:
            raise ValueError
        if not (url.username and url.port and 1 <= url.port <= 65535 and url.database == "kv_test"):
            raise ValueError
        if not ip_address(url.host or "").is_loopback:
            raise ValueError
        if url.query:
            # libpq's socket syntax uses one absolute host query parameter. Require a
            # private, explicitly owned directory; never use a default or multi-host socket.
            socket = url.query.get("host")
            if set(url.query) != {"host"} or not isinstance(socket, str) or "," in socket:
                raise ValueError
            directory = Path(socket)
            if not directory.is_absolute():
                raise ValueError
            directory = directory.resolve(strict=True)
            info = directory.stat()
            if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
                raise ValueError
            url = url.update_query_dict({"host": str(directory)})

        return url.set(drivername="postgresql+psycopg2").render_as_string(hide_password=False)
    except (OSError, ValueError, SQLAlchemyError):
        raise pytest.UsageError(
            "TEST_POSTGRES_URL requires an explicit local PostgreSQL test endpoint and kv_test database"
        ) from None


def pytest_sessionstart(session: pytest.Session) -> None:
    if os.getenv("REQUIRE_NATIVE_POSTGRES_TESTS") != "1":
        return
    target = native_url()
    if not target:
        raise pytest.UsageError("Native PostgreSQL coverage requires TEST_POSTGRES_URL")
    engine = create_engine(target, connect_args={"connect_timeout": 3})
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    except SQLAlchemyError:
        raise pytest.UsageError(
            "TEST_POSTGRES_URL must reach a disposable PostgreSQL cluster"
        ) from None
    finally:
        engine.dispose()


@pytest.fixture(scope="session")
def postgres_url() -> str:
    target = native_url()
    if not target:
        pytest.skip("Set TEST_POSTGRES_URL for the native PostgreSQL lane")

    return target


@pytest.fixture
def empty_postgres(postgres_url: str) -> Iterator[Engine]:
    schema = f"kv_test_{uuid4().hex}"
    admin = create_engine(postgres_url)
    with admin.begin() as connection:
        connection.execute(text(f"CREATE SCHEMA {schema}"))
    engine = create_engine(admin.url.update_query_dict({"options": f"-csearch_path={schema}"}))
    try:
        yield engine
    finally:
        engine.dispose()
        with admin.begin() as connection:
            connection.execute(text(f"DROP SCHEMA {schema} CASCADE"))
        admin.dispose()


@pytest.fixture
def migrated_postgres(empty_postgres: Engine) -> sessionmaker[Session]:
    with empty_postgres.begin() as connection:
        config = Config("alembic.ini")
        config.attributes["connection"] = connection
        command.upgrade(config, "head")
    return sessionmaker(bind=empty_postgres, autoflush=False)


@pytest.fixture(params=["065_hike_route_countries", "beta_future"])
def incompatible_postgres(
    empty_postgres: Engine, request: pytest.FixtureRequest
) -> Iterator[Engine]:
    """A rejected revision must keep its original marker, rows and table set."""
    with empty_postgres.begin() as db:
        db.exec_driver_sql("CREATE TABLE alembic_version (version_num varchar(32) PRIMARY KEY)")
        db.execute(
            text("INSERT INTO alembic_version VALUES (:version)"), {"version": request.param}
        )
        db.exec_driver_sql("CREATE TABLE sentinel (id integer PRIMARY KEY)")
        db.exec_driver_sql("INSERT INTO sentinel VALUES (42)")
        db.exec_driver_sql("CREATE TABLE translation_jobs (id uuid PRIMARY KEY)")
        db.exec_driver_sql("CREATE TABLE hike_photo_derivatives (photo_id uuid PRIMARY KEY)")

    yield empty_postgres

    with empty_postgres.connect() as db:
        assert set(inspect(db).get_table_names()) == {
            "alembic_version",
            "sentinel",
            "translation_jobs",
            "hike_photo_derivatives",
        }
        assert db.scalars(text("SELECT version_num FROM alembic_version")).all() == [request.param]
        assert db.scalars(text("SELECT id FROM sentinel")).all() == [42]
        assert db.scalar(text("SELECT count(*) FROM translation_jobs")) == 0
        assert db.scalar(text("SELECT count(*) FROM hike_photo_derivatives")) == 0


@pytest.fixture
def postgres_editor_client(
    editor_client: TestClient,
    migrated_postgres: sessionmaker[Session],
    monkeypatch: pytest.MonkeyPatch,
) -> Iterator[TestClient]:
    monkeypatch.setattr(dependencies, "SessionLocal", migrated_postgres)
    previous = app.state.testing_session_local
    app.state.testing_session_local = migrated_postgres
    try:
        yield editor_client
    finally:
        app.state.testing_session_local = previous
