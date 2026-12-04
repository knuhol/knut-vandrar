from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient
from httpx2 import Response
from pydantic import SecretStr
from pytest import MonkeyPatch, mark

from knut_vandrar_backend.main import app
from knut_vandrar_backend.settings import settings
from tests.helpers import TEST_WRITE_TOKEN, _save_translation


def test_review_planning_and_recorded_sources(client: TestClient) -> None:
    gpx = b"""<gpx xmlns="http://www.topografix.com/GPX/1/1" creator="plotaroute">
    <trk><name>Trail</name><trkseg>
    <trkpt lat="59" lon="15"><ele>20</ele><time>2026-06-01T08:00:00Z</time></trkpt>
    <trkpt lat="59" lon="15.01"><ele>30</ele><time>2026-06-01T09:00:00Z</time></trkpt>
    </trkseg></trk></gpx>"""
    path = "/api/hike-imports/preview"
    planned = client.post(path, content=gpx)
    assert planned.status_code == 200
    preview = planned.json()
    assert preview["source"] == "planning"
    assert preview["start_at"] is None
    assert preview["end_at"] is None
    assert preview["ascent_m"] == 10
    assert 0.5 < preview["distance_km"] < 0.6
    recorded = client.post(path, content=gpx.replace(b"plotaroute", b"Garmin")).json()
    assert recorded["source"] == "recorded"
    assert recorded["end_at"] == "2026-06-01T09:00:00Z"
    assert client.post(path, content=b"invalid").status_code == 422
    assert client.post(path, content=gpx, headers={"Authorization": ""}).status_code == 401


def test_import_draft_visibility_publication_and_source_priority(
    client: TestClient, tmp_path: Path, monkeypatch: MonkeyPatch
) -> None:
    from dataclasses import replace

    from knut_vandrar_backend.api import hike_imports
    from knut_vandrar_backend.database import dependencies
    from knut_vandrar_backend.tracking import routes

    factory = app.state.testing_session_local
    monkeypatch.setattr(dependencies, "SessionLocal", factory)
    monkeypatch.setattr(
        dependencies, "settings", replace(settings, api_write_token=SecretStr(TEST_WRITE_TOKEN))
    )
    monkeypatch.delitem(app.dependency_overrides, dependencies.get_db)
    for module in (hike_imports, routes):
        monkeypatch.setattr(module, "settings", replace(settings, media_root=tmp_path))
    content = """<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Trail</name><trkseg>
    <trkpt lat="59" lon="15"><time>2026-06-01T08:00:00Z</time></trkpt>
    <trkpt lat="59" lon="15.01"><time>2026-06-01T08:15:00Z</time></trkpt>
    </trkseg></trk></gpx>"""
    payload = {
        "files": [{"role": "recorded", "content": content, "name": "walk.gpx"}],
        "status": "completed",
        "title": "Walk",
    }
    missing_location = client.post("/api/hike-imports", json=payload)
    assert missing_location.status_code == 422
    assert "trail or hiking area" in missing_location.json()["detail"]
    created = client.post("/api/hike-imports", json={**payload, "location_name": "Walking area"})
    assert created.status_code == 201, created.text
    hike_id = created.json()["id"]
    path = f"/api/hikes/{hike_id}"
    assert client.get(path).json()["published"] is False
    assert client.get("/api/hikes?locale=sv").json()["total"] == 1
    assert client.get("/api/hikes/sv/walk").json()["id"] == hike_id
    assert client.get(path + "/neighbors/sv").status_code == 200
    anonymous = {"Authorization": ""}
    assert client.get(path, headers=anonymous).status_code == 404
    assert client.get("/api/hikes", headers=anonymous).json()["total"] == 0
    assert client.get("/api/discovery/hikes").json()["total"] == 0
    duplicate = client.post(f"/api/hike-imports/{hike_id}/sources", json=payload)
    assert duplicate.status_code == 200
    assert duplicate.json()["duplicate_submission"] is True
    assert duplicate.json()["observations"][0]["duplicates"] == 2
    assert client.get(path + "/planned-map").json()["stages"] == []
    blockers = client.post(f"/api/hike-imports/{hike_id}/publish").json()["detail"]
    assert blockers == [
        "sv: title",
        "sv: slug",
        "sv: location.name",
        "cs: title",
        "cs: slug",
        "cs: location.name",
    ]
    area_id = client.get(path).json()["location"]["id"]
    for locale in ("sv", "cs"):
        assert _save_translation(
            client, "location", "name", area_id, locale, "Walking area"
        ).is_success
        assert (
            _save_translation(
                client, "hike", "title", path.split("/")[-1], locale, "Walk"
            ).status_code
            == 200
        )
    assert client.post(f"/api/hike-imports/{hike_id}/publish").status_code == 200
    assert client.get(path, headers=anonymous).json()["published"] is True
    assert client.get("/api/discovery/hikes").json()["total"] == 1
    earlier_draft = client.post(
        "/api/hike-imports",
        json={
            **payload,
            "location_name": "Earlier walking area",
            "files": [
                {
                    "role": "recorded",
                    "name": "walk.gpx",
                    "content": content.replace("2026-06-01", "2026-05-01"),
                }
            ],
        },
    )
    assert earlier_draft.status_code == 201, earlier_draft.text
    assert client.get("/api/hikes?limit=1").json()["items"][0]["id"] == earlier_draft.json()["id"]
    assert client.get("/api/hikes?limit=1&offset=1").json()["items"][0]["id"] == hike_id
    assert client.get("/api/hikes?limit=1", headers=anonymous).json()["items"][0]["id"] == hike_id
    draft_location = client.get(f"/api/hikes/{earlier_draft.json()['id']}").json()["location"]
    published_location = client.get(path).json()["location"]
    locations = client.get("/api/locations?limit=1")
    assert locations.status_code == 200, locations.text
    assert locations.json()["items"][0]["id"] == draft_location["id"]
    assert (
        client.get("/api/locations?limit=1&offset=1").json()["items"][0]["id"]
        == published_location["id"]
    )
    assert (
        client.get("/api/locations?limit=1", headers=anonymous).json()["items"][0]["id"]
        == published_location["id"]
    )


