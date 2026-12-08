"""Verify relationship deletion against the database's real row and FK locks."""

from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from os import getenv
from pathlib import Path
from time import monotonic, sleep
from uuid import uuid4

import pytest
from alembic.config import Config
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from alembic import command
from knut_vandrar_backend import settings as config
from knut_vandrar_backend.api import locations, tracks
from knut_vandrar_backend.models.enums import RouteDirection
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import HikingLocation
from knut_vandrar_backend.models.track import TrackCollection


@pytest.fixture
def migrated_postgres(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> Iterator[sessionmaker[Session]]:
    url = getenv("KV56_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Set KV56_TEST_POSTGRES_URL to a disposable PostgreSQL database")
    schema = f"kv56_{uuid4().hex}"
    admin = create_engine(url)
    assert admin.dialect.name == "postgresql"
    with admin.begin() as conn:
        conn.execute(text(f"CREATE SCHEMA {schema}"))
    engine = create_engine(admin.url.update_query_dict({"options": f"-csearch_path={schema}"}))
    try:
        with monkeypatch.context() as patch:
            patch.setattr(
                config,
                "settings",
                replace(
                    config.settings,
                    database_url=engine.url,
                    media_root=tmp_path / "migration-media",
                ),
            )
            command.upgrade(Config("alembic.ini"), "head")
        yield sessionmaker(bind=engine, autoflush=False)
    finally:
        engine.dispose()
        with admin.begin() as conn:
            conn.execute(text(f"DROP SCHEMA {schema} CASCADE"))
        admin.dispose()


@pytest.fixture
def postgres_editor_client(
    client: TestClient, migrated_postgres: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> TestClient:
    from knut_vandrar_backend.database.dependencies import get_db
    from knut_vandrar_backend.main import app

    def isolated_session() -> Iterator[Session]:
        with migrated_postgres() as db:
            yield db

    monkeypatch.setitem(app.dependency_overrides, get_db, isolated_session)
    return client


@pytest.mark.parametrize("dependency", ["location", "selection"])
@pytest.mark.parametrize("delete_first", [False, True])
def test_delete_and_assignment_lock_orders(
    migrated_postgres: sessionmaker[Session], dependency: str, delete_first: bool
) -> None:
    factory = migrated_postgres
    with factory.begin() as db:
        location, owner = HikingLocation(id=uuid4()), HikingLocation(id=uuid4())
        template = TrackCollection(
            location_id=owner.id, name="Concurrent template", source_id="concurrent"
        )
        hike = Hike()
        db.add_all([location, owner])
        db.flush()
        db.add_all([template, hike])
        db.flush()
        location_id, template_id, hike_id = location.id, template.id, hike.id

    def assign(db: Session) -> int:
        hike = db.get(Hike, hike_id)
        assert hike is not None
        if dependency == "selection":
            hike.track_collection_id = template_id
            hike.route_direction = RouteDirection.FORWARD
        else:
            hike.location_id = location_id
        db.flush()
        return 200

    def remove(db: Session) -> int:
        if dependency == "location":
            return locations.delete_location(location_id, db).status_code
        return tracks.delete_collection(template_id, db).status_code

    def competing(operation: Callable[[Session], int]) -> int:
        with factory() as db:
            try:
                status = operation(db)
                db.commit()
                return status
            except HTTPException as error:
                return error.status_code
            except IntegrityError as error:
                assert getattr(error.orig, "pgcode", None) == "23503"
                return 23503

    with ThreadPoolExecutor(max_workers=1) as pool, factory() as db:
        pid = db.scalar(text("select pg_backend_pid()"))
        if delete_first:
            if dependency == "location":
                db.get(HikingLocation, location_id, with_for_update=True)
            else:
                db.get(TrackCollection, template_id, with_for_update=True)
            pending = pool.submit(competing, assign)
        else:
            assert assign(db) == 200
            pending = pool.submit(competing, remove)
        try:
            deadline = monotonic() + 5
            blocked = text(
                "select exists (select 1 from pg_stat_activity where :pid = any(pg_blocking_pids(pid)))"
            )
            while True:
                db.execute(text("select pg_stat_clear_snapshot()"))
                if db.scalar(blocked, {"pid": pid}):
                    break
                assert monotonic() < deadline and not pending.done(), (
                    "Expected an FK or row lock wait"
                )
                sleep(0.01)
            if delete_first:
                assert remove(db) == 204
            else:
                db.commit()
        finally:
            db.rollback()
        assert pending.result(timeout=5) == (23503 if delete_first else 409)

    with factory() as db:
        assert (db.get(HikingLocation, location_id) is None) == (
            delete_first and dependency == "location"
        )
        assert (db.get(TrackCollection, template_id) is None) == (
            delete_first and dependency != "location"
        )
        saved_hike = db.get(Hike, hike_id)
        assert saved_hike is not None
        assert saved_hike.location_id == (
            location_id if not delete_first and dependency == "location" else None
        )
        assert saved_hike.track_collection_id == (
            template_id if not delete_first and dependency == "selection" else None
        )


@pytest.mark.parametrize("dependency", ["location", "template"])
def test_unpublish_rechecks_a_concurrently_published_hike(
    migrated_postgres: sessionmaker[Session], postgres_editor_client: TestClient, dependency: str
) -> None:
    from knut_vandrar_backend.tracking.discovery import lock_tracking

    with migrated_postgres.begin() as db:
        location = HikingLocation(published=True)
        db.add(location)
        db.flush()
        template = TrackCollection(
            location_id=location.id,
            name="Concurrent publication",
            source_id="concurrent-publication",
            published=True,
        )
        db.add(template)
        db.flush()
        hike = Hike(
            location_id=location.id,
            track_collection_id=template.id,
            route_direction=RouteDirection.FORWARD,
            published=False,
        )
        db.add(hike)
        db.flush()
        location_id, template_id, hike_id = location.id, template.id, hike.id

    def unpublish() -> int:
        client = postgres_editor_client
        if dependency == "location":
            return client.post(
                f"/api/locations/{location_id}/publication", json={"published": False}
            ).status_code
        return client.put(
            f"/api/track-collections/{template_id}/publication", json={"published": False}
        ).status_code

    if dependency == "location":
        result = postgres_editor_client.get(
            "/api/admin-listings/locations/directory", params={"entity_id": str(location_id)}
        ).json()
        assert result["items"][0]["has_published_hikes"] is False
    else:
        assert postgres_editor_client.get(f"/api/track-collections/{template_id}").json()[
            "can_unpublish"
        ]

    with ThreadPoolExecutor(max_workers=1) as pool, migrated_postgres() as db:
        lock_tracking(db)
        db.get_one(Hike, hike_id).published = True
        db.flush()
        pid = db.scalar(text("select pg_backend_pid()"))
        pending = pool.submit(unpublish)
        try:
            deadline = monotonic() + 5
            blocked = text(
                "select exists (select 1 from pg_stat_activity where :pid = any(pg_blocking_pids(pid)))"
            )
            while True:
                db.execute(text("select pg_stat_clear_snapshot()"))
                if db.scalar(blocked, {"pid": pid}):
                    break
                assert monotonic() < deadline and not pending.done()
                sleep(0.01)
            db.commit()
        finally:
            db.rollback()
        assert pending.result(timeout=5) == 409
