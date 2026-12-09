"""Transactional KV-55 invariants on a disposable PostgreSQL cluster."""

import os
import subprocess
import sys
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from io import BytesIO
from pathlib import Path
from threading import Barrier, Event
from uuid import UUID, uuid4
from zipfile import ZIP_DEFLATED, ZipFile

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, func, make_url, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.tracks import delete_collection
from knut_vandrar_backend.models.enums import HikeStatus, RouteDirection
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import HikingLocation
from knut_vandrar_backend.models.track import TrackCollection
from knut_vandrar_backend.models.tracking import GarminPoint
from knut_vandrar_backend.tracking.discovery import lock_tracking
from knut_vandrar_backend.tracking.garmin import Fix
from knut_vandrar_backend.tracking.ingest import ingest_fixes
from knut_vandrar_backend.tracks.selection import change_template, validate_selection


def upgrade_native(engine: Engine, revision: str) -> None:
    subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", revision],
        cwd=Path(__file__).resolve().parents[1],
        env={
            **os.environ,
            "DATABASE_URL": engine.url.render_as_string(hide_password=False),
            "POSTGRES_PORT": str(engine.url.port or 5432),
            "PYTHONPATH": str(Path(__file__).resolve().parents[1] / "src"),
        },
        check=True,
        timeout=60,
    )


@pytest.fixture
def postgres(request: pytest.FixtureRequest) -> Iterator[Engine]:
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
            upgrade_native(engine, getattr(request, "param", "head"))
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