def test_import_existing_trail_file_and_preserve_manual_totals(
    client: TestClient, tmp_path: Path, monkeypatch: MonkeyPatch
) -> None:
    from dataclasses import replace

    from knut_vandrar_backend.api import hike_imports
    from knut_vandrar_backend.models.location import HikingLocation
    from knut_vandrar_backend.models.track import TrackCollection, TrackRoute
    from knut_vandrar_backend.tracking import routes
    from knut_vandrar_backend.tracks.gpx import normalize, store

    monkeypatch.setattr(hike_imports, "settings", replace(settings, media_root=tmp_path))
    monkeypatch.setattr(routes, "settings", replace(settings, media_root=tmp_path))
    content = b'<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Stage 1</name><trkseg><trkpt lat="59" lon="15"/><trkpt lat="59" lon="15.01"/></trkseg></trk></gpx>'
    with app.state.testing_session_local.begin() as db:
        from knut_vandrar_backend.models.location import LocationTranslation

        trail = HikingLocation()
        db.add(trail)
        db.flush()
        db.add(LocationTranslation(location_id=trail.id, locale_code="en", name="Trail"))
        collection = TrackCollection(
            location_id=trail.id, direction="forward", name="Trail", source_id="10"
        )
        db.add(collection)
        db.flush()
        route = TrackRoute(
            collection_id=collection.id,
            source_id="1",
            details={"stage": "1", "source_order": 0},
            digest=store(tmp_path, normalize(content, "Stage 1")[0]),
        )
        db.add(route)
        db.flush()
        collection_id, route_id, location_id = map(str, (collection.id, route.id, trail.id))
    assert client.post("/api/hike-imports/preview", content=content).json()["location_ids"] == [
        location_id
    ]
    mismatch = client.post(
        "/api/hike-imports",
        json={
            "collection_id": collection_id,
            "location_id": "00000000-0000-0000-0000-000000000001",
        },
    )
    assert mismatch.status_code == 422
    assert "different location" in mismatch.json()["detail"]
    response = client.post(
        "/api/hike-imports", json={"collection_id": collection_id, "route_ids": [route_id]}
    )
    assert response.status_code == 201, response.text
    hike_id = response.json()["id"]
    path = f"/api/hikes/{hike_id}"
    detail = client.get(path).json()
    assert detail["distance_km"] > 0 and detail["location"]["id"] == location_id
    assert detail["track_collection_id"] == collection_id
    assert client.get("/api/track-collections").json()["total"] == 1
    assert detail["planned_start_at"] is None
    edited = {
        "status": "planned",
        "distance_km": 18.5,
        "english": {"title": "Renamed"},
        "location_id": location_id,
        "track_collection_id": detail["track_collection_id"],
    }
    assert client.put(path, json=edited).status_code == 200
    assert (
        client.post(
            f"/api/hike-imports/{hike_id}/sources",
            json={"collection_id": collection_id, "confirm_template_replacement": True},
        ).status_code
        == 200
    )
    assert client.get(path).json()["distance_km"] == 18.5


