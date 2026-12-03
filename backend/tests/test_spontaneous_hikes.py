from dataclasses import replace
from datetime import UTC, datetime, timedelta
from pathlib import Path
from sqlite3 import Connection
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, select

from knut_vandrar_backend.api import tracking
from knut_vandrar_backend.main import app
from knut_vandrar_backend.models.enums import HikeStatus, LocationKind
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import HikingLocation
from knut_vandrar_backend.models.track import TrackRoute
from knut_vandrar_backend.models.tracking import GarminPoint, GarminSettings
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking import worker
from knut_vandrar_backend.tracking.garmin import Fix, utc
from tests.helpers import _planned_payload


@pytest.mark.usefixtures("mapshare_ready")
def test_first_fix_publishes_once_and_completion_clips_tracking(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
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
    assert client.get(path, headers={"Authorization": ""}).status_code == 401
    assert client.put(
        "/api/settings/mapshare", json={"active": True, "password": "fixture"}
    ).is_success
    arming = client.put(path, json={"armed": True})
    assert arming.is_success, arming.text
    armed = arming.json()
    assert armed["armed_at"]
    assert client.put(path, json={"armed": True}).json() == armed
    activation = datetime.now(UTC) - timedelta(hours=1)
    with factory.begin() as db:
        db.get(GarminSettings, 1).armed_at = activation
        area = HikingLocation(
            kind=LocationKind.AREA,
            discovery_bounds={"south": 58.5, "north": 59.5, "west": 14.5, "east": 15.5},
        )
        db.add(area)
        db.flush()
        area_id = area.id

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
        assert db.query(GarminPoint).count() == 2
        assert utc(hike.actual_start_at) == fix(10).recorded_at
        hike_id = hike.id
    assert client.put(path, json={"armed": True}).status_code == 409
    prefix = f"/api/hikes/{hike_id}"
    assert client.get(prefix + "/planned-map").json()["tracking_only"]
    assert (
        client.get(prefix + "/tracking-progress").json()["position"]["coordinates"]
        == fix(20).data["coordinates"]
    )
    field_view = client.get("/api/admin/field").json()["ongoing"]
    assert field_view["stages"] is None
    assert (
        utc(datetime.fromisoformat(field_view["hiking_progress"]["first_recorded_at"]))
        == fix(10).recorded_at
    )
    assert field_view["hiking_progress"]["average_metres_per_day"] is None
    assert (
        client.post(
            prefix + "/completion-preview", params={"cutoff": activation.isoformat()}
        ).status_code
        == 422
    )
    cutoff = fix(15).recorded_at.isoformat()
    assert (
        client.post(prefix + "/completion-preview", params={"cutoff": cutoff}).json()[
            "retained_points"
        ]
        == 1
    )
    payload = _planned_payload(
        status="completed", actual_start_at=fix(10).recorded_at.isoformat(), actual_end_at=cutoff
    )
    result = client.put(prefix, json=payload)
    assert result.is_success, result.text
    assert utc(datetime.fromisoformat(result.json()["actual_end_at"])) == fix(10).recorded_at
    saved = client.get(prefix)
    assert saved.is_success, saved.text
    saved_hike = saved.json()
    assert [saved_hike["end_longitude"], saved_hike["end_latitude"]] == fix(10).data["coordinates"]
    assert client.get(prefix + "/planned-map").json()["finish"] == fix(10).data["coordinates"]
    assert client.get(prefix + "/tracking-progress").status_code == 404
    assert client.get(path).json()["armed_at"] is None


@pytest.mark.usefixtures("mapshare_ready")
def test_manually_started_hike_without_fixes_keeps_entered_end(client: TestClient) -> None:
    start = "2026-09-17T08:00:00Z"
    end = "2026-09-17T10:30:00Z"
    created = client.post(
        "/_test/published-hikes", json=_planned_payload(status="ongoing", actual_start_at=start)
    )
    hike_id = UUID(created.json()["id"])
    result = client.put(
        f"/api/hikes/{hike_id}",
        json=_planned_payload(status="completed", actual_start_at=start, actual_end_at=end),
    )
    assert result.is_success, result.text
    assert utc(datetime.fromisoformat(result.json()["actual_end_at"])) == datetime.fromisoformat(
        end
    )


@pytest.mark.parametrize("initial_role", ["planning", "recorded"])
def test_optimised_actual_route_replaces_the_existing_template(
    client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, initial_role: str
) -> None:
    from knut_vandrar_backend.api import hike_imports
    from knut_vandrar_backend.tracking import routes
    from tests.test_garmin_tracking import GPX

    config = replace(settings, media_root=tmp_path)
    monkeypatch.setattr(hike_imports, "settings", config)
    monkeypatch.setattr(routes, "settings", config)
    with app.state.testing_session_local.begin() as db:
        hike = Hike(status=HikeStatus.COMPLETED)
        db.add(hike)
        db.flush()
        hike_id = hike.id
    path = f"/api/hike-imports/{hike_id}/sources"
    payload = {"files": [{"role": "recorded", "name": "recording.gpx", "content": GPX.decode()}]}
    assert client.post(path, json=payload).is_success
    with app.state.testing_session_local.begin() as db:
        assert db.get(Hike, hike_id).track_collection_id is None
    response = client.post(
        path,
        json={
            "files": [{**payload["files"][0], "role": initial_role}],
            "use_recorded_route": initial_role == "recorded",
        },
    )
    assert response.is_success, response.text
    with app.state.testing_session_local.begin() as db:
        hike = db.get(Hike, hike_id)
        route = db.scalar(
            select(TrackRoute).where(TrackRoute.collection_id == hike.track_collection_id)
        )
        old_digest = route.digest
        start_longitude = hike.start_longitude
        hike.start_stage = hike.end_stage = 1

    replacement = {
        "files": [
            {
                "role": "recorded",
                "name": "updated.gpx",
                "content": GPX.decode()
                .replace('lon="15.04"/>', 'lon="15.011"><time>2026-11-01T08:00:00Z</time></trkpt>')
                .replace(
                    'lon="15"><ele>102</ele>',
                    'lon="15.01"><ele>102</ele><time>2026-11-01T07:45:00</time>',
                ),
            }
        ],
        "use_recorded_route": True,
        "confirm_template_replacement": True,
    }
    response = client.post(path, json=replacement)
    assert response.is_success, response.text
    with app.state.testing_session_local.begin() as db:
        hike = db.get(Hike, hike_id)
        (route,) = db.scalars(
            select(TrackRoute).where(TrackRoute.collection_id == hike.track_collection_id)
        )
        assert route.digest != old_digest
        assert hike.import_sources["optimised_recording"] is True
        assert "planned_distance_km" not in hike.import_sources
        assert hike.start_stage is None and hike.end_stage is None
        assert hike.start_longitude == start_longitude
        hike.status = HikeStatus.ONGOING

    assert client.post(path, json=replacement).status_code == 422


def test_visual_gap_boundary(monkeypatch: pytest.MonkeyPatch) -> None:
    from knut_vandrar_backend.tracks import recorded_route

    left, right = [[0.0, 0.0], [1.0, 0.0]], [[2.0, 0.0], [3.0, 0.0]]
    for metres, expected in [(249.9, True), (250, True), (250.1, False)]:
        monkeypatch.setattr(recorded_route, "distance", lambda *_, value=metres: value)
        assert bool(recorded_route.visual_connections([left, right])) == expected
