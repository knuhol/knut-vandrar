"""Transactional KV-55 invariants on a disposable PostgreSQL cluster."""

import os
import subprocess
import sys
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path
from threading import Barrier, Event
from uuid import UUID, uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import Engine, create_engine, func, make_url, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.tracks import delete_collection
from knut_vandrar_backend.models.enums import HikeStatus, RouteDirection
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import HikingLocation
from knut_vandrar_backend.models.track import TrackCollection
from knut_vandrar_backend.models.tracking import GarminPoint
from knut_vandrar_backend.tracking.garmin import Fix
from knut_vandrar_backend.tracking.ingest import ingest_fixes
from knut_vandrar_backend.tracks.selection import change_template, validate_selection


@pytest.fixture
def postgres() -> Iterator[Engine]:
    raw = os.getenv("KV55_TEST_POSTGRES_URL")
    if raw is None:
        pytest.skip("Set KV55_TEST_POSTGRES_URL to a disposable PostgreSQL cluster.")
    url = make_url(raw).set(drivername="postgresql+psycopg2")
    name = f"kv55_regression_{uuid4().hex}"
    driver = create_engine(url)
    engine = create_engine(url.set(database=name))
    with driver.connect().execution_options(isolation_level="AUTOCOMMIT") as admin:
        admin.exec_driver_sql(f"CREATE DATABASE {name}")
        try:
            subprocess.run(
                [sys.executable, "-m", "alembic", "upgrade", "head"],
                cwd=Path(__file__).resolve().parents[1],
                env={
                    **os.environ,
                    "DATABASE_URL": engine.url.render_as_string(hide_password=False),
                    "POSTGRES_PORT": str(url.port or 5432),
                    "PYTHONPATH": str(Path(__file__).resolve().parents[1] / "src"),
                },
                check=True,
                timeout=60,
            )
            yield engine
        finally:
            engine.dispose()
            admin.exec_driver_sql(f"DROP DATABASE {name}")
            driver.dispose()


def test_only_one_concurrent_hike_can_enter_ongoing(postgres: Engine) -> None:
    keys = [uuid4(), uuid4()]
    with Session(postgres) as db, db.begin():
        db.add_all(Hike(id=key, status=HikeStatus.PLANNED, published=True) for key in keys)
    barrier = Barrier(2, timeout=5)

    def start(key: UUID) -> bool:
        try:
            with Session(postgres) as db, db.begin():
                hike = db.get_one(Hike, key)
                barrier.wait()
                hike.status = HikeStatus.ONGOING
        except IntegrityError:
            return False
        return True

    with ThreadPoolExecutor(max_workers=2) as threads:
        assert sorted(threads.map(start, keys)) == [False, True]


def test_concurrent_template_deletion_checks_the_new_association(postgres: Engine) -> None:
    place, hike_id, template_id = uuid4(), uuid4(), uuid4()
    with Session(postgres) as db, db.begin():
        db.add_all(
            (
                HikingLocation(id=place),
                Hike(id=hike_id, location_id=place, published=False),
                TrackCollection(
                    id=template_id, location_id=place, source_id="fixture", name="Trail"
                ),
            )
        )

    deleting = Event()

    def remove() -> int:
        with Session(postgres) as db:
            deleting.set()
            try:
                return delete_collection(template_id, db).status_code
            except HTTPException as error:
                return error.status_code

    with ThreadPoolExecutor(max_workers=1) as threads, Session(postgres) as db:
        with db.begin():
            hike = db.get_one(Hike, hike_id)
            template = validate_selection(db, hike.id, place, template_id, lock=True)
            result = threads.submit(remove)
            assert deleting.wait(5)
            change_template(db, hike, template, confirmed=False)
            hike.route_direction = RouteDirection.FORWARD
        assert result.result(timeout=5) == 409


def test_raw_polling_fix_survives_editorial_rollback(postgres: Engine) -> None:
    key = uuid4()
    now = datetime.now(UTC)
    with Session(postgres, autoflush=False) as db, db.begin():
        hike = Hike(id=key, status=HikeStatus.ONGOING, published=True)
        db.add(hike)
        db.flush()
        fix = Fix("stored-raw-fix", now, now, {"valid": True, "event": "", "coordinates": [15, 59]})
        ingest_fixes(db, hike, [fix], now - timedelta(minutes=10), now)
        assert hike.actual_start_at is None
        assert "conflict" in hike.automation
    with Session(postgres) as db:
        assert db.scalar(select(func.count()).select_from(GarminPoint)) == 1
        assert db.get_one(Hike, key).status == HikeStatus.ONGOING