def test_mixed_import_preserves_route_and_prefers_recording(
    client: TestClient, tmp_path: Path, monkeypatch: MonkeyPatch
) -> None:
    from dataclasses import replace
    from uuid import UUID

    from sqlalchemy import select

    from knut_vandrar_backend.api import hike_imports
    from knut_vandrar_backend.models.enums import HikeStatus
    from knut_vandrar_backend.models.hike import Hike
    from knut_vandrar_backend.models.stage import StageCompletion
    from knut_vandrar_backend.models.track import TrackRoute
    from knut_vandrar_backend.tracking import routes
    from tests.test_garmin_tracking import _fix, _kml

    for module in (hike_imports, routes):
        monkeypatch.setattr(module, "settings", replace(settings, media_root=tmp_path))
    plan = '<gpx xmlns="http://www.topografix.com/GPX/1/1" creator="plotaroute"><trk><name>Stage 1</name><trkseg><trkpt lat="59" lon="15"><ele>10</ele></trkpt><trkpt lat="59" lon="15.02"><ele>40</ele></trkpt></trkseg></trk></gpx>'
    recorded = (
        plan.replace("plotaroute", "Garmin")
        .replace("<ele>10</ele>", "<time>2026-09-17T11:00:00Z</time>")
        .replace("<ele>40</ele>", "<time>2026-09-17T11:15:00Z</time>")
        .replace('lon="15.02"', 'lon="15.01"')
    )
    kml = _kml(_fix(0, 15), _fix(15, 15.003)).decode()
    files = [
        {"name": "plan.gpx", "role": "planning", "content": plan},
        {"name": "history.kml", "role": "mapshare", "content": kml},
        {"name": "activity.gpx", "role": "recorded", "content": recorded},
    ]
    result = client.post(
        "/api/hike-imports",
        json={
            "files": files,
            "status": "completed",
            "title": "Trail",
            "location_name": "Test area",
        },
    )
    assert result.status_code == 201, result.text
    hike_id = result.json()["id"]
    path = f"/api/hikes/{hike_id}"
    detail = client.get(path).json()
    assert detail["actual_start_at"].startswith("2026-09-17T11:00")
    assert 0.55 < detail["distance_km"] < 0.59
    assert detail["ascent_m"] == 30  # A suppressed source cannot supply totals.
    recorded_result, mapshare_result = result.json()["observations"]
    assert recorded_result["applied"] == 2
    assert mapshare_result["suppressed"] is True
    route = client.get(path + "/planned-map").json()
    assert route["stages"] == []
    assert route["lines"][0][-1][:2] == [15.02, 59]
    with app.state.testing_session_local() as db:
        hike = db.get(Hike, UUID(hike_id))
        from knut_vandrar_backend.media.schema import CollectionData
        from knut_vandrar_backend.tracks.transfer import payload as track_payload

        assert hike.track_collection_id
        CollectionData.model_validate(track_payload(db, "collection", hike.track_collection_id))
        assert hike.import_sources["planned_ascent_m"] == 30
        assert hike.import_sources["planned_distance_km"] > 1.1
    with app.state.testing_session_local.begin() as db:
        hike = db.get(Hike, UUID(hike_id))
        track = db.scalar(
            select(TrackRoute).where(TrackRoute.collection_id == hike.track_collection_id)
        )
        db.add(StageCompletion(hike_id=hike.id, track_id=track.id, override_status="skipped"))
        hike.status = HikeStatus.ONGOING
    sources_path = f"/api/hike-imports/{hike_id}/sources"
    replacement = {"files": [files[0]], "confirm_template_replacement": True}
    assert client.post(sources_path, json=replacement).status_code == 422
    with app.state.testing_session_local.begin() as db:
        hike = db.get(Hike, UUID(hike_id))
        assert db.scalar(select(StageCompletion).where(StageCompletion.hike_id == hike.id))
        hike.status = HikeStatus.COMPLETED
    unconfirmed = client.post(sources_path, json={"files": [files[0]]})
    assert unconfirmed.status_code == 422
    assert "Confirm" in unconfirmed.json()["detail"]
    response = client.post(sources_path, json=replacement)
    assert response.is_success, response.text
    with app.state.testing_session_local() as db:
        assert (
            db.scalar(select(StageCompletion).where(StageCompletion.hike_id == UUID(hike_id)))
            is None
        )
    suppressed = client.post(sources_path, json={"files": [files[1]]})
    assert suppressed.status_code == 422
    assert "actual GPX recording takes precedence" in suppressed.json()["detail"]
    assert client.get(path).json()["distance_km"] == detail["distance_km"]


