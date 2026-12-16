"""Exercise the shared tracking pipeline with a synthetic Garmin recording."""

from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import UTC, datetime, timedelta, tzinfo
from pathlib import Path
from threading import Barrier
from typing import Self
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select, text
from sqlalchemy.orm import sessionmaker

from knut_vandrar_backend.api import (
    field,
    field_overnights,
    hike_imports,
    mapshare,
    tracking,
    tracks,
)
from knut_vandrar_backend.api import replay as replay_api
from knut_vandrar_backend.database.base import Base
from knut_vandrar_backend.main import app
from knut_vandrar_backend.models.enums import AccommodationType, HikeStatus, RouteDirection
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.overnight import OvernightStay
from knut_vandrar_backend.models.stage import StageCompletion
from knut_vandrar_backend.models.track import TrackCollection, TrackRoute
from knut_vandrar_backend.models.tracking import GarminPoint, GarminSettings, HikeReplay
from knut_vandrar_backend.models.translation import TranslationJob
from knut_vandrar_backend.overnights import service
from knut_vandrar_backend.overnights.detect import POLICY, candidates
from knut_vandrar_backend.overnights.poi import DEFAULT, NearbyPoi
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking import connection, replay, routes, worker
from knut_vandrar_backend.tracking.fixtures import load_recording
from knut_vandrar_backend.tracking.garmin import utc
from knut_vandrar_backend.tracks.gpx import store
from tests.helpers import _db_session, _png_image, _select_uploaded_cover
from tests.replay_fixtures import synthetic_kml

SOURCE = UUID("00000000-0000-4000-8000-000000000001")
FIELD = "/api/admin/field"
TOOLS = "/api/admin/replay"


@pytest.fixture()
def replay_root(tmp_path: Path) -> Path:
    start = datetime(2026, 8, 24, 8, tzinfo=ZoneInfo("Europe/Stockholm"))
    points = []
    longitude = 15.0
    for day in range(5):
        morning = start + timedelta(days=day)
        for step in range(11):
            points.append((morning + timedelta(minutes=10 * step), longitude, 59.0))
            longitude += 0.003
        if day < 4:
            points.append((morning + timedelta(hours=10, minutes=30), longitude, 59.0))
            longitude += 0.003
    root = tmp_path / "replay"
    source = root / str(SOURCE)
    source.mkdir(parents=True)
    (source / "fixture.kml").write_bytes(synthetic_kml(points))

    return root