def test_background_overnight_enrichment_keeps_protected_values(
    postgres: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    from sqlalchemy.orm import sessionmaker

    from knut_vandrar_backend.hikes.automation import protect
    from knut_vandrar_backend.models.overnight import OvernightStay
    from knut_vandrar_backend.overnights import osm

    monkeypatch.setattr(osm, "SessionLocal", sessionmaker(bind=postgres))
    monkeypatch.setattr(osm, "check_location", lambda *_: "water")
    monkeypatch.setattr(osm, "project_stay_to_land", lambda *_: [15.01, 59.01])
    key = uuid4()
    hike_id = uuid4()
    with Session(postgres) as db, db.begin():
        db.add(Hike(id=hike_id, status=HikeStatus.COMPLETED, initial_status=HikeStatus.COMPLETED))
        db.flush()
        stay = OvernightStay(
            id=key,
            hike_id=hike_id,
            latitude=59,
            longitude=15,
            accommodation_type="shelter",
            name="Manual shelter name",
            overnight_dates=["2026-06-01"],
        )
        protect(stay, "overnight_coordinates")
        protect(stay, "accommodation")
        db.add(stay)

    osm.enrich_next()

    with Session(postgres) as db:
        stay = db.get_one(OvernightStay, key)
        assert stay.location_status == "water"
        assert (stay.latitude, stay.longitude) == (59, 15)
        assert (stay.accommodation_type, stay.name) == ("shelter", "Manual shelter name")


@pytest.fixture
def native_client(
    client: TestClient, postgres: Engine, monkeypatch: pytest.MonkeyPatch
) -> TestClient:
    from dataclasses import replace

    from sqlalchemy.orm import sessionmaker

    from knut_vandrar_backend.api import field
    from knut_vandrar_backend.database.dependencies import get_db
    from knut_vandrar_backend.main import app
    from knut_vandrar_backend.models.tracking import GarminSettings
    from knut_vandrar_backend.tracking import discovery, worker

    local = sessionmaker(bind=postgres, autoflush=False)

    def isolated_db() -> Iterator[Session]:
        with local() as db:
            yield db

    monkeypatch.setitem(app.dependency_overrides, get_db, isolated_db)
    monkeypatch.setattr(worker, "SessionLocal", local)
    for module in (field, discovery, worker):
        monkeypatch.setattr(
            module, "settings", replace(module.settings, garmin_mapshare_username="audit-fixture")
        )
    with local.begin() as db:
        config = db.get(GarminSettings, 1)
        if config is None:
            db.add(GarminSettings(id=1, password="audit-fixture"))
        else:
            config.password = "audit-fixture"
    return client


def test_field_and_full_editor_cannot_start_the_same_hike_twice(native_client: TestClient) -> None:
    from tests.test_kv55_domain import publishable_plan

    hike_id, _, _ = publishable_plan(native_client)
    barrier = Barrier(2, timeout=5)

    def field() -> int:
        barrier.wait()
        return native_client.post(f"/api/admin/field/{hike_id}/start").status_code

    def editor() -> int:
        barrier.wait()
        return native_client.patch(
            f"/api/hikes/{hike_id}",
            json={
                "context": {"published": True, "status": "planned"},
                "changes": [{"path": ["status"], "before": "planned", "value": "ongoing"}],
            },
        ).status_code

    with ThreadPoolExecutor(max_workers=2) as threads:
        a = threads.submit(field)
        b = threads.submit(editor)
        results = a.result(timeout=12), b.result(timeout=12)
    assert results in {(204, 412), (409, 200)}, results
    result = native_client.get(f"/api/hikes/{hike_id}").json()
    assert result["status"] == "ongoing" and result["tracking_start_at"] is not None
    assert result["actual_start_at"] is None


def test_poll_boundary_finish_and_retry_are_serialized(
    native_client: TestClient, postgres: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    from knut_vandrar_backend.api import hikes
    from knut_vandrar_backend.models.tracking import GarminSync
    from knut_vandrar_backend.tracking import worker
    from tests.test_kv55_domain import GPX, file, publishable_plan

    hike_id, _, _ = publishable_plan(native_client)
    key = UUID(hike_id)
    path = f"/api/hikes/{hike_id}"
    imports = f"/api/hike-imports/{hike_id}/datasets/recorded"
    field_path = f"/api/admin/field/{hike_id}"
    now = datetime.now(UTC)
    start = now - timedelta(hours=2)
    boundary = now - timedelta(minutes=5)
    configured = native_client.patch(
        path,
        json={
            "context": {"published": True, "status": "planned"},
            "confirm_calendar_reset": True,
            "changes": [
                {"path": ["tracking_start_at"], "before": None, "value": start.isoformat()}
            ],
        },
    )
    assert configured.is_success, configured.text
    assert native_client.post(field_path + "/start").status_code == 204
    fixes = [
        Fix(identity, at, now, {"valid": True, "event": "", "coordinates": [15, lat]})
        for identity, at, lat in (
            ("first", start + timedelta(minutes=10), 59),
            ("eligible-end", start + timedelta(minutes=30), 59.005),
            ("after-cutoff", now - timedelta(minutes=1), 59.01),
        )
    ]
    feed_entered, release_feed, edit_entered = Event(), Event(), Event()

    def edit_lock(db: Session) -> None:
        edit_entered.set()
        lock_tracking(db)

    def feed(*_args: object) -> list[Fix]:
        feed_entered.set()
        assert release_feed.wait(8)
        return fixes

    monkeypatch.setattr(hikes, "lock_tracking", edit_lock)
    monkeypatch.setattr(worker, "fetch_fixes", feed)
    with ThreadPoolExecutor(max_workers=2) as threads:
        poll = threads.submit(worker.poll)
        assert feed_entered.wait(8)
        edit = threads.submit(
            native_client.patch,
            path,
            json={
                "context": {"published": True, "status": "ongoing"},
                "confirm_calendar_reset": True,
                "changes": [
                    {"path": ["tracking_end_at"], "before": None, "value": boundary.isoformat()}
                ],
            },
        )
        try:
            assert edit_entered.wait(8)
            assert not edit.done()
        finally:
            release_feed.set()
        poll.result(timeout=12)
        response = edit.result(timeout=12)
    assert response.is_success, response.text
    assert datetime.fromisoformat(response.json()["actual_end_at"]) == fixes[1].recorded_at
    assert native_client.get(path).json()["status"] == "ongoing"
    with Session(postgres) as db:
        assert db.scalar(select(func.count()).select_from(GarminPoint)) == 3
        assert db.get_one(GarminSync, key).covered_until is not None

    finish_entered, release_finish, import_entered = Event(), Event(), Event()
    from knut_vandrar_backend.api import hike_imports

    def final_feed(*_args: object) -> list[Fix]:
        finish_entered.set()
        assert release_finish.wait(8)
        return fixes

    def import_lock(db: Session) -> None:
        import_entered.set()
        lock_tracking(db)

    monkeypatch.setattr(worker, "fetch_fixes", final_feed)
    monkeypatch.setattr(hike_imports, "lock_tracking", import_lock)
    receipt = str(uuid4())
    attempt = {
        "request_id": receipt,
        "expected": response.json()["publication_revision"],
        "file": file(GPX),
    }
    with ThreadPoolExecutor(max_workers=2) as threads:
        finish = threads.submit(
            native_client.post, field_path + "/finish", json={"status": "completed"}
        )
        assert finish_entered.wait(8)
        stale = threads.submit(native_client.put, imports, json=attempt)
        try:
            assert import_entered.wait(8)
            assert not stale.done()
        finally:
            release_finish.set()
        ended = finish.result(timeout=12)
        assert stale.result(timeout=12).status_code == 412
    assert ended.is_success, ended.text
    assert ended.json()["final_mapshare_error"] is None
    saved = native_client.get(path).json()
    assert saved["status"] == "completed"
    assert datetime.fromisoformat(saved["tracking_end_at"]) == boundary
    retry = {**attempt, "expected": saved["publication_revision"]}
    applied = native_client.put(imports, json=retry)
    assert applied.is_success, applied.text
    assert native_client.put(imports, json=retry).json() == applied.json()
    with Session(postgres) as db:
        assert db.scalar(select(func.count()).select_from(GarminPoint)) == 3
        assert set(db.scalars(select(GarminPoint.source))) == {"live"}


def test_stage_lifecycle_rolls_back_both_stage_groups_on_postgres(
    native_client: TestClient, postgres: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    from knut_vandrar_backend.api import hikes
    from knut_vandrar_backend.hikes.publication import PublicationError
    from knut_vandrar_backend.models.stage import StageCompletion
    from tests.test_kv55_domain import publishable_plan

    hike_id, _, _ = publishable_plan(native_client, publish=False)
    editor = f"/api/hikes/{hike_id}"
    stages = editor + "/stages"
    (stage,) = native_client.get(stages).json()
    stage_id = stage["track_id"]
    row_path = f"{stages}/{stage_id}"
    date = "2026-06-01T10:43:17Z"
    status = native_client.put(row_path, json={"status": "pending"})
    assert status.is_success and status.json()["automation"]["stage_completion"]["enabled"]
    documentation = native_client.put(row_path, json={"completion_at": date})
    assert documentation.is_success and documentation.json()["status"] == "pending"
    completion = {
        "context": {"published": False, "status": "planned"},
        "changes": [{"path": ["status"], "before": "planned", "value": "completed"}],
    }

    def reject(*_: object) -> None:
        raise PublicationError([{"loc": ["status"], "msg": "Fixture validation failed"}])

    with monkeypatch.context() as failure:
        failure.setattr(hikes, "validate_final_publication", reject)
        assert native_client.patch(editor, json=completion).status_code == 422
    with Session(postgres) as db:
        assert db.get_one(Hike, UUID(hike_id)).status == HikeStatus.PLANNED
        assert (
            db.get_one(StageCompletion, (UUID(hike_id), UUID(stage_id))).override_status
            == "pending"
        )
    advanced = native_client.patch(editor, json=completion)
    assert advanced.is_success, advanced.text
    (stage,) = native_client.get(stages).json()
    assert stage["status"] == "completed" and stage["completion_at"] == date
    assert set(stage["automation"]) == {"stage_completion"}
    assert native_client.put(row_path, json={"status": "pending"}).status_code == 422
    with Session(postgres) as db:
        row = db.get_one(StageCompletion, (UUID(hike_id), UUID(stage_id)))
        assert row.override_status == "completed" and row.completion_documented
        assert row.override_at == datetime.fromisoformat(date)


def test_scoped_actual_route_save_is_atomic_and_retryable_on_postgres(
    native_client: TestClient, postgres: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    from knut_vandrar_backend.api import hikes
    from knut_vandrar_backend.hikes.publication import PublicationError
    from knut_vandrar_backend.models.tracking import HikeImportOperation, HikeRecordedFile
    from tests.test_garmin_tracking import _fix, _kml
    from tests.test_hike_imports import draft
    from tests.test_kv55_domain import GPX, file, location

    kml = file(_kml(_fix(0, 15), _fix(30, 15.01)), "first.kml")
    created = draft(native_client, location(native_client), status="completed", mapshare=kml)
    key = UUID(created["id"])
    editor = f"/api/hikes/{key}"
    imports = f"/api/hike-imports/{key}/datasets"
    before = native_client.get(editor).json()
    receipt_id = uuid4()
    payload = {
        "context": {"published": False, "status": "completed"},
        "changes": [],
        "datasets": {
            "request_id": str(receipt_id),
            "expected": before["publication_revision"],
            "recorded": file(GPX, "new.gpx"),
            "mapshare": None,
        },
    }
    assert native_client.post("/api/hike-imports/preview/recorded", json=file()).is_success
    assert native_client.post("/api/hike-imports/preview/mapshare", json=kml).is_success
    assert native_client.get(imports).json() == {
        "recorded": False,
        "mapshare": True,
        "recorded_original": False,
        "mapshare_original": True,
        "mapshare_locked": False,
    }

    def reject(*_: object) -> None:
        raise PublicationError([{"loc": ["recorded"], "msg": "Fixture rejects the final state"}])

    with monkeypatch.context() as failure:
        failure.setattr(hikes, "validate_final_publication", reject)
        refused = native_client.patch(editor, json=payload)
    assert refused.status_code == 422
    assert native_client.get(editor).json() == before
    with Session(postgres) as db:
        assert db.get(HikeImportOperation, receipt_id) is None
        assert db.scalar(select(HikeRecordedFile).where(HikeRecordedFile.hike_id == key)) is None
        assert not list(db.scalars(select(GarminPoint).where(GarminPoint.hike_id == key)))

    approved = native_client.patch(editor, json=payload)
    assert approved.is_success, approved.text
    assert native_client.get(imports).json() == {
        "recorded": True,
        "mapshare": False,
        "recorded_original": True,
        "mapshare_original": False,
        "mapshare_locked": False,
    }
    assert approved.json()["automation"]["actual_end"]["source"] == "recorded"
    replay = native_client.patch(editor, json=payload)
    assert (
        replay.is_success
        and replay.json()["publication_revision"] == approved.json()["publication_revision"]
    )
    invalid = native_client.patch(
        editor,
        json={
            **payload,
            "datasets": {
                "request_id": str(uuid4()),
                "expected": approved.json()["publication_revision"],
                "recorded": None,
                "mapshare": file(b"not kml", "invalid.kml"),
            },
        },
    )
    assert invalid.status_code == 422
    assert native_client.get(imports).json()["recorded"] is True
    with Session(postgres) as db:
        assert db.get_one(HikeImportOperation, receipt_id).hike_id == key
        assert db.get_one(HikeRecordedFile, (key, 0)).filename == "new.gpx"
        assert not list(db.scalars(select(GarminPoint).where(GarminPoint.hike_id == key)))


def test_imported_evidence_identity_and_independent_source_candidates(
    native_client: TestClient, postgres: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    from knut_vandrar_backend.api import hike_datasets
    from knut_vandrar_backend.models.tracking import HikeMapShareFile
    from knut_vandrar_backend.tracking import garmin, imported_evidence, recordings
    from tests.test_garmin_tracking import _fix, _kml
    from tests.test_hike_imports import draft
    from tests.test_kv55_domain import GPX, file, location

    hike_id = UUID(draft(native_client, location(native_client), status="completed")["id"])
    path = f"/api/hikes/{hike_id}"
    kml = _kml(_fix(0, 15), _fix(30, 15.01))
    second = GPX.replace(b"2026-06-01", b"2026-06-08")
    assert second != GPX

    def packed(members: list[tuple[str, bytes]], compression: int) -> dict[str, str]:
        buffer = BytesIO()
        with ZipFile(buffer, "w", compression=compression) as archive:
            for name, content in members:
                archive.writestr(name, content)
        return file(buffer.getvalue(), "recording.zip")

    def save(**edits: dict[str, str] | None) -> str:
        revision = native_client.get(path).json()["publication_revision"]
        response = native_client.patch(
            path,
            json={
                "context": {"published": False, "status": "completed"},
                "changes": [],
                "datasets": {"request_id": str(uuid4()), "expected": revision, **edits},
            },
        )
        assert response.is_success, response.text
        return str(response.json()["publication_revision"])

    parses = {"recorded": 0, "mapshare": 0}
    original_gpx, original_kml = recordings.read_part, garmin.parse_kml_import

    def read_gpx(filename: str, data: bytes) -> recordings.RecordingPart:
        parses["recorded"] += 1
        return original_gpx(filename, data)

    def read_kml(raw: bytes, retrieved_at: datetime | None) -> tuple[list[Fix], int]:
        parses["mapshare"] += 1
        return original_kml(raw, retrieved_at)

    monkeypatch.setattr(recordings, "read_part", read_gpx)
    monkeypatch.setattr(hike_datasets, "parse_kml_import", read_kml)
    monkeypatch.setattr(imported_evidence, "parse_kml_import", read_kml)
    archive = packed([("001_first.gpx", GPX), ("002_second.gpx", second)], 0)
    same = packed([("inner/new-second.gpx", second), ("new-first.gpx", GPX)], ZIP_DEFLATED)
    version = save(recorded=archive, mapshare=file(kml, "first.kml"))
    with Session(postgres) as db:
        prior = db.get_one(Hike, hike_id).imported_candidates
        retrieval = db.get_one(HikeMapShareFile, hike_id).retrieved_at
    assert parses == {"recorded": 2, "mapshare": 1}
    assert save(recorded=same, mapshare=file(kml, "renamed.kml")) == version
    assert parses == {"recorded": 2, "mapshare": 1}
    with Session(postgres) as db:
        assert db.get_one(HikeMapShareFile, hike_id).retrieved_at == retrieval
        assert db.get_one(Hike, hike_id).imported_candidates == prior

    changed_kml = file(kml + b"\n<!-- changed -->", "replacement.kml")
    save(recorded=same, mapshare=changed_kml)
    assert parses == {"recorded": 2, "mapshare": 2}
    with Session(postgres) as db:
        updated = db.get_one(Hike, hike_id).imported_candidates
        assert updated["recorded"] == prior["recorded"]
        assert updated["mapshare"] != prior["mapshare"]
    save(recorded=file(GPX, "new.gpx"), mapshare=changed_kml)
    assert parses == {"recorded": 3, "mapshare": 2}
    with Session(postgres) as db:
        assert db.get_one(Hike, hike_id).imported_candidates["mapshare"] == updated["mapshare"]
        assert db.scalar(select(func.count()).select_from(GarminPoint)) == 0
        with pytest.raises(IntegrityError, match="ck_garmin_points_live_only"), db.begin_nested():
            now = datetime.now(UTC)
            db.add(
                GarminPoint(
                    hike_id=hike_id,
                    source="recorded",
                    source_id="invalid",
                    recorded_at=now,
                    retrieved_at=now,
                    data={"coordinates": [15, 60], "valid": True},
                )
            )
            db.flush()


@pytest.mark.parametrize("postgres", ["059_v39_stage_metadata"], indirect=True)
def test_v50_migrates_only_selected_pending_and_preserves_crossing_evidence(
    postgres: Engine,
) -> None:
    from sqlalchemy import text

    from knut_vandrar_backend.models.stage import StageCompletion
    from knut_vandrar_backend.models.track import TrackRoute

    hike_id, location, collection, outside, pending, documented = (uuid4() for _ in range(6))
    stamp = datetime(2026, 6, 2, 9, 43, 17, tzinfo=UTC)
    crossing = stamp + timedelta(minutes=6)
    with Session(postgres) as db, db.begin():
        db.add(HikingLocation(id=location))
        db.add(TrackCollection(id=collection, location_id=location, source_id="v50", name="Scope"))
        db.flush()
        for position, ident in enumerate((outside, pending, documented)):
            db.add(
                TrackRoute(
                    id=ident,
                    details={},
                    collection_id=collection,
                    position=position,
                    source_id=str(position),
                    digest="b" * 64,
                )
            )
        db.flush()
        db.execute(
            text("""
                INSERT INTO hikes (id, location_id, status, initial_status, track_collection_id,
                    start_stage, end_stage, route_direction)
                VALUES (:hike, :location, 'completed', 'planned', :collection,
                    :first, :last, 'backward')
            """),
            {
                "hike": hike_id,
                "location": location,
                "collection": collection,
                "first": documented,
                "last": pending,
            },
        )
        db.execute(
            text("""
            INSERT INTO stage_completions (hike_id, track_id, override_status, override_at,
                automatic_at, recorded_crossing_at)
            VALUES (:hike, :track, :status, :stamp, :crossing, :crossing)
        """),
            [
                {
                    "hike": hike_id,
                    "track": outside,
                    "status": "pending",
                    "stamp": None,
                    "crossing": None,
                },
                {
                    "hike": hike_id,
                    "track": pending,
                    "status": "pending",
                    "stamp": None,
                    "crossing": None,
                },
                {
                    "hike": hike_id,
                    "track": documented,
                    "status": "completed",
                    "stamp": stamp,
                    "crossing": crossing,
                },
            ],
        )
    upgrade_native(postgres, "head")
    with Session(postgres) as db:
        saved = {row.track_id: row for row in db.scalars(select(StageCompletion))}
        assert set(saved) == {outside, pending, documented}
        assert saved[outside].override_status == "pending"
        assert saved[pending].override_status == "completed" and saved[pending].override_at is None
        assert all(row.completion_documented for row in saved.values())
        assert saved[documented].override_at == stamp
        assert saved[documented].automatic_at == saved[documented].recorded_crossing_at == crossing


@pytest.mark.parametrize("postgres", ["063_live_tracking_only"], indirect=True)
def test_mapshare_privacy_migration_is_atomic_and_preserves_settings(
    postgres: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    from cryptography.fernet import Fernet
    from pydantic import SecretStr
    from sqlalchemy import inspect

    from knut_vandrar_backend.models.tracking import GarminSettings
    from knut_vandrar_backend.settings import settings
    from knut_vandrar_backend.tracking import credentials

    key_name = "GARMIN_MAPSHARE_ENCRYPTION_KEY"
    fake_password = "synthetic-migration-fixture"
    old_digest = "ab" * 32
    with postgres.begin() as db:
        db.exec_driver_sql(
            "INSERT INTO garmin_settings (id, password, active, tracking_interval_minutes, "
            "poll_target, verification) VALUES (1, %s, TRUE, 15, %s, "
            "json_build_object('revision', %s, 'field_test', json_build_object('revision', %s)))",
            (fake_password, old_digest, old_digest, old_digest),
        )

    for invalid in ("", "invalid-format"):
        monkeypatch.setenv(key_name, invalid)
        with pytest.raises(subprocess.CalledProcessError):
            upgrade_native(postgres, "head")
        with postgres.connect() as db:
            columns = {column["name"] for column in inspect(db).get_columns("garmin_settings")}
            assert "password_ciphertext" not in columns and {"password", "active"} <= columns
            assert db.exec_driver_sql("SELECT version_num FROM alembic_version").scalar_one() == (
                "063_live_tracking_only"
            )
            assert db.exec_driver_sql("SELECT password FROM garmin_settings").scalar_one() == (
                fake_password
            )

    key = Fernet.generate_key()
    monkeypatch.setenv(key_name, key.decode("ascii"))
    monkeypatch.setattr(
        credentials,
        "settings",
        replace(settings, garmin_encryption_key=SecretStr(key.decode("ascii"))),
    )
    upgrade_native(postgres, "head")
    upgrade_native(postgres, "head")
    with Session(postgres) as db:
        config = db.get_one(GarminSettings, 1)
        assert config.password == fake_password
        assert config.password_ciphertext and fake_password not in config.password_ciphertext
        assert config.tracking_interval_minutes == 15
        marker = credentials.protect_revision(old_digest)
        assert config.poll_target == marker
        assert config.verification == {"revision": marker, "field_test": {"revision": marker}}
        assert not {"password", "active"} & {
            column["name"] for column in inspect(db.connection()).get_columns("garmin_settings")
        }
        assert (
            db.connection()
            .exec_driver_sql("SELECT count(*) FROM info_card_types WHERE type = 'live_position'")
            .scalar_one()
            == 0
        )