def test_ongoing_import_rejection_and_historical_cutoff(client: TestClient) -> None:
    from sqlalchemy import select

    from knut_vandrar_backend.models.enums import HikeStatus
    from knut_vandrar_backend.models.hike import Hike
    from knut_vandrar_backend.models.tracking import GarminPoint
    from knut_vandrar_backend.tracking.garmin import utc
    from tests.test_garmin_tracking import GPX, _fix, _kml

    start, middle, late = _fix(0, 15), _fix(10, 15.005), _fix(20, 15.01)
    sources = {"actual_start_at": "live", "route_locked": True}
    factory = app.state.testing_session_local
    with factory.begin() as db:
        hike = Hike(
            status=HikeStatus.ONGOING, actual_start_at=start.recorded_at, import_sources=sources
        )
        db.add(hike)
        db.flush()
        hike_id = hike.id
        db.add(
            GarminPoint(
                hike_id=hike_id,
                source_id="live-fix",
                recorded_at=start.recorded_at,
                retrieved_at=start.recorded_at,
                data=start.data,
            )
        )
    path = f"/api/hike-imports/{hike_id}/sources"
    kml = {"name": "history.kml", "role": "mapshare", "content": _kml(start, middle, late).decode()}
    recorded = {"name": "walk.gpx", "role": "recorded", "content": GPX.decode()}
    for file in (recorded, kml):
        response = client.post(path, json={"files": [file]})
        assert response.status_code == 422
        assert "Finish or cancel the hike" in response.json()["detail"]
    with factory.begin() as db:
        hike = db.get(Hike, hike_id)
        assert hike.import_sources == sources
        assert utc(hike.actual_start_at) == start.recorded_at
        assert hike.actual_end_at is None
        assert db.scalars(select(GarminPoint.source_id)).all() == ["live-fix"]
        hike.status = HikeStatus.COMPLETED
        hike.import_sources = {**sources, "completion_cutoff": middle.recorded_at.isoformat()}

    result = client.post(path, json={"files": [kml]})
    assert result.status_code == 200, result.text
    assert result.json()["observations"] == [
        {
            "source": "mapshare",
            "applied": 2,
            "duplicates": 0,
            "outside_cutoff": 1,
            "unusable": 0,
            "suppressed": False,
            "totals_updated": True,
        }
    ]
    repeat = client.post(path, json={"files": [kml]})
    assert repeat.status_code == 200
    assert repeat.json()["duplicate_submission"] is True
    assert repeat.json()["observations"][0]["duplicates"] == 2
    assert repeat.json()["observations"][0]["outside_cutoff"] == 1
    with factory() as db:
        points = db.scalars(select(GarminPoint)).all()
        assert len(points) == 3
        assert {utc(point.recorded_at) for point in points} == {
            start.recorded_at,
            middle.recorded_at,
        }
        assert "live-fix" in {point.source_id for point in points}
        assert utc(db.get(Hike, hike_id).actual_end_at) == middle.recorded_at


def test_recording_archives_share_an_expansion_budget(
    client: TestClient, monkeypatch: MonkeyPatch
) -> None:
    from base64 import b64encode
    from io import BytesIO
    from zipfile import ZipFile

    from knut_vandrar_backend.api import hike_imports
    from tests.test_garmin_tracking import GPX

    monkeypatch.setattr(hike_imports, "MAX_EXPANDED_BYTES", 2 * len(GPX) - 1)
    buffer = BytesIO()
    with ZipFile(buffer, mode="w") as archive:
        archive.writestr("001_route.gpx", GPX)
    content = b64encode(buffer.getvalue()).decode()
    result = client.post(
        "/api/hike-imports",
        json={
            "files": [
                {"role": "recorded", "archive": True, "name": name, "content": content}
                for name in ("morning.zip", "afternoon.zip")
            ],
            "location_name": "Forest",
        },
    )
    assert result.status_code == 422
    assert "limit" in result.json()["detail"]
    assert client.get("/api/hikes").json()["total"] == 0


def test_crossing_time_zones_requires_an_explicit_choice(
    client: TestClient, tmp_path: Path, monkeypatch: MonkeyPatch
) -> None:
    from dataclasses import replace

    from knut_vandrar_backend.api import hike_imports

    monkeypatch.setattr(hike_imports, "settings", replace(settings, media_root=tmp_path))
    gpx = """<gpx xmlns="http://www.topografix.com/GPX/1/1" creator="plotaroute">
    <trk><trkseg><trkpt lat="65" lon="22"/><trkpt lat="65" lon="25"/></trkseg></trk></gpx>"""
    endpoint = "/api/hike-imports"
    preview = client.post(endpoint + "/preview", content=gpx)
    assert preview.json()["time_zones"] == ["Europe/Helsinki", "Europe/Stockholm"]
    payload = {
        "files": [{"name": "route.gpx", "role": "planning", "content": gpx}],
        "location_name": "Border region",
    }
    assert client.post(endpoint, json=payload).status_code == 422
    response = client.post(endpoint, json={**payload, "time_zone": "Europe/Helsinki"})
    assert response.status_code == 201, response.text
    assert (
        client.get(f"/api/hikes/{response.json()['id']}").json()["time_zone"] == "Europe/Helsinki"
    )