def test_replay_retries_with_copied_stage_boundaries_after_rollback(
    editor_client: TestClient, replay_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    local = replace(settings, deployment_environment="local", replay_root=replay_root)
    monkeypatch.setattr(replay, "settings", local)
    collection_id = uuid4()
    before_start, start, end = uuid4(), uuid4(), uuid4()
    with _db_session(editor_client) as db, db.begin():
        source = Hike(id=SOURCE, status=HikeStatus.COMPLETED)
        db.add(source)
        db.flush()
        db.add(TrackCollection(id=collection_id, hike_id=SOURCE, source_id="owned", name="Trail"))
        db.flush()

        for position, stage_id in enumerate((before_start, start, end)):
            db.add(
                TrackRoute(
                    id=stage_id,
                    collection_id=collection_id,
                    position=position,
                    source_id=str(position),
                    details={},
                    digest=str(position) * 64,
                )
            )
        db.flush()
        source.track_collection_id = collection_id
        source.route_direction = RouteDirection.FORWARD
        source.start_stage, source.end_stage = start, end

    # A missing translation rejects the request after the copied stages have been written.
    path = f"{TOOLS}/sources/{SOURCE}"
    assert editor_client.post(path).status_code == 409
    with _db_session(editor_client) as db, db.begin():
        assert db.scalars(select(Hike.id)).one() == SOURCE
        assert db.scalars(select(TrackCollection.id)).one() == collection_id
        assert set(db.scalars(select(TrackRoute.id))) == {before_start, start, end}
        assert db.scalar(select(HikeReplay.hike_id)) is None
        db.add(
            HikeTranslation(
                hike_id=SOURCE, locale_code="cs", title="Trail", slug="trail", summary_markdown="."
            )
        )

    response = editor_client.post(path)
    assert response.status_code == 201
    clone_id = UUID(response.json()["id"])
    with _db_session(editor_client) as db:
        source = db.get_one(Hike, SOURCE)
        assert (source.start_stage, source.end_stage) == (start, end)

        clone = db.get_one(Hike, clone_id)
        copied = db.scalars(
            select(TrackCollection).where(TrackCollection.hike_id == clone_id)
        ).one()
        assert clone.track_collection_id == copied.id
        stages = select(TrackRoute.id).where(TrackRoute.collection_id == copied.id)
        _, copied_start, copied_end = db.scalars(stages.order_by(TrackRoute.position))
        assert (clone.start_stage, clone.end_stage) == (copied_start, copied_end)
        assert db.get_one(HikeReplay, clone_id).fixture_id == SOURCE


def test_operational_replay_uses_original_fixes_and_keeps_each_run_independent(
    reader_client: TestClient,
    editor_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    replay_root: Path,
) -> None:
    local = replace(
        settings,
        deployment_environment="local",
        replay_root=replay_root,
        media_root=tmp_path,
        garmin_mapshare_username="must-not-be-contacted",
    )
    for module in (replay, routes, tracking, worker, mapshare, connection, hike_imports, tracks):
        monkeypatch.setattr(module, "settings", local)

    def no_garmin(*_: object) -> None:
        pytest.fail("Operational replay must never contact Garmin")

    monkeypatch.setattr(connection, "fetch_fixes", no_garmin)
    monkeypatch.setattr(worker, "fetch_fixes", no_garmin)
    monkeypatch.setattr(service, "resolve_accommodation", lambda *_: DEFAULT)
    monkeypatch.setattr(replay, "SessionLocal", app.state.testing_session_local)
    monkeypatch.setattr(worker, "SessionLocal", app.state.testing_session_local)
    recording = load_recording(replay_root, SOURCE, operational=True)
    fixes = [fix for fix in recording.fixes if fix.data.get("valid")]
    from knut_vandrar_backend.overnights import location

    monkeypatch.setattr(location, "_check", lambda *_: "land")
    from knut_vandrar_backend.models.tag import HikeTag
    from tests.test_kv55_domain import publishable_plan

    fixture_hike_id, _, tag_id = publishable_plan(editor_client)
    with _db_session(editor_client) as db, db.begin():
        fixture_hike = db.get_one(Hike, UUID(fixture_hike_id))
        start_longitude, start_latitude = fixes[0].data["coordinates"]
        end_longitude, end_latitude = fixes[-1].data["coordinates"]
        source = Hike(
            id=SOURCE,
            status=HikeStatus.COMPLETED,
            actual_start_at=recording.start,
            actual_end_at=recording.end,
            time_zone="Europe/Stockholm",
            distance_km=90,
            ascent_m=900,
            location_id=fixture_hike.location_id,
            initial_status=HikeStatus.COMPLETED,
            tracking_end_at=recording.end,
            start_longitude=start_longitude,
            start_latitude=start_latitude,
            end_longitude=end_longitude,
            end_latitude=end_latitude,
        )
        source.translations.append(
            HikeTranslation(
                locale_code="cs",
                title="Fixture hike",
                slug="fixture-hike",
                summary_markdown="Fixture.",
            )
        )
        db.add(source)
        db.flush()
        original = TrackCollection(
            id=uuid4(),
            hike_id=SOURCE,
            source_id="fixture",
            name="Original track",
            published=True,
        )
        db.add(original)
        db.flush()
        source.track_collection_id = original.id
        source.route_direction = RouteDirection.FORWARD
        db.add(HikeTag(hike_id=SOURCE, tag_id=UUID(tag_id)))
        source_id = original.id

        # Adjacent stages share the fix at their common boundary.
        for number, (first_fix, last_fix) in enumerate(((0, 3), (3, 10)), start=1):
            trackpoints = []
            for fix in fixes[first_fix : last_fix + 1]:
                longitude, latitude = fix.data["coordinates"]
                trackpoints.append(f'<trkpt lat="{latitude}" lon="{longitude}" />')

            points = "".join(trackpoints)
            digest = store(
                tmp_path,
                f'<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1"><trk><trkseg>{points}</trkseg></trk></gpx>'.encode(),
            )
            route = TrackRoute(
                id=uuid4(),
                collection_id=original.id,
                source_id=str(number),
                position=number - 1,
                details={
                    "stage": str(number),
                    "name": f"Stage {number}",
                    "start": "Here",
                    "end": "There",
                },
                digest=digest,
            )
            db.add(route)
            db.flush()
            db.add(
                StageCompletion(
                    hike_id=SOURCE, track_id=route.id, automatic_at=fixes[last_fix].recorded_at
                )
            )
        db.add(
            OvernightStay(
                hike_id=SOURCE,
                latitude=59,
                longitude=15,
                name="Original camp",
                accommodation_type="tent",
                overnight_dates=["2026-08-24"],
            )
        )
        db.add(GarminSettings(id=1, password="saved-password"))
        for code in ("en", "sv"):
            db.add(
                HikeTranslation(
                    hike_id=SOURCE,
                    locale_code=code,
                    title="Fixture hike",
                    slug="fixture-hike",
                    summary_markdown="Fixture.",
                )
            )
    assert reader_client.get(TOOLS + "/sources").status_code == 401
    original_cover = _select_uploaded_cover(editor_client, str(SOURCE), _png_image((900, 600)))
    assert editor_client.get(TOOLS + "/sources").json() == [
        {"id": str(SOURCE), "title": "Fixture hike"}
    ]
    historical = editor_client.get(f"/api/hikes/{SOURCE}/tracking-replay").json()
    assert datetime.fromisoformat(historical["start"]) == recording.start
    duplicate = editor_client.post(f"{TOOLS}/sources/{SOURCE}")
    assert duplicate.status_code == 201 and duplicate.json()["title"] == "Replay — Fixture hike"
    hike_id = UUID(duplicate.json()["id"])
    assert (
        next(
            row for row in editor_client.get(FIELD).json()["planned"] if row["id"] == str(hike_id)
        )["replay_test"]["valid_until"]
        is None
    )
    assert editor_client.get(f"/api/hikes/{hike_id}/tracking-replay").status_code == 404
    with _db_session(editor_client) as db:
        row = db.get(Hike, hike_id)
        assert row and row.track_collection_id != source_id and row.published and row.private
        assert row.actual_start_at is None and row.actual_end_at is None
        assert row.distance_km is None and row.ascent_m is None
        assert not row.automation
        assert (
            db.scalar(
                select(func.count())
                .select_from(StageCompletion)
                .where(StageCompletion.hike_id == hike_id)
            )
            == 0
        )
        assert (
            db.scalar(
                select(func.count())
                .select_from(OvernightStay)
                .where(OvernightStay.hike_id == hike_id)
            )
            == 0
        )

    anchor = datetime.now(UTC)
    wall = anchor

    class Clock(datetime):
        @classmethod
        def now(cls, tz: tzinfo | None = None) -> Self:
            return cls.fromtimestamp(wall.timestamp(), tz)

    for module in (field, replay, replay_api):
        monkeypatch.setattr(module, "datetime", Clock)
    start_path = f"{FIELD}/{hike_id}/start"
    assert (
        editor_client.post(start_path, json={"configuration_revision": "fixture"}).status_code
        == 409
    )
    assert editor_client.post(f"{FIELD}/{hike_id}/replay-test").is_success
    assert (
        editor_client.post(start_path, json={"configuration_revision": "fixture"}).status_code
        == 204
    )
    assert reader_client.get("/api/hikes/ongoing").json() is None
    assert editor_client.get("/api/hikes/ongoing").json()["id"] == str(hike_id)
    announcement_path = "/api/hikes/ongoing?include_announcement=true"
    assert reader_client.get(announcement_path).json() is None
    preview = editor_client.get(announcement_path)
    assert preview.json()["id"] == str(hike_id)
    assert preview.json()["announcement"]["private_cover"] is True
    assert preview.headers["Cache-Control"] == "private, no-store"
    cover = preview.json()["announcement"]["cover_sources"]["card"]
    assert f"/{hike_id}/cover-image" in cover
    assert reader_client.get(cover).status_code == 404
    assert (
        editor_client.get(cover).content
        == editor_client.get(original_cover["cover_sources"]["card"]).content
    )
    thumbnail = preview.json()["announcement"]["cover_sources"]["thumbnail"]
    assert f"/{hike_id}/cover-image" in thumbnail
    assert reader_client.get(thumbnail).status_code == 404
    assert (
        editor_client.get(thumbnail).content
        == editor_client.get(original_cover["cover_sources"]["thumbnail"]).content
    )
    private_hike_path = f"/api/hikes/{hike_id}"
    for path in (
        private_hike_path,
        private_hike_path + "/planned-map",
        private_hike_path + "/overnight-stays",
    ):
        assert reader_client.get(path).status_code == 404
    assert not any(
        item["id"] == str(hike_id) for item in reader_client.get("/api/hikes").json()["items"]
    )
    with monkeypatch.context() as outside_local:
        outside_local.setattr(replay, "settings", replace(local, deployment_environment="dev"))
        assert editor_client.get("/api/hikes/ongoing").json() is None
    assert editor_client.post("/api/settings/mapshare/connection-test").status_code == 409
    assert editor_client.put(FIELD + "/discovery", json={"armed": True}).status_code == 409
    assert editor_client.delete(f"/api/hikes/{hike_id}").status_code == 409

    controls = f"{TOOLS}/{hike_id}/control"
    public = f"/api/hikes/{hike_id}/operational-replay"
    with monkeypatch.context() as production:
        production.setattr(replay, "settings", replace(local, deployment_environment="prod"))
        assert editor_client.get(f"{TOOLS}/sources").status_code == 404
        assert editor_client.get(public).status_code == 404
    assert reader_client.post(controls, json={"action": "pause"}).status_code == 401

    def command(action: str) -> replay.ReplayState:
        response = editor_client.post(controls, json={"action": action})
        assert response.is_success, response.text

        return replay.ReplayState.model_validate(response.json())

    # Races use the separate native test. Advance deterministic transactions here.
    def advance_to(at: datetime) -> None:
        with _db_session(editor_client) as db, db.begin():
            current = db.get(Hike, hike_id)
            session = db.get(HikeReplay, hike_id)
            assert current and session and session.position and session.running_since
            elapsed = (at - utc(session.position)) / (session.speed * 60)
            replay.advance_replay(
                db,
                current,
                session,
                utc(session.running_since) + elapsed + timedelta(microseconds=1),
            )

    assert command("pause").status == "paused"
    for speed in (30, 15, 5):
        state = command("slower")
        assert state.speed == speed and state.time == recording.start
    for speed in (15, 30, 60, 120, 360):
        assert command("faster").speed == speed
    assert command("resume").status == "running"
    wall += timedelta(milliseconds=100)
    changed = command("slower")
    assert changed.speed == 120 and changed.time == recording.start + timedelta(minutes=36)
    assert command("faster").time == changed.time
    zone = ZoneInfo("Europe/Stockholm")
    expected_nights = list(
        candidates(recording.fixes, recording.end, zone, live=True, field_boundaries=True)
    )
    first = expected_nights[0]
    provisional_at = first.arrival + POLICY.provisional_delay(first.arrival.astimezone(zone).hour)
    advance_to(provisional_at + timedelta(minutes=5))
    ongoing = editor_client.get(FIELD).json()["ongoing"]
    assert reader_client.get(public).status_code == 401
    assert ongoing["replay"] == editor_client.get(public).json()
    progress_path = f"/api/hikes/{hike_id}/tracking-progress"
    assert reader_client.get(progress_path).status_code == 404
    progress = editor_client.get(progress_path).json()
    assert progress["operational_replay"] == ongoing["replay"]
    assert ongoing["stages"]["completed"] >= 1
    assert editor_client.get(FIELD).json()["polling"] is None
    operations = editor_client.get("/api/settings/mapshare/operations").json()
    assert not operations["polling_expected"]
    assert operations["polling_health"] == "idle"
    assert operations["polling"]["mode"] == "replay"
    assert operations["ongoing_hike"]["id"] == str(hike_id)
    assert operations["last_tracking_point"] is None
    assert operations["polling"]["covered_until"] is None
    assert operations["polling"]["next_attempt_at"] is None
    assert operations["polling"]["outcome"] is None
    assert ongoing["tracking"]["polling_health"] is None
    assert ongoing["tracking"]["last_point"]
    night = ongoing["attention"][0]
    assert not night["confirmed"]
    assert night["arrival_at"]
    advance_to(first.arrival + timedelta(hours=12))
    (confirmed,) = editor_client.get(FIELD).json()["ongoing"]["attention"]
    assert confirmed["id"] == night["id"] and confirmed["confirmed"] and confirmed["ongoing"]

    accumulated = []
    for candidate in expected_nights:
        assert candidate.departure is not None
        advance_to(candidate.departure + timedelta(minutes=1))
        completed = editor_client.get(FIELD).json()["ongoing"]["attention"]
        accumulated.append(candidate.day.isoformat())
        assert [item["date"] for item in completed] == list(reversed(accumulated))
        assert all(
            item["confirmed"] and not item["ongoing"] and item["attention"] for item in completed
        )
    assert len(accumulated) >= 3 and completed[-1]["id"] == night["id"]

    latest = expected_nights[-1]
    longitude, latitude = latest.coordinates
    poi = NearbyPoi(
        latitude + 0.0001,
        longitude,
        "Replay shelter",
        AccommodationType.SHELTER,
        11,
    )
    monkeypatch.setattr(field_overnights, "nearby_pois", lambda *_: [poi])
    path = f"{FIELD}/{hike_id}/nights/{completed[0]['id']}"
    assert (
        editor_client.put(
            path,
            json={
                "revision": completed[0]["revision"],
                "accommodation_type": "shelter",
                "name": "Replay shelter",
                "snap": {"latitude": poi.latitude, "longitude": poi.longitude},
            },
        ).status_code
        == 204
    )

    advance_to(recording.end)
    view = editor_client.get(FIELD).json()["ongoing"]
    assert view["replay"]["status"] == "exhausted" and view["id"] == str(hike_id)
    map_progress = editor_client.get(f"/api/hikes/{hike_id}/tracking-progress").json()
    assert map_progress["operational_replay"]["status"] == "exhausted"
    field_progress = view["hiking_progress"]
    assert field_progress["average_metres_per_day"] is not None
    assert field_progress == {key: map_progress[key] for key in field_progress}
    assert [item["id"] for item in view["attention"]] == [item["id"] for item in completed[1:]]
    for index, outstanding in enumerate(view["attention"]):
        assert editor_client.put(
            f"{FIELD}/{hike_id}/nights/{outstanding['id']}",
            json={
                "revision": outstanding["revision"],
                "accommodation_type": outstanding["accommodation_type"],
                "name": outstanding["name"],
            },
        ).is_success
        assert [item["id"] for item in editor_client.get(FIELD).json()["ongoing"]["attention"]] == [
            item["id"] for item in view["attention"][index + 1 :]
        ]
    assert editor_client.post(f"{FIELD}/{hike_id}/finish", json={"status": "completed"}).json() == {
        "final_mapshare_error": None,
    }
    assert editor_client.get(public).status_code == 404
    for endpoint in ("/planned-map", "/route.gpx", "/overnight-stays"):
        assert reader_client.get(private_hike_path + endpoint).status_code == 404
        assert editor_client.get(private_hike_path + endpoint).is_success
    with _db_session(editor_client) as db:
        saved = db.get(Hike, hike_id)
        assert saved and saved.status == HikeStatus.COMPLETED and saved.actual_end_at
        assert utc(saved.actual_end_at) == recording.end
        observed = list(db.scalars(select(GarminPoint).where(GarminPoint.hike_id == hike_id)))
        assert len(observed) == len(recording.fixes)
        assert {utc(point.recorded_at) for point in observed} == {
            fix.recorded_at for fix in recording.fixes
        }
        stays = service.read_stays(db, hike_id)
        assert any(
            stay.name == "Replay shelter" and stay.latitude == poi.latitude for stay in stays
        )
        original_hike = db.get(Hike, SOURCE)
        assert (
            original_hike
            and original_hike.distance_km == 90
            and original_hike.status == HikeStatus.COMPLETED
        )
        assert service.read_stays(db, SOURCE)[0].name == "Original camp"
        assert db.scalar(select(func.count()).select_from(TranslationJob)) == 0
        config = db.get(GarminSettings, 1)
        assert config and config.password == "saved-password" and config.verification is None

    another = editor_client.post(f"{TOOLS}/sources/{SOURCE}").json()["id"]
    assert another != str(hike_id)
    assert editor_client.post(f"{FIELD}/{another}/replay-test").is_success
    assert editor_client.post(
        f"{FIELD}/{another}/start", json={"configuration_revision": "fixture"}
    ).is_success
    short_finish = editor_client.post(f"{FIELD}/{another}/finish", json={"status": "aborted"})
    assert short_finish.status_code == 422 and "full hike editor" in short_finish.text
    replayed = editor_client.get(f"/api/hikes/{another}").json()
    corrected = editor_client.patch(
        f"/api/hikes/{another}",
        json={
            "context": {"published": True, "status": "ongoing"},
            "changes": [
                {"path": ["status"], "before": "ongoing", "value": "aborted"},
                {
                    "path": ["actual_end_at"],
                    "before": replayed["actual_end_at"],
                    "value": (recording.start + timedelta(minutes=5)).isoformat(),
                },
            ],
        },
    )
    assert corrected.is_success, corrected.text
    for environment in ("dev", "prod"):
        monkeypatch.setattr(replay, "settings", replace(local, deployment_environment=environment))
        assert editor_client.get(TOOLS + "/sources").status_code == 404
        assert editor_client.post(f"{TOOLS}/sources/{SOURCE}").status_code == 404
        assert editor_client.get(public).status_code == 404


def test_operational_replay_native_recovery_and_serialization(
    postgres_url: str, monkeypatch: pytest.MonkeyPatch, replay_root: Path
) -> None:
    isolated = "kv45_replay_" + uuid4().hex
    admin = create_engine(postgres_url)
    with admin.begin() as conn:
        conn.execute(text(f"CREATE SCHEMA {isolated}"))
    engine = create_engine(postgres_url, connect_args={"options": f"-csearch_path={isolated}"})
    factory = sessionmaker(bind=engine, autoflush=False)
    local = replace(
        settings,
        deployment_environment="local",
        replay_root=replay_root,
        garmin_mapshare_username="must-not-be-contacted",
    )
    for module in (worker, replay, connection):
        monkeypatch.setattr(module, "settings", local)
    monkeypatch.setattr(replay, "SessionLocal", factory)
    monkeypatch.setattr(worker, "SessionLocal", factory)

    def unexpected(*_: object) -> None:
        pytest.fail("The real Garmin worker entered its external observation source")

    monkeypatch.setattr(worker, "fetch_fixes", unexpected)
    monkeypatch.setattr(field, "validate_final_publication", lambda *_: None)
    monkeypatch.setattr(service, "resolve_accommodation", lambda *_: DEFAULT)
    monkeypatch.setattr(service, "check_location", lambda *_: "land")
    try:
        Base.metadata.create_all(engine)
        hike_id = uuid4()
        with factory.begin() as db:
            db.add(GarminSettings(id=1, password="fixture"))
            db.add(
                Hike(
                    id=hike_id,
                    status=HikeStatus.PLANNED,
                    published=True,
                    provisional=True,
                    private=True,
                )
            )
            db.flush()
            db.add(HikeReplay(hike_id=hike_id, fixture_id=SOURCE))
        with factory() as db:
            field.test_replay_hike(hike_id, db)
            field.start_field_hike(hike_id, db)
        with factory.begin() as db:
            hike, session = replay.active_replay(db) or pytest.fail("Replay not active")
            assert session.running_since
            replay.advance_replay(db, hike, session, session.running_since + timedelta(seconds=2))
            checkpoint = session.position
            count = db.scalar(select(func.count()).select_from(GarminPoint))
            assert count and checkpoint
        worker.poll()
        replay.recover_replay()
        replay.tick_replay()
        worker.poll()
        with factory() as db:
            row = db.get(HikeReplay, hike_id)
            assert row and row.running_since is None and row.position == checkpoint
            assert db.scalar(select(func.count()).select_from(GarminPoint)) == count
        gate = Barrier(2, timeout=5)

        def finish() -> field.FinishedFieldHike:
            with factory() as db:
                gate.wait()
                return field.finish_field_hike(
                    hike_id, field.FinishFieldHike(status=HikeStatus.ABORTED), db
                )

        def resume() -> int:
            with factory() as db:
                gate.wait()
                try:
                    replay_api.control(hike_id, replay_api.ReplayControl(action="resume"), db)
                except HTTPException as error:
                    return error.status_code

                return 200

        with ThreadPoolExecutor(max_workers=2) as threads:
            finishing, resuming = threads.submit(finish), threads.submit(resume)
            assert finishing.result(timeout=10).final_mapshare_error is None
            assert resuming.result(timeout=10) in (200, 404)
        with factory() as db:
            assert replay.active_replay(db) is None
            state = db.get(HikeReplay, hike_id)
            assert state and state.running_since is None
    finally:
        engine.dispose()
        with admin.begin() as conn:
            conn.execute(text(f"DROP SCHEMA {isolated} CASCADE"))
        admin.dispose()
