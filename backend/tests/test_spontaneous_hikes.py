from dataclasses import replace
from datetime import UTC, datetime, timedelta
from sqlite3 import Connection
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.api import tracking
from knut_vandrar_backend.main import app
from knut_vandrar_backend.models.enums import HikeStatus, LocationKind
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import HikingLocation, LocationTranslation
from knut_vandrar_backend.models.track import TrackRoute
from knut_vandrar_backend.models.tracking import GarminPoint, GarminSettings
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking import worker
from knut_vandrar_backend.tracking.garmin import Fix, utc


@pytest.mark.usefixtures("mapshare_ready")
def test_first_fix_publishes_once_and_completion_clips_tracking(
    reader_client: TestClient, editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    factory = app.state.testing_session_local
    config = replace(settings, garmin_mapshare_username="fixture")
    monkeypatch.setattr(tracking, "settings", config)
    monkeypatch.setattr(worker, "settings", config)
    monkeypatch.setattr(worker, "SessionLocal", factory)
    with factory.begin() as db:
        engine = db.get_bind()

    @event.listens_for(engine, "checkout")
    def register_lock(connection: Connection, *_: object) -> None:
        connection.create_function("pg_try_advisory_xact_lock", 1, lambda _: 1)

    path = "/api/settings/mapshare/discovery"
    assert reader_client.get(path).status_code == 401
    assert editor_client.put("/api/settings/mapshare", json={"password": "fixture"}).is_success
    arming = editor_client.put(path, json={"armed": True})
    assert arming.is_success, arming.text
    armed = arming.json()
    assert armed["armed_at"]
    assert editor_client.put(path, json={"armed": True}).json() == armed
    activation = datetime.now(UTC) - timedelta(hours=1)
    with factory.begin() as db:
        db.get(GarminSettings, 1).armed_at = activation
        area = HikingLocation(
            published=True,
            kind=LocationKind.AREA,
            polygon={
                "type": "Polygon",
                "coordinates": [[[14, 58], [16, 58], [16, 60], [14, 60], [14, 58]]],
            },
        )
        db.add(area)
        db.flush()
        area_id = area.id
        db.add(HikingLocation(kind=LocationKind.AREA, polygon=area.polygon))
        for locale in ("cs", "en", "sv"):
            db.add(
                LocationTranslation(
                    location_id=area_id, locale_code=locale, name="Forest " + locale
                )
            )

    def fix(minutes: int) -> Fix:
        stamp = activation + timedelta(minutes=minutes)

        return Fix(
            str(minutes), stamp, stamp, {"valid": True, "coordinates": [15 + minutes / 1000, 59]}
        )

    monkeypatch.setattr(worker, "fetch_fixes", lambda *_: [fix(20), fix(0), fix(10), fix(10)])
    worker.poll()
    worker.poll()
    with factory.begin() as db:
        hike = db.query(Hike).one()
        assert hike.published and hike.status == HikeStatus.ONGOING
        assert hike.location_id == area_id
        assert {row.locale_code for row in hike.translations} == {"cs", "en", "sv"}
        assert db.query(GarminPoint).count() == 3
        assert utc(hike.actual_start_at) == fix(0).recorded_at
        hike_id = hike.id

    assert editor_client.put(path, json={"armed": True}).status_code == 409
    prefix = f"/api/hikes/{hike_id}"
    for locale in ("cs", "en", "sv"):
        detail = reader_client.get(prefix, params={"locale": locale}).json()
        assert detail["translation"]["title"].startswith("Forest " + locale)
    assert editor_client.get(prefix + "/planned-map").json()["tracking_only"]
    assert (
        editor_client.get(prefix + "/tracking-progress").json()["position"]["coordinates"]
        == fix(20).data["coordinates"]
    )
    field_view = editor_client.get("/api/admin/field").json()["ongoing"]
    assert field_view["stages"] is None
    assert (
        utc(datetime.fromisoformat(field_view["hiking_progress"]["first_recorded_at"]))
        == fix(0).recorded_at
    )
    assert field_view["hiking_progress"]["average_metres_per_day"] is None
    cutoff = fix(15).recorded_at.isoformat()
    preview = editor_client.post(prefix + "/completion-preview", params={"cutoff": cutoff})
    assert preview.is_success, preview.text
    assert preview.json()["retained_points"] == 2
    result = editor_client.patch(
        prefix,
        json={
            "context": {"published": True, "status": "ongoing"},
            "confirm_calendar_reset": True,
            "changes": [
                {"path": ["status"], "before": "ongoing", "value": "completed"},
                {"path": ["tracking_end_at"], "before": None, "value": cutoff},
            ],
        },
    )
    assert result.is_success, result.text
    assert datetime.fromisoformat(result.json()["actual_end_at"]) == fix(10).recorded_at
    assert (
        editor_client.get(prefix + "/planned-map").json()["finish"] == fix(10).data["coordinates"]
    )
    assert editor_client.get(prefix + "/tracking-progress").status_code == 404
    with factory() as db:
        assert db.query(GarminPoint).count() == 3

    assert editor_client.get(path).json()["armed_at"] is None


@pytest.mark.usefixtures("mapshare_ready")
def test_manually_started_hike_without_fixes_keeps_entered_end(editor_client: TestClient) -> None:
    start = "2026-09-17T08:00:00Z"
    end = "2026-09-17T10:30:00Z"
    from tests.test_kv55_domain import publishable_plan

    hike_id, _, _ = publishable_plan(editor_client)
    field = f"/api/admin/field/{hike_id}"
    assert editor_client.post(field + "/start").is_success
    result = editor_client.patch(
        f"/api/hikes/{hike_id}",
        json={
            "context": {"published": True, "status": "ongoing"},
            "changes": [
                {"path": ["status"], "before": "ongoing", "value": "completed"},
                {"path": ["actual_start_at"], "before": None, "value": start},
                {"path": ["actual_end_at"], "before": None, "value": end},
            ],
        },
    )
    assert result.is_success, result.text
    assert datetime.fromisoformat(result.json()["actual_end_at"]) == datetime.fromisoformat(end)


@pytest.mark.parametrize("initial_role", ["planning", "recorded"])
def test_optimised_actual_route_replaces_the_existing_template(
    editor_client: TestClient, initial_role: str
) -> None:
    from tests.test_garmin_tracking import GPX
    from tests.test_kv55_domain import file, location

    if initial_role == "planning":
        planning = {"mode": "custom", "planning": file(GPX), "direction": "forward"}
    else:
        planning = {"mode": "recorded"}

    created = editor_client.post(
        "/api/hike-imports",
        json={
            "request_id": str(uuid4()),
            "location_id": location(editor_client),
            "status": "completed",
            "recorded": file(GPX),
            "template": {
                "orientation": "preserve",
                "template_name": "Actual route fixture",
                **planning,
            },
        },
    )
    assert created.is_success, created.text
    hike_id = UUID(created.json()["id"])
    path = f"/api/hikes/{hike_id}"
    old = editor_client.get(path).json()
    with app.state.testing_session_local.begin() as db:
        original = db.scalar(
            select(TrackRoute).where(TrackRoute.collection_id == UUID(old["track_collection_id"]))
        )
        assert original is not None
        old_digest = original.digest

    updated = GPX.replace(b'lon="15.04"', b'lon="15.011"')
    changed = editor_client.put(
        f"/api/hike-imports/{hike_id}/datasets/recorded",
        json={
            "request_id": str(uuid4()),
            "expected": old["publication_revision"],
            "file": file(updated),
        },
    )
    assert changed.is_success, changed.text
    loaded = editor_client.get(path).json()
    assert loaded["track_collection_id"] == old["track_collection_id"]
    replacement = editor_client.put(
        f"/api/hike-imports/{hike_id}/template",
        json={
            "request_id": str(uuid4()),
            "expected": loaded["publication_revision"],
            "selection": {
                "mode": "recorded",
                "orientation": "reverse",
                "template_name": "Derived fixture",
            },
            "confirmed": True,
        },
    )
    assert replacement.is_success, replacement.text
    with app.state.testing_session_local() as db:
        hike = db.get(Hike, hike_id)
        assert hike and hike.track_collection_id != UUID(old["track_collection_id"])
        route = db.scalar(
            select(TrackRoute).where(TrackRoute.collection_id == hike.track_collection_id)
        )
        assert route and route.digest != old_digest
        assert hike.start_stage is None and hike.end_stage is None
        assert hike.route_direction is not None and hike.route_direction.value == "backward"
        assert route.reverse_geometry


def test_stationary_segment_keeps_its_end_and_respects_the_cutoff() -> None:
    from knut_vandrar_backend.tracks.recorded_route import optimise_recording

    # Both later samples lie within 20 m of the first but over 5 m apart.
    track = b"""<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>
        <trkpt lat="0" lon="10"><time>2026-06-01T12:00:00Z</time></trkpt>
        <trkpt lat="0" lon="10.0001"><time>2026-06-01T12:05:00Z</time></trkpt>
        <trkpt lat="0" lon="10.00016"><ele>3</ele><time>2026-06-01T12:10:00Z</time></trkpt>
    </trkseg></trk></gpx>"""
    cutoff = datetime(2026, 6, 1, 12, 10, tzinfo=UTC)
    before = cutoff - timedelta(seconds=1)

    assert optimise_recording(track, before) == [[[10, 0], [10.0001, 0]]]
    assert optimise_recording(track, cutoff) == [[[10, 0], [10.00016, 0, 3]]]


def test_spike_requires_a_fast_return_to_the_previous_position() -> None:
    from knut_vandrar_backend.tracks.recorded_route import optimise_recording

    track = """<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>
        <trkpt lat="0" lon="10"><time>2026-06-01T12:00:00Z</time></trkpt>
        <trkpt lat="0" lon="10.001"><time>2026-06-01T12:00:01Z</time></trkpt>
        <trkpt lat="0" lon="10.0001"><time>2026-06-01T12:00:{second}Z</time></trkpt>
    </trkseg></trk></gpx>"""
    immediate = track.format(second="02").encode()
    gradual = track.format(second="40").encode()

    assert optimise_recording(immediate, None) == [[[10, 0], [10.0001, 0]]]
    assert optimise_recording(gradual, None) == [[[10, 0], [10.001, 0], [10.0001, 0]]]


def test_visual_gap_boundary(monkeypatch: pytest.MonkeyPatch) -> None:
    from knut_vandrar_backend.tracks import recorded_route

    left, right = [[0.0, 0.0], [1.0, 0.0]], [[2.0, 0.0], [3.0, 0.0]]
    for metres, expected in [(249.9, True), (250, True), (250.1, False)]:
        monkeypatch.setattr(recorded_route, "distance", lambda *_, value=metres: value)
        assert bool(recorded_route.visual_connections([left, right])) == expected


def test_public_live_map_is_limited_to_the_published_hikes_eligible_live_fixes(
    reader_client: TestClient, editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from knut_vandrar_backend.tracking.imported_evidence import ImportedEvidence

    # A live map only needs the persisted live source, including before its first fix.
    def unexpected_import(*_: object, **__: object) -> None:
        pytest.fail("The public live map opened historical evidence.")

    monkeypatch.setattr(ImportedEvidence, "eligible", unexpected_import)
    now = datetime.now(UTC)
    start, end = now - timedelta(hours=2), now - timedelta(hours=1)
    factory = app.state.testing_session_local
    with factory.begin() as db:
        ongoing = discovery_fixture(db, start)
        ongoing.tracking_end_at = end
        planned = Hike(status=HikeStatus.PLANNED, published=True)
        db.add(planned)
        db.flush()
        hike_id = ongoing.id

        def point(owner: UUID, minute: int, longitude: int, *, valid: bool = True) -> GarminPoint:
            time = start + timedelta(minutes=minute)

            return GarminPoint(
                hike_id=owner,
                source_id=f"synthetic-unit-{longitude}",
                recorded_at=time,
                retrieved_at=now,
                data={"valid": valid, "coordinates": [longitude, 50], "text": "synthetic note"},
            )

        db.add_all(
            [
                point(hike_id, -1, 1),
                point(hike_id, 61, 2),
                point(hike_id, 50, 3, valid=False),
                point(planned.id, 59, 4),
            ]
        )

    path = f"/api/hikes/{hike_id}"
    empty = reader_client.get(path + "/planned-map")
    assert empty.status_code == 204 and empty.headers["Cache-Control"] == "no-store"
    empty_progress = reader_client.get(path + "/tracking-progress")
    assert empty_progress.status_code == 200
    empty_data = empty_progress.json()
    assert empty_data["status"] == "stopped"
    assert empty_data["tracking_interval_minutes"] is None
    assert empty_data["position"] is None

    with factory.begin() as db:
        db.add_all([point(hike_id, 0, 5), point(hike_id, 60, 6)])

    for locale in ("en", "cs", "sv"):
        map_data = reader_client.get(path + "/planned-map", params={"locale": locale})
        progress = reader_client.get(path + "/tracking-progress", params={"locale": locale})
        assert map_data.json()["lines"] == [[[5, 50], [6, 50]]]
        progress_data = progress.json()
        assert progress_data["status"] == "stopped"
        assert progress_data["tracking_interval_minutes"] is None
        assert progress_data["position"]["coordinates"] == [6, 50]
        assert progress_data["revision"] == map_data.json()["revision"]
        for response in (map_data, progress):
            assert "synthetic-unit-" not in response.text and "synthetic note" not in response.text

    with factory.begin() as db:
        hike = db.get_one(Hike, hike_id)
        hike.status = HikeStatus.COMPLETED
        hike.published = False

    assert reader_client.get(path + "/planned-map").status_code == 404
    assert reader_client.get(path + "/tracking-progress").status_code == 404


def discovery_fixture(db: Session, start: datetime) -> Hike:
    from knut_vandrar_backend.tracking.discovery import discover

    config = GarminSettings(id=1, armed_at=start)
    db.add(config)

    return discover(db, config, Fix("seed", start, start, {"coordinates": [5, 50], "valid": True}))