def test_ordered_upload_creates_stageless_hike_and_private_area(
    client: TestClient, tmp_path: Path, monkeypatch: MonkeyPatch
) -> None:
    from base64 import b64encode
    from dataclasses import replace
    from io import BytesIO
    from zipfile import ZipFile

    from knut_vandrar_backend.api import hike_imports
    from knut_vandrar_backend.database import dependencies
    from knut_vandrar_backend.tracking import routes

    for module in (hike_imports, routes):
        monkeypatch.setattr(module, "settings", replace(settings, media_root=tmp_path))
    monkeypatch.setattr(dependencies, "SessionLocal", app.state.testing_session_local)
    monkeypatch.setattr(
        dependencies, "settings", replace(settings, api_write_token=SecretStr(TEST_WRITE_TOKEN))
    )
    monkeypatch.delitem(app.dependency_overrides, dependencies.get_db)

    def track(start: float, end: float, times: tuple[str, str] | None = None) -> str:
        stamps = [f"<time>{stamp}</time>" for stamp in times] if times else ["", ""]
        return f"""<gpx xmlns="http://www.topografix.com/GPX/1/1">
        <trk><name>Stage 1</name><trkseg><trkpt lat="59" lon="{start}">{stamps[0]}</trkpt>
        <trkpt lat="59" lon="{end}">{stamps[1]}</trkpt></trkseg></trk></gpx>"""

    def archive(files: list[tuple[str, str]]) -> bytes:
        stream = BytesIO()
        with ZipFile(stream, "w") as zipped:
            for name, content in files:
                zipped.writestr(name, content)
        return stream.getvalue()

    planning = archive([("10_end.gpx", track(15.01, 15.02)), ("2_start.gpx", track(15, 15.01))])
    recorded = archive(
        [
            (
                "002_later.gpx",
                track(15.01, 15.02, ("2026-06-01T08:00:00Z", "2026-06-01T08:10:00Z")),
            ),
            ("001_earlier.gpx", track(15, 15.01, ("2026-06-01T08:20:00Z", "2026-06-01T08:30:00Z"))),
        ]
    )
    endpoint = "/api/hike-imports"
    preview = client.post(endpoint + "/preview?archive=true&role=planning", content=planning)
    assert preview.json()["filenames"] == ["2_start.gpx", "10_end.gpx"]
    preview = client.post(endpoint + "/preview?archive=true&role=recorded", content=recorded)
    assert preview.json()["timestamp_order_conflict"] is True
    duplicate = archive(
        [("1_first.gpx", track(15, 15.01)), ("001_second.gpx", track(15.01, 15.02))]
    )
    assert (
        client.post(endpoint + "/preview?archive=true&role=planning", content=duplicate).status_code
        == 422
    )

    result = client.post(
        endpoint,
        json={
            "title": "A weekend walk",
            "status": "completed",
            "location_name": "New hiking area",
            "files": [
                {
                    "role": role,
                    "name": f"{role}.zip",
                    "archive": True,
                    "content": b64encode(data).decode(),
                }
                for role, data in (("planning", planning), ("recorded", recorded))
            ],
        },
    )
    assert result.status_code == 201, result.text
    path = f"/api/hikes/{result.json()['id']}"
    hike = client.get(path).json()
    assert hike["location"]["kind"] == "area"
    assert hike["location"]["published"] is False
    assert client.get(f"/api/locations/{hike['location']['id']}").json()["published"] is False
    assert hike["actual_start_at"].startswith("2026-06-01T08:00")
    planned_map = client.get(path + "/planned-map").json()
    assert planned_map["stages"] == []
    assert [line[0][0] for line in planned_map["lines"]] == [15, 15.01]
    assert (
        client.get(
            f"/api/locations/{hike['location']['id']}", headers={"Authorization": ""}
        ).status_code
        == 404
    )
    for locale in ("sv", "cs"):
        assert _save_translation(
            client, "location", "name", hike["location"]["id"], locale, "Walking area"
        ).is_success
        assert (
            _save_translation(
                client, "hike", "title", path.split("/")[-1], locale, "Weekend"
            ).status_code
            == 200
        )
    assert client.post(f"/api/hike-imports/{hike['id']}/publish").status_code == 200
    assert (
        client.get(
            f"/api/locations/{hike['location']['id']}", headers={"Authorization": ""}
        ).json()["published"]
        is True
    )


@mark.parametrize("staged", [False, True])
def test_collection_review_and_rename_propagate_to_shared_hikes(
    client: TestClient, tmp_path: Path, monkeypatch: MonkeyPatch, staged: bool
) -> None:
    import json
    from dataclasses import replace
    from io import BytesIO
    from zipfile import ZipFile

    from knut_vandrar_backend.api import hike_imports, tracks
    from knut_vandrar_backend.tracking import routes

    for module in (hike_imports, tracks, routes):
        monkeypatch.setattr(module, "settings", replace(settings, media_root=tmp_path))
    names = ["Forest stage 1", "Forest crossing"] if staged else ["Forest stage 1"]
    manifest = {
        "format": "knut-vandrar-plotaroute",
        "version": 1,
        "collection": {
            "id": "7",
            "url": "https://www.plotaroute.com/routecollection/7",
            "name": "Internal itinerary",
            "route_names": names,
        },
        "routes": [
            {
                "source_id": str(70 + index),
                "source_order": index,
                "filename": f"forest-{index}.gpx",
                "metadata": {"RouteName": name, "About": "Start - Finish"},
            }
            for index, name in enumerate(names)
        ],
    }
    archive = BytesIO()
    with ZipFile(archive, "w") as zipped:
        zipped.writestr("browser.json", json.dumps(manifest))
        for index, name in enumerate(names):
            zipped.writestr(
                f"forest-{index}.gpx",
                f"""<gpx xmlns="http://www.topografix.com/GPX/1/1">
            <trk><name>{name}</name><trkseg><trkpt lat="59" lon="{15 + index * 0.01}"/>
            <trkpt lat="59" lon="{15 + (index + 1) * 0.01}"/></trkseg></trk></gpx>""",
            )
    path = "/api/track-collections"
    input_bytes = archive.getvalue()
    uploaded = client.post(f"{path}/reviews", content=input_bytes)
    assert uploaded.status_code == 200, uploaded.text
    draft = uploaded.json()
    assert draft["staged"] is staged
    review_path = f"{path}/reviews/{draft['id']}"
    stage = {**draft["stages"][0], "stage": "7A", "name": "Forest crossing", "start": "Trailhead"}
    assert client.put(review_path, json={"stage": stage}).status_code == 200
    assert client.get(review_path).json()["stages"][0]["stage"] == ("7A" if staged else "")
    checkpoint: dict[str, Any] = {
        "context": {"source_revision": draft["source_revision"]},
        "changes": [
            {
                "path": ["stages", stage["source_id"], "name"],
                "before": "Forest crossing",
                "value": "New checkpoint",
            }
        ],
    }
    fresh = client.patch(review_path, json=checkpoint)
    assert fresh.status_code == 200, fresh.text
    assert fresh.json()["stages"][0]["reviewed"] is False
    assert (
        client.patch(
            review_path,
            json={
                "changes": [
                    {
                        "path": ["direction"],
                        "before": draft["direction"],
                        "value": draft["direction"],
                    }
                ]
            },
        ).status_code
        == 200
    )
    checkpoint["changes"][0]["value"] = "Stale edit"
    assert client.patch(review_path, json=checkpoint).status_code == 412
    assert client.get(review_path).json()["stages"][0]["name"] == "New checkpoint"
    invalid_stage = {
        "context": checkpoint["context"],
        "changes": [
            {"path": ["stages", stage["source_id"], "start"], "before": "Trailhead", "value": 123}
        ],
    }
    invalid = client.patch(review_path, json=invalid_stage)
    assert invalid.status_code == 422
    assert invalid.json()["detail"][0]["loc"] == ["stages", stage["source_id"], "start"]
    assert client.delete(review_path, params={"expected": draft["revision"]}).status_code == 412
    assert client.get(review_path).json()["stages"][0]["start"] == "Trailhead"
    assert (
        client.post(
            f"{path}/reviews",
            params={"draft_id": draft["id"], "expected": draft["revision"]},
            content=input_bytes,
        ).status_code
        == 412
    )
    accepted = client.put(review_path, json={"accept_all": True}).json()
    assert accepted["stages"][0]["reviewed"] is True
    staged_file = next((tmp_path / ".track-drafts" / draft["id"]).rglob("*.gpx"))
    staged_file.unlink()
    missing = client.post(f"{review_path}/finish")
    assert (
        missing.status_code == 409 and "Upload the original ZIP again" in missing.json()["detail"]
    )
    assert client.get(review_path).json() == accepted
    restored = client.post(
        f"{path}/reviews",
        params={"draft_id": draft["id"], "expected": accepted["revision"]},
        content=input_bytes,
    )
    assert restored.status_code == 200 and restored.json()["stages"] == accepted["stages"]
    saved = client.post(f"{review_path}/finish")
    assert saved.status_code == 201, saved.text
    collection = saved.json()
    assert not (tmp_path / ".track-drafts" / draft["id"]).exists()
    assert collection["staged"] is staged
    assert collection["location_id"] is None and collection["hike_id"] is None
    assert client.get(f"{path}?attachment=unattached").json()["total"] == 1
    assert client.get(f"{path}?unattached=true").json()["total"] == 1
    again = client.post(f"{path}/reviews", content=input_bytes).json()
    duplicate_path = f"{path}/reviews/{again['id']}"
    changed_source = BytesIO()
    with ZipFile(BytesIO(input_bytes)) as previous, ZipFile(changed_source, "w") as replacement_zip:
        for filename in previous.namelist():
            contents = previous.read(filename)
            if filename.endswith(".gpx"):
                contents = contents.replace(b'lat="59"', b'lat="59.0001"', 1)
            replacement_zip.writestr(filename, contents)
    replaced = client.post(
        f"{path}/reviews",
        params={"draft_id": again["id"], "expected": again["revision"]},
        content=changed_source.getvalue(),
    )
    assert (
        replaced.status_code == 200
        and replaced.json()["source_revision"] != again["source_revision"]
    )
    before = again["stages"][0]
    stale = client.patch(
        duplicate_path,
        json={
            "context": {"source_revision": again["source_revision"]},
            "changes": [
                {
                    "path": ["stages", before["source_id"], "name"],
                    "before": before["name"],
                    "value": "Stale archive edit",
                }
            ],
        },
    )
    assert stale.status_code == 412 and client.get(duplicate_path).json() == replaced.json()
    assert client.put(duplicate_path, json={"accept_all": True}).status_code == 200
    assert client.post(f"{duplicate_path}/finish").status_code == 409
    staging = tmp_path / ".track-drafts" / again["id"]
    assert staging.is_dir()
    assert client.delete(duplicate_path, headers={"Authorization": ""}).status_code == 401
    duplicate_snapshot = client.get(duplicate_path).json()
    assert (
        client.delete(
            duplicate_path, params={"expected": duplicate_snapshot["revision"]}
        ).status_code
        == 204
    )
    assert client.get(duplicate_path).status_code == 404
    assert not staging.exists()
    assert client.get(f"{path}/{collection['id']}").status_code == 200
    last_stage = collection["stages"][-1]
    invalid = client.patch(
        f"{path}/{collection['id']}",
        json={
            "changes": [
                {
                    "path": ["stages", last_stage["id"], "name"],
                    "before": last_stage["name"],
                    "value": "",
                }
            ]
        },
    )
    assert invalid.status_code == 422
    assert invalid.json()["detail"][0]["loc"] == ["stages", last_stage["id"], "name"]

    hike_ids = []
    location_id = None
    for title in ("First hike", "Second hike"):
        destination = {"location_id": location_id} if location_id else {"location_name": "Forest"}
        result = client.post(
            "/api/hike-imports",
            json={"collection_id": collection["id"], "title": title, **destination},
        )
        assert result.status_code == 201, result.text
        hike_id = result.json()["id"]
        hike_ids.append(hike_id)
        detail = client.get(f"/api/hikes/{hike_id}").json()
        assert detail["track_collection_id"] == collection["id"]
        assert detail["start_latitude"] == detail["end_latitude"] == 59
        assert detail["start_longitude"] == 15
        assert detail["end_longitude"] == (15.02 if staged else 15.01)
        assert detail["start_point"] == "Trailhead"
        location = detail["location"]
        assert location["kind"] == "area" and location["published"] is False
        location_id = location["id"]
    assert client.get(f"{path}/{collection['id']}").json()["location_id"] is None
    assert client.get(f"{path}?attachment=unattached").json()["total"] == 0
    assert client.get(f"{path}?attachment=hike").json()["total"] == 1
    renamed = client.put(
        f"{path}/{collection['id']}",
        json={
            "name": "New internal name",
            "stages": [{"id": collection["stages"][0]["id"], "name": "Through the forest"}],
        },
    )
    assert renamed.status_code == 200, renamed.text
    for hike_id in hike_ids:
        assert client.get(f"/api/hikes/{hike_id}").json()["track_collection_id"] == collection["id"]
        planned = client.get(f"/api/hikes/{hike_id}/planned-map").json()
        if staged:
            assert planned["stages"][0]["name"] == "Through the forest"
            assert planned["stages"][0]["number"] == "7A"
            assert planned["stages"][1]["number"] == ""
        else:
            assert planned["stages"] == []
        assert "New internal name" not in json.dumps(planned)


def test_only_unattached_collections_can_be_deleted(client: TestClient) -> None:
    from knut_vandrar_backend.models.hike import Hike
    from knut_vandrar_backend.models.location import HikingLocation
    from knut_vandrar_backend.models.track import TrackCollection, TrackRoute

    with app.state.testing_session_local.begin() as db:
        trail = HikingLocation()
        db.add(trail)
        db.flush()
        unattached = TrackCollection(name="Unattached", source_id="1")
        hiking = TrackCollection(name="Used by hike", source_id="2")
        attached_trail = TrackCollection(
            name="Owned by trail", source_id="3", location_id=trail.id, direction="forward"
        )
        db.add_all([unattached, hiking, attached_trail])
        db.flush()
        db.add(Hike(track_collection_id=hiking.id))
        route = TrackRoute(collection_id=unattached.id, source_id="1", details={}, digest="0" * 64)
        db.add(route)
        db.flush()
        unattached_id, hiking_id, trail_id, route_id = (
            unattached.id,
            hiking.id,
            attached_trail.id,
            route.id,
        )

    path = "/api/track-collections"
    assert client.get(f"{path}/{unattached_id}").json()["unattached"] is True
    for identifier in (hiking_id, trail_id):
        assert client.get(f"{path}/{identifier}").json()["unattached"] is False
        assert client.delete(f"{path}/{identifier}").status_code == 409
        assert client.get(f"{path}/{identifier}").status_code == 200
    assert (
        client.delete(f"{path}/{unattached_id}", headers={"Authorization": ""}).status_code == 401
    )
    assert client.delete(f"{path}/{unattached_id}").status_code == 204
    assert client.get(f"{path}/{unattached_id}").status_code == 404
    with app.state.testing_session_local() as db:
        assert db.get(TrackRoute, route_id) is None


def test_template_replacement_preserves_other_hikes_history_and_location_dependencies(
    client: TestClient,
) -> None:
    from knut_vandrar_backend.models.hike import Hike
    from knut_vandrar_backend.models.location import HikingLocation
    from knut_vandrar_backend.models.stage import StageCompletion
    from knut_vandrar_backend.models.track import TrackCollection, TrackRoute
    from tests.helpers import _planned_payload

    owner = client.post("/_test/published-hikes", json=_planned_payload()).json()["id"]
    from uuid import UUID

    owner_id = UUID(owner)
    factory = app.state.testing_session_local
    with factory.begin() as db:
        other = Hike()
        location = HikingLocation()
        replacement = TrackCollection(name="Replacement", source_id="replace")
        db.add_all([other, location, replacement])
        db.flush()
        original = TrackCollection(name="Original", source_id="original", hike_id=owner_id)
        location_template = TrackCollection(
            name="Location template",
            source_id="location",
            direction="forward",
            location_id=location.id,
        )
        db.add_all([original, location_template])
        db.flush()
        route = TrackRoute(collection_id=original.id, source_id="1", details={}, digest="0" * 64)
        db.add(route)
        db.flush()
        db.get(Hike, owner_id).track_collection_id = original.id
        db.add_all(
            StageCompletion(hike_id=hike_id, track_id=route.id) for hike_id in (owner_id, other.id)
        )
        original_id, replacement_id = original.id, replacement.id
        other_id, route_id = other.id, route.id
        location_id, location_template_id = location.id, location_template.id
    tracks = "/api/track-collections"
    location_path = f"/api/locations/{location_id}"
    assert client.delete(location_path).status_code == 409
    assert client.delete(f"/api/hikes/{owner}").status_code == 409
    assert client.delete(f"{tracks}/{original_id}").status_code == 409
    result = client.put(
        f"/api/hikes/{owner}", json=_planned_payload(track_collection_id=str(replacement_id))
    )
    assert result.status_code == 200, result.text
    detail = client.get(f"{tracks}/{original_id}").json()
    assert detail["hike_id"] is None and detail["can_delete"] is False
    assert [(link["id"], link["role"]) for link in detail["relations"]] == [
        (str(other_id), "stages")
    ]
    assert client.delete(f"{tracks}/{original_id}").status_code == 409
    with factory() as db:
        assert db.get(StageCompletion, (owner_id, route_id)) is None
        assert db.get(StageCompletion, (other_id, route_id)) is not None
    assert client.patch(
        f"{tracks}/{location_template_id}",
        json={
            "changes": [{"path": ["attach_trail_id"], "before": str(location_id), "value": None}]
        },
    ).is_success
    assert client.delete(location_path).status_code == 204
    assert client.get(f"{tracks}/{location_template_id}").json()["can_delete"] is True


def test_conditional_hike_edits_preserve_incomplete_draft_and_other_sections(
    client: TestClient, tmp_path: Path, monkeypatch: MonkeyPatch
) -> None:
    from dataclasses import replace

    from knut_vandrar_backend.api import hike_imports
    from tests.helpers import _get_jobs

    monkeypatch.setattr(hike_imports, "settings", replace(settings, media_root=tmp_path))
    gpx = '<gpx xmlns="http://www.topografix.com/GPX/1/1" creator="plotaroute"><trk><trkseg><trkpt lat="59" lon="15"/><trkpt lat="59" lon="15.01"/></trkseg></trk></gpx>'
    created = client.post(
        "/api/hike-imports",
        json={
            "location_name": "Test area",
            "status": "planned",
            "time_zone": "Europe/Stockholm",
            "files": [{"role": "planning", "name": "route.gpx", "content": gpx}],
        },
    )
    assert created.status_code == 201, created.text
    path = "/api/hikes/" + created.json()["id"]
    context = {"published": False, "status": "planned"}

    def change(field: list[str], before: object, value: object) -> dict[str, object]:
        return {"path": field, "before": before, "value": value}

    def patch(*edits: dict[str, object]) -> Response:
        return client.patch(path, json={"changes": edits, "context": context})

    first = patch(change(["english", "summary_markdown"], "", "Draft notes"))
    assert first.status_code == 200, first.text
    assert first.json()["translation"]["title"] == ""
    other = patch(change(["english", "tagline"], None, "From another window"))
    assert other.json()["translation"]["summary_markdown"] == "Draft notes"
    assert (
        patch(
            change(["english", "summary_markdown"], "", "stale"), change(["ascent_m"], None, 30)
        ).status_code
        == 412
    )
    assert client.get(path).json()["ascent_m"] is None
    invalid = patch(change(["start_stage"], None, 1))
    assert invalid.status_code == 422 and invalid.json()["detail"][0]["loc"] == ["end_stage"]
    assert client.get(path).json()["start_stage"] is None
    assert _get_jobs(client) == []
