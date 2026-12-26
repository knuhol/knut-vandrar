"""Normal-entry-point coverage for the canonical hike workflow."""

import base64
from datetime import UTC, datetime, timedelta, tzinfo
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient

from knut_vandrar_backend.hikes.lifecycle import duration, tracking_window
from knut_vandrar_backend.main import app
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike

GPX = b"""<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1" creator="test">
<wpt lat="59" lon="15"><name>Spring</name></wpt><trk><name>Test route</name><trkseg>
<trkpt lat="59" lon="15"><ele>20</ele><time>2026-06-01T08:00:00Z</time></trkpt>
<trkpt lat="59.01" lon="15"><ele>30</ele><time>2026-06-01T09:00:00Z</time></trkpt>
</trkseg></trk></gpx>"""


def file(content: bytes = GPX, name: str = "test.gpx") -> dict[str, str]:
    return {"filename": name, "content": base64.b64encode(content).decode()}


def location(client: TestClient) -> str:
    response = client.post(
        "/api/locations",
        json={"kind": "area", "source": {"name": "Test area"}, "country_codes": ["SE"]},
    )
    assert response.status_code == 201, response.text

    return str(response.json()["id"])


def test_minimal_draft_and_initial_lifecycle_floor(editor_client: TestClient) -> None:
    place = location(editor_client)
    request_id = str(uuid4())
    body = {"request_id": request_id, "location_id": place, "status": "aborted"}
    result = editor_client.post("/api/hike-imports", json=body)
    assert result.status_code == 201, result.text
    assert editor_client.post("/api/hike-imports", json=body).json() == result.json()
    assert (
        editor_client.post("/api/hike-imports", json={**body, "status": "completed"}).status_code
        == 409
    )
    hike_id = result.json()["id"]
    path = f"/api/hikes/{hike_id}"
    hike = editor_client.get(path).json()
    assert hike["initial_status"] == "aborted"
    assert hike["status"] == "aborted"
    assert hike["translation"]["title"] == "Test area"
    assert hike["track_collection_id"] is None
    changed = editor_client.patch(
        path,
        json={
            "context": {"published": False, "status": "aborted"},
            "changes": [{"path": ["status"], "before": "aborted", "value": "planned"}],
        },
    )
    assert changed.status_code == 422, changed.text
    assert editor_client.get(path).json()["status"] == "aborted"
    assert editor_client.delete(f"/api/locations/{place}").status_code == 409


def test_backward_association_keeps_route_stage_and_waypoint(editor_client: TestClient) -> None:
    place = location(editor_client)
    template = editor_client.post(
        "/api/track-collections",
        json={"location_id": place, "orientation": "preserve", "file": file()},
    )
    assert template.status_code == 201, template.text
    template_id = template.json()["id"]
    stage = template.json()["stages"][0]["id"]
    body: dict[str, object] = {
        "request_id": str(uuid4()),
        "location_id": place,
        "template": {"mode": "existing", "template_id": template_id},
    }
    missing = editor_client.post("/api/hike-imports", json=body)
    assert missing.status_code == 422, missing.text
    created = editor_client.post(
        "/api/hike-imports",
        json={
            **body,
            "template": {"mode": "existing", "template_id": template_id, "direction": "backward"},
        },
    )
    assert created.status_code == 201, created.text
    path = f"/api/hikes/{created.json()['id']}"
    data = editor_client.get(path).json()
    assert data["route_direction"] == "backward"
    assert data["start_latitude"] == 59.01
    map_result = editor_client.get(path + "/planned-map")
    assert map_result.status_code == 200, map_result.text
    assert map_result.json()["stages"] == []
    admin_stages = editor_client.get(path + "/stages").json()
    assert admin_stages[0]["track_id"] == stage
    assert admin_stages[0]["descent_metres"] == 10
    downloaded = editor_client.get(path + "/route.gpx")
    assert downloaded.status_code == 200, downloaded.text
    assert "Spring" in downloaded.text
    assert downloaded.text.index('lat="59.01"') < downloaded.text.index('<ns0:trkpt lat="59"')
    assert editor_client.delete(f"/api/track-collections/{template_id}").status_code == 409
    assert (
        editor_client.put(
            f"/api/track-collections/{template_id}/publication", json={"published": True}
        ).status_code
        == 422
    )


def test_dataset_replacement_and_manual_group_ownership(editor_client: TestClient) -> None:
    place = location(editor_client)
    body = {
        "request_id": str(uuid4()),
        "location_id": place,
        "status": "completed",
        "recorded": file(),
    }
    response = editor_client.post("/api/hike-imports", json=body)
    assert response.status_code == 201, response.text
    hike_id = response.json()["id"]
    path = f"/api/hikes/{hike_id}"
    current = editor_client.get(path).json()
    assert current["duration_minutes"] == 60
    assert current["ascent_m"] == 10
    override = editor_client.patch(
        path,
        json={
            "context": {"published": False, "status": "completed"},
            "changes": [{"path": ["ascent_m"], "before": 10, "value": 44}],
        },
    )
    assert override.status_code == 200, override.text
    revision = override.json()["publication_revision"]
    updated = GPX.replace(b"<ele>30</ele>", b"<ele>70</ele>")
    dataset_path = f"/api/hike-imports/{hike_id}/datasets/recorded"
    change = {"request_id": str(uuid4()), "expected": revision, "file": file(updated)}
    assert editor_client.put(dataset_path, json=change).status_code == 200
    assert editor_client.put(dataset_path, json=change).status_code == 200
    loaded = editor_client.get(path).json()
    assert loaded["ascent_m"] == 44
    assert loaded["automation"]["ascent"]["alternatives"] == {"recorded": [50]}
    assert loaded["automation"]["ascent"]["enabled"] is False
    enabled = editor_client.put(path + "/automation/ascent", json={"enabled": True})
    assert enabled.status_code == 200, enabled.text
    assert enabled.json()["ascent_m"] == 50
    session = app.state.testing_session_local
    with session() as db:
        hike = db.get(Hike, UUID(response.json()["id"]))
        assert hike is not None


def test_actual_dates_do_not_filter_tracking_and_duration_uses_lifecycle() -> None:
    now = datetime(2026, 6, 1, 12, tzinfo=UTC)
    hike = Hike(
        status=HikeStatus.ONGOING,
        actual_start_at=now - timedelta(hours=5),
        actual_end_at=now - timedelta(hours=1),
        planned_start_at=now - timedelta(hours=4),
        planned_end_at=now + timedelta(hours=21),
    )
    assert tracking_window(hike) == (now - timedelta(hours=4), None)
    assert duration(hike, now) == timedelta(hours=25)


def publishable_plan(client: TestClient, *, publish: bool = True) -> tuple[str, str, str]:
    from tests.helpers import _save_translation
    from tests.test_tags import create_tag

    place = location(client)
    template = client.post(
        "/api/track-collections",
        json={"location_id": place, "orientation": "preserve", "file": file()},
    ).json()
    template_path = f"/api/track-collections/{template['id']}"
    stage = template["stages"][0]["id"]
    metadata = client.patch(
        template_path,
        json={
            "changes": [
                {"path": ["stages", stage, "start"], "before": None, "value": "East"},
                {"path": ["stages", stage, "end"], "before": None, "value": "West"},
            ]
        },
    )
    assert metadata.is_success, metadata.text
    assert client.put(template_path + "/publication", json={"published": True}).is_success
    for language in ("en", "sv"):
        assert _save_translation(
            client, "location", "name", place, language, "Test area"
        ).is_success

    from tests.test_location_publication import prepare_location

    prepare_location(client, UUID(place))
    published_location = client.post(
        f"/api/locations/{place}/publication", json={"published": True}
    )
    assert published_location.is_success, published_location.text

    result = client.post(
        "/api/hike-imports",
        json={
            "request_id": str(uuid4()),
            "location_id": place,
            "template": {"mode": "existing", "template_id": template["id"], "direction": "forward"},
        },
    )
    assert result.status_code == 201, result.text
    hike_id = str(result.json()["id"])
    tag = create_tag(client, "Fresh air")
    for language in ("en", "sv"):
        assert _save_translation(
            client, "hike", "title", hike_id, language, "Test route"
        ).is_success
        assert _save_translation(client, "tag", "name", tag, language, "Fresh air").is_success

    raw = client.get(f"/api/hikes/{hike_id}").json()
    edits = client.patch(
        f"/api/hikes/{hike_id}",
        json={
            "context": {"published": False, "status": "planned"},
            "changes": [
                {"path": [field], "before": previous, "value": candidate}
                for field, previous, candidate in (
                    ("planned_start_at", None, "2026-06-01T08:00:00Z"),
                    ("planned_end_at", None, "2026-06-02T09:00:00Z"),
                    ("tag_ids", [item["id"] for item in raw["tags"]], [tag]),
                )
            ],
        },
    )
    assert edits.is_success, edits.text
    if publish:
        publication = client.post(f"/api/hike-imports/{hike_id}/publish")
        assert publication.is_success, publication.text

    return hike_id, str(template["id"]), tag


def test_import_edit_publish_and_withdraw_a_multilingual_hike(
    postgres_reader_client: TestClient, postgres_editor_client: TestClient
) -> None:
    from tests.helpers import _save_translation
    from tests.test_tags import PATH, delete_confirmed

    reader, editor = postgres_reader_client, postgres_editor_client
    hike_id, template_id, tag_id = publishable_plan(editor, publish=False)
    titles = {"en": "Test route", "sv": "Testleden", "cs": "Zkušební trasa"}
    for locale in ("en", "sv"):
        translated = _save_translation(editor, "hike", "title", hike_id, locale, titles[locale])
        assert translated.is_success, translated.text

    path = f"/api/hikes/{hike_id}"
    publication = f"/api/hike-imports/{hike_id}"
    source = editor.get(path + "?locale=cs").json()
    edited = editor.patch(
        path,
        json={
            "context": {"published": False, "status": source["status"]},
            "changes": [
                {
                    "path": ["source", "title"],
                    "before": source["translation"]["title"],
                    "value": titles["cs"],
                }
            ],
        },
    )
    assert edited.is_success, edited.text
    assert reader.get(path).status_code == 404
    assert reader.get("/api/hikes/collection").json() == []
    location_path = f"/api/locations/{source['location']['id']}/publication"
    assert editor.post(location_path, json={"published": False}).is_success
    rejected = editor.post(publication + "/publish")
    assert rejected.status_code == 422 and "location_id" in rejected.text
    assert editor.post(location_path, json={"published": True}).is_success
    published = editor.post(publication + "/publish")
    assert published.is_success, published.text
    assert editor.post(location_path, json={"published": False}).status_code == 409

    for locale, title in titles.items():
        listing = reader.get("/api/hikes/collection", params={"locale": locale})
        assert listing.is_success, listing.text
        (hike,) = listing.json()
        assert hike["id"] == hike_id
        assert hike["title"] == title
        detail = reader.get(f"/api/hikes/{locale}/{hike['slug']}")
        assert detail.is_success, detail.text
        assert detail.json()["translation"]["locale"] == locale
        assert detail.json()["distance_km"] == pytest.approx(1.11)
        assert detail.json()["ascent_m"] == 10

    assert (
        editor.put(
            f"/api/track-collections/{template_id}/publication", json={"published": False}
        ).status_code
        == 409
    )
    assert delete_confirmed(editor, f"{PATH}/{tag_id}").status_code == 409
    assert editor.post(publication + "/unpublish").is_success
    assert reader.get(path).status_code == 404
    assert reader.get(path + "/route.gpx").status_code == 404
    assert reader.get("/api/hikes/collection", params={"locale": "cs"}).json() == []
    assert editor.get(path).is_success


def test_discovery_normalizes_with_ready_dependencies_and_finishes_after_correction(
    reader_client: TestClient,
    editor_client: TestClient,
) -> None:
    from knut_vandrar_backend.models.tracking import GarminPoint, GarminSettings
    from knut_vandrar_backend.tracking.discovery import discover
    from knut_vandrar_backend.tracking.garmin import Fix
    from tests.helpers import _db_session

    planned, template, tag = publishable_plan(editor_client)
    planned_row = editor_client.get(f"/api/hikes/{planned}").json()
    place = planned_row["location"]["id"]
    departure = datetime.now(UTC) - timedelta(hours=1)
    fix = Fix("initial-live-point", departure, departure, {"valid": True, "coordinates": [15, 59]})
    with _db_session(editor_client) as db, db.begin():
        config = GarminSettings(id=1, password="test-fixture")
        db.add(config)
        hike = discover(db, config, fix)
        ident = str(hike.id)
        db.add(
            GarminPoint(
                hike_id=hike.id,
                source_id=fix.source_id,
                recorded_at=departure,
                retrieved_at=departure,
                data=fix.data,
            )
        )

    path = f"/api/hikes/{ident}"
    field = f"/api/admin/field/{ident}"
    initial = editor_client.get(path + "?locale=cs").json()
    assert initial["published"] and initial["provisional"]
    context = {"published": True, "status": "ongoing"}
    original_slug = initial["translation"]["slug"]
    renamed = editor_client.patch(
        path,
        json={
            "context": context,
            "changes": [
                {
                    "path": ["source", "title"],
                    "before": initial["translation"]["title"],
                    "value": "Renamed live hike",
                }
            ],
        },
    )
    assert renamed.is_success, renamed.text
    redirect = reader_client.get(f"/api/hikes/cs/{original_slug}", follow_redirects=False)
    assert redirect.status_code == 308, redirect.text
    assert redirect.headers["location"].endswith("/cs/renamed-live-hike")
    route = editor_client.patch(
        path,
        json={
            "context": context,
            "changes": [
                {"path": ["location_id"], "before": None, "value": place},
                {"path": ["track_collection_id"], "before": None, "value": template},
                {"path": ["route_direction"], "before": None, "value": "forward"},
            ],
        },
    )
    assert route.is_success and route.json()["provisional"], route.text
    end = datetime.now(UTC) + timedelta(hours=1)
    normalized = editor_client.patch(
        path,
        json={
            "context": context,
            "changes": [
                {"path": ["planned_end_at"], "before": None, "value": end.isoformat()},
                {"path": ["tag_ids"], "before": [], "value": [tag]},
            ],
        },
    )
    assert normalized.is_success and not normalized.json()["provisional"], normalized.text
    blocked = editor_client.post(field + "/finish", json={"status": "completed"})
    assert blocked.status_code == 422 and "full hike editor" in blocked.text
    assert editor_client.get(path + "?locale=cs").json()["status"] == "ongoing"
    saved = editor_client.patch(
        path,
        json={
            "context": context,
            "changes": [
                {"path": ["status"], "before": "ongoing", "value": "completed"},
                {
                    "path": ["actual_end_at"],
                    "before": None,
                    "value": (departure + timedelta(minutes=45)).isoformat(),
                },
            ],
        },
    )
    assert saved.is_success and saved.json()["status"] == "completed", saved.text


def test_field_finish_rolls_back_until_full_editor_supplies_terminal_dates(
    editor_client: TestClient,
    mapshare_ready: None,
) -> None:
    hike_id, _, _ = publishable_plan(editor_client)
    field = f"/api/admin/field/{hike_id}"
    started = editor_client.post(field + "/start", json={"configuration_revision": "unverified"})
    assert started.status_code == 204, started.text
    path = f"/api/hikes/{hike_id}"
    row = editor_client.get(path).json()
    assert row["status"] == "ongoing" and row["actual_start_at"] is None
    assert row["tracking_start_at"] is not None
    assert editor_client.post(f"/api/hike-imports/{hike_id}/unpublish").status_code == 409
    finished = editor_client.post(field + "/finish", json={"status": "completed"})
    assert finished.status_code == 422, finished.text
    assert "full hike editor" in finished.text
    assert editor_client.get(path).json()["status"] == "ongoing"
    edited = editor_client.patch(
        path,
        json={
            "context": {"published": True, "status": "ongoing"},
            "changes": [
                {"path": ["status"], "before": "ongoing", "value": "completed"},
                {"path": ["actual_start_at"], "before": None, "value": "2026-06-01T08:00:00Z"},
                {"path": ["actual_end_at"], "before": None, "value": "2026-06-02T09:00:00Z"},
            ],
        },
    )
    assert edited.status_code == 200, edited.text
    assert edited.json()["status"] == "completed"
    assert edited.json()["duration_days"] == 2


def test_raw_live_fix_outside_the_window_keeps_kml_upload_locked(editor_client: TestClient) -> None:
    from knut_vandrar_backend.models.tracking import GarminPoint
    from tests.helpers import _db_session

    result = editor_client.post(
        "/api/hike-imports",
        json={
            "request_id": str(uuid4()),
            "location_id": location(editor_client),
            "status": "completed",
        },
    )
    assert result.status_code == 201, result.text
    hike_id = UUID(result.json()["id"])
    now = datetime.now(UTC)
    with _db_session(editor_client) as db:
        hike = db.get(Hike, hike_id)
        assert hike is not None
        hike.tracking_start_at = now
        db.add(
            GarminPoint(
                hike_id=hike_id,
                source_id="old-raw-fix",
                source="live",
                recorded_at=now - timedelta(days=1),
                retrieved_at=now,
                data={"valid": True, "coordinates": [15, 59]},
            )
        )
        db.commit()

    assert (
        editor_client.get(f"/api/hike-imports/{hike_id}/datasets").json()["mapshare_locked"] is True
    )
    revision = editor_client.get(f"/api/hikes/{hike_id}").json()["publication_revision"]
    rejected = editor_client.put(
        f"/api/hike-imports/{hike_id}/datasets/mapshare",
        json={
            "request_id": str(uuid4()),
            "expected": revision,
            "file": file(name="inreach.kml"),
        },
    )
    assert rejected.status_code == 409, rejected.text


def test_overnight_register_adds_only_supported_nights_and_respects_protection(
    editor_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from knut_vandrar_backend.overnights import retrospective, service
    from knut_vandrar_backend.overnights.poi import DEFAULT

    monkeypatch.setattr(retrospective, "check_location", lambda *_: "land")
    monkeypatch.setattr(service, "check_location", lambda *_: "land")
    monkeypatch.setattr(service, "resolve_accommodation", lambda *_: DEFAULT)
    recording = b"""<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1"><trk><trkseg>
    <trkpt lat="59" lon="15"><time>2026-06-01T18:00:00Z</time></trkpt>
    <trkpt lat="59" lon="15"><time>2026-06-02T06:00:00Z</time></trkpt>
    <trkpt lat="59.01" lon="15"><time>2026-06-02T08:00:00Z</time></trkpt>
    </trkseg></trk></gpx>"""
    created = editor_client.post(
        "/api/hike-imports",
        json={
            "request_id": str(uuid4()),
            "location_id": location(editor_client),
            "status": "completed",
            "recorded": file(recording),
        },
    )
    assert created.is_success, created.text
    ident = created.json()["id"]
    path = f"/api/hikes/{ident}"
    stays = path + "/overnight-stays"
    register = path + "/automation/overnight_register"
    (first,) = editor_client.get(stays).json()
    assert first["overnight_dates"] == ["2026-06-01"]
    protected = editor_client.put(register, json={"enabled": False})
    assert protected.is_success, protected.text
    assert protected.json()["automation"]["overnight_register"]["alternatives"] == {
        "recorded": [["2026-06-01"]],
    }
    assert editor_client.delete(stays + "/" + first["id"]).is_success
    assert editor_client.get(stays).json() == []
    restored = editor_client.put(register, json={"source": "recorded"})
    assert restored.is_success, restored.text
    (current,) = editor_client.get(stays).json()
    assert current["id"] != first["id"] and current["overnight_dates"] == ["2026-06-01"]
    assert restored.json()["automation"]["overnight_register"]["enabled"] is False

    reactivated = editor_client.put(register, json={"enabled": True})
    assert reactivated.is_success, reactivated.text
    assert reactivated.json()["automation"]["overnight_register"]["source"] == "recorded"
    removed = editor_client.put(
        f"/api/hike-imports/{ident}/datasets/recorded",
        json={
            "request_id": str(uuid4()),
            "expected": reactivated.json()["publication_revision"],
            "file": None,
        },
    )
    assert removed.is_success, removed.text
    assert editor_client.get(stays).json() == []
    (dormant,) = editor_client.get(stays + "/review").json()
    assert dormant["id"] == current["id"] and dormant["overnight_dates"] == []
    readback = editor_client.get(path).json()
    assert readback["overnights"] == []
    group = readback["automation"]["overnight_register"]
    assert group["enabled"] and group["source"] is None and not group["alternatives"]


def test_replacement_names_the_reset_field_when_its_default_changes_a_saved_value(
    editor_client: TestClient,
) -> None:
    place = location(editor_client)
    created = editor_client.post(
        "/api/hike-imports", json={"request_id": str(uuid4()), "location_id": place}
    )
    assert created.is_success, created.text
    path = f"/api/hikes/{created.json()['id']}"
    original = editor_client.get(path).json()
    changed = editor_client.patch(
        path,
        json={
            "context": {"published": False, "status": "planned"},
            "changes": [
                {"path": ["time_zone"], "before": original["time_zone"], "value": "Europe/Helsinki"}
            ],
            "confirm_calendar_reset": True,
        },
    )
    assert changed.is_success, changed.text
    saved = editor_client.get(path).json()
    refused = editor_client.put(path, json={"source": {"title": "Replacement"}})
    assert refused.status_code == 422
    assert refused.json()["detail"] == [
        {
            "loc": ["time_zone"],
            "msg": "Confirm that recalculation removes manual stay and stage corrections.",
        }
    ]
    assert editor_client.get(path).json() == saved


def test_confirmed_ongoing_calendar_reset_rebuilds_stays_from_retained_fixes(
    editor_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from sqlalchemy import func, select

    from knut_vandrar_backend.hikes import editing
    from knut_vandrar_backend.models.hike import HikeTranslation
    from knut_vandrar_backend.models.overnight import OvernightStay
    from knut_vandrar_backend.models.tracking import GarminPoint
    from knut_vandrar_backend.overnights import service
    from tests.helpers import _db_session

    camp = datetime(2026, 9, 17, 18, tzinfo=UTC)
    departure = datetime(2026, 9, 18, 7, tzinfo=UTC)
    clock = departure + timedelta(minutes=10)

    class Clock(datetime):
        @classmethod
        def now(cls, tz: tzinfo | None = None) -> "Clock":
            return cls.fromtimestamp(clock.timestamp(), tz)

    monkeypatch.setattr(editing, "datetime", Clock)
    monkeypatch.setattr(service, "check_location", lambda *_: "land")
    monkeypatch.setattr(service, "resolve_accommodation", lambda *_: None)
    old_id = uuid4()
    with _db_session(editor_client) as db, db.begin():
        hike = Hike(
            status=HikeStatus.ONGOING,
            provisional=True,
            published=True,
            tracking_start_at=camp,
            time_zone="Europe/Stockholm",
        )
        for locale in ("cs", "en", "sv"):
            hike.translations.append(
                HikeTranslation(locale_code=locale, title="Walk", slug="walk", summary_markdown="")
            )
        db.add(hike)
        db.flush()
        key = hike.id
        db.add(
            OvernightStay(
                id=old_id,
                hike_id=key,
                latitude=59,
                longitude=15,
                name="Old correction",
                accommodation_type="tent",
                overnight_dates=["2026-09-17"],
                manual=True,
                location_status="land",
            )
        )
        for index, (at, lon) in enumerate(((camp, 15), (departure, 15.01))):
            db.add(
                GarminPoint(
                    hike_id=key,
                    source_id=str(index),
                    recorded_at=at,
                    retrieved_at=at,
                    data={"valid": True, "coordinates": [lon, 59]},
                )
            )

    path = f"/api/hikes/{key}"
    patch = {
        "context": {"published": True, "status": "ongoing"},
        "changes": [
            {"path": ["time_zone"], "before": "Europe/Stockholm", "value": "Europe/Helsinki"}
        ],
    }
    assert editor_client.patch(path, json=patch).status_code == 422
    assert editor_client.get(path + "/overnight-stays").json()[0]["id"] == str(old_id)
    changed = editor_client.patch(path, json={**patch, "confirm_calendar_reset": True})
    assert changed.is_success, changed.text
    (rebuilt,) = editor_client.get(path + "/overnight-stays").json()
    assert rebuilt["id"] != str(old_id) and rebuilt["overnight_dates"] == ["2026-09-17"]
    with _db_session(editor_client) as db:
        assert db.scalar(select(func.count()).select_from(GarminPoint)) == 2


def test_endpoint_name_automation_updates_on_a_manual_pin_edit(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from knut_vandrar_backend.hikes import reconcile

    def lookup(longitude: float, latitude: float, _: datetime) -> dict[str, str] | None:
        if (longitude, latitude) == (15.25, 59.25):
            return {"name": "New start"}

        return None

    monkeypatch.setattr(reconcile, "nearby_place", lookup)
    created = editor_client.post(
        "/api/hike-imports",
        json={"request_id": str(uuid4()), "location_id": location(editor_client)},
    )
    assert created.is_success, created.text
    path = f"/api/hikes/{created.json()['id']}"
    updated = editor_client.patch(
        path,
        json={
            "context": {"published": False, "status": "planned"},
            "changes": [
                {"path": ["start_latitude"], "before": None, "value": 59.25},
                {"path": ["start_longitude"], "before": None, "value": 15.25},
            ],
        },
    )
    assert updated.is_success, updated.text
    assert updated.json()["start_point"] == "New start"
    assert updated.json()["automation"]["start_name"]["source"] == "reverse_geocoding"
    assert updated.json()["automation"]["start_coordinates"]["enabled"] is False


def test_replacing_recording_never_counts_one_night_in_two_stays(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from knut_vandrar_backend.overnights import retrospective, service
    from knut_vandrar_backend.overnights.poi import DEFAULT

    monkeypatch.setattr(retrospective, "check_location", lambda *_: "land")
    monkeypatch.setattr(service, "resolve_accommodation", lambda *_: DEFAULT)
    split = b"""<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1"><trk><trkseg>
    <trkpt lat="59" lon="15"><time>2026-06-01T18:00:00Z</time></trkpt>
    <trkpt lat="59" lon="15"><time>2026-06-02T06:00:00Z</time></trkpt>
    <trkpt lat="59.05" lon="15"><time>2026-06-02T17:00:00Z</time></trkpt>
    <trkpt lat="59.05" lon="15"><time>2026-06-03T06:00:00Z</time></trkpt>
    <trkpt lat="59.1" lon="15"><time>2026-06-03T08:00:00Z</time></trkpt>
    </trkseg></trk></gpx>"""
    created = editor_client.post(
        "/api/hike-imports",
        json={
            "request_id": str(uuid4()),
            "location_id": location(editor_client),
            "status": "completed",
            "recorded": file(split),
        },
    )
    assert created.is_success, created.text
    identifier = created.json()["id"]
    path = f"/api/hikes/{identifier}"
    stays = path + "/overnight-stays"
    before = {stay["id"]: stay["overnight_dates"] for stay in editor_client.get(stays).json()}
    assert sorted(before.values()) == [["2026-06-01"], ["2026-06-02"]]
    result = editor_client.put(
        f"/api/hike-imports/{identifier}/datasets/recorded",
        json={
            "request_id": str(uuid4()),
            "expected": editor_client.get(path).json()["publication_revision"],
            "file": file(split.replace(b'lat="59.05"', b'lat="59"')),
        },
    )
    assert result.is_success, result.text
    assert {
        stay["id"]: stay["overnight_dates"] for stay in editor_client.get(stays).json()
    } == before
    assert editor_client.get(path).json()["overnights"] == [
        {"accommodation_type": "tent", "night_count": 2}
    ]


def test_full_reverse_itinerary_exposes_official_stage_numbers(editor_client: TestClient) -> None:
    place = location(editor_client)
    created = editor_client.post(
        "/api/track-collections",
        json={"location_id": place, "orientation": "preserve", "file": file()},
    )
    assert created.is_success, created.text
    template_id = created.json()["id"]
    template_path = f"/api/track-collections/{template_id}"
    expanded = editor_client.post(
        template_path + "/stages",
        json=file(GPX.replace(b'lat="59.01"', b'lat="59.02"'), "second.gpx"),
    )
    assert expanded.is_success, expanded.text
    first, last = expanded.json()["stages"]
    metadata = editor_client.patch(
        template_path,
        json={
            "changes": [
                {"path": ["stages", stage["id"], "stage"], "before": None, "value": number}
                for stage, number in ((first, "17"), (last, "4"))
            ]
        },
    )
    assert metadata.is_success, metadata.text
    hike = editor_client.post(
        "/api/hike-imports",
        json={
            "request_id": str(uuid4()),
            "location_id": place,
            "template": {"mode": "existing", "template_id": template_id, "direction": "backward"},
        },
    )
    assert hike.is_success, hike.text
    details = editor_client.get(f"/api/hikes/{hike.json()['id']}").json()
    assert details["start_stage"] is None
    assert details["end_stage"] is None
    assert (details["first_stage_number"], details["last_stage_number"]) == ("4", "17")
    assert "overnight_register" not in details["automation"]


def test_terminal_transition_validates_the_boundary_it_prefills(
    editor_client: TestClient, mapshare_ready: None
) -> None:
    hike_id, _, _ = publishable_plan(editor_client)
    path = f"/api/hikes/{hike_id}"
    future = datetime.now(UTC) + timedelta(days=1)
    planned = editor_client.patch(
        path,
        json={
            "context": {"published": True, "status": "planned"},
            "confirm_calendar_reset": True,
            "changes": [
                {"path": ["tracking_start_at"], "before": None, "value": future.isoformat()}
            ],
        },
    )
    assert planned.is_success, planned.text
    started = editor_client.post(f"/api/admin/field/{hike_id}/start", json={})
    assert started.status_code == 204, started.text
    completed = editor_client.patch(
        path,
        json={
            "context": {"published": True, "status": "ongoing"},
            "changes": [
                {"path": ["status"], "before": "ongoing", "value": "completed"},
                {"path": ["actual_start_at"], "before": None, "value": "2026-06-01T08:00:00Z"},
                {"path": ["actual_end_at"], "before": None, "value": "2026-06-02T09:00:00Z"},
            ],
        },
    )
    assert completed.status_code == 422, completed.text
    assert completed.json()["detail"][0]["loc"] == ["tracking_end_at"]
    saved = editor_client.get(path).json()
    assert saved["status"] == "ongoing" and saved["tracking_end_at"] is None
    finished = editor_client.post(f"/api/admin/field/{hike_id}/finish", json={"status": "aborted"})
    assert finished.status_code == 422 and "full hike editor" in finished.text


def test_poll_without_geocoding_retains_the_candidate_at_the_same_pin(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from knut_vandrar_backend.hikes import reconcile
    from tests.helpers import _db_session

    monkeypatch.setattr(reconcile, "nearby_place", lambda *_: {"name": "Trailhead"})
    created = editor_client.post(
        "/api/hike-imports",
        json={
            "request_id": str(uuid4()),
            "location_id": location(editor_client),
            "status": "completed",
            "recorded": file(),
        },
    )
    assert created.is_success, created.text
    key = UUID(created.json()["id"])
    path = f"/api/hikes/{key}"
    assert (
        editor_client.get(path).json()["automation"]["start_name"]["source"] == "reverse_geocoding"
    )
    with _db_session(editor_client) as db, db.begin():
        hike = db.get_one(Hike, key)
        reconcile.reconcile_route_names(hike, None, datetime.now(UTC), resolve_place=False)

    assert (
        editor_client.get(path).json()["automation"]["start_name"]["source"] == "reverse_geocoding"
    )
    with _db_session(editor_client) as db, db.begin():
        hike = db.get_one(Hike, key)
        hike.start_latitude = hike.start_longitude = None
        reconcile.reconcile_route_names(hike, None, datetime.now(UTC), resolve_place=False)

    retained = editor_client.get(path).json()
    assert retained["start_point"] == "Trailhead"
    assert retained["automation"]["start_name"]["source"] is None


def test_endpoint_wands_offer_geocoding_below_the_template_names(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from knut_vandrar_backend.hikes import reconcile

    monkeypatch.setattr(reconcile, "nearby_place", lambda *_: {"name": "Mapped place"})
    identifier, _, _ = publishable_plan(editor_client)
    path = f"/api/hikes/{identifier}"
    for field, planned in (("start", "East"), ("end", "West")):
        group = f"{field}_name"
        endpoint = f"{field}_point"
        current = editor_client.get(path).json()
        assert current[endpoint] == planned, current
        assert current["automation"][group]["alternatives"] == {
            "planned": [planned],
            "reverse_geocoding": ["Mapped place"],
        }
        protected = editor_client.put(
            path + f"/automation/{group}", json={"source": "reverse_geocoding"}
        )
        assert protected.is_success, protected.text
        assert protected.json()[endpoint] == "Mapped place"
        assert not protected.json()["automation"][group]["enabled"]
        enabled = editor_client.put(path + f"/automation/{group}", json={"enabled": True})
        assert enabled.is_success, enabled.text
        assert enabled.json()[endpoint] == planned


def test_conflicting_recorded_end_is_inspectable_without_replacing_manual_dates(
    editor_client: TestClient,
) -> None:
    created = editor_client.post(
        "/api/hike-imports",
        json={
            "request_id": str(uuid4()),
            "location_id": location(editor_client),
            "status": "completed",
            "recorded": file(),
        },
    )
    assert created.is_success, created.text
    path = f"/api/hikes/{created.json()['id']}"
    original = editor_client.get(path).json()
    fixed = editor_client.patch(
        path,
        json={
            "context": {"published": False, "status": "completed"},
            "changes": [
                {"path": [field], "before": original[field], "value": value}
                for field, value in (
                    ("actual_start_at", "2026-06-01T10:00:00Z"),
                    ("actual_end_at", "2026-06-01T11:00:00Z"),
                )
            ],
        },
    )
    assert fixed.is_success, fixed.text
    wand = path + "/automation/actual_end"
    enabled = editor_client.put(wand, json={"enabled": True})
    assert enabled.is_success, enabled.text
    assert enabled.json()["actual_end_at"] == "2026-06-01T11:00:00Z"
    assert enabled.json()["automation"]["actual_end"]["source"] is None
    assert enabled.json()["automation"]["actual_end"]["alternatives"] == {
        "recorded": ["2026-06-01T09:00:00+00:00"]
    }
    rejected = editor_client.put(wand, json={"source": "recorded"})
    assert rejected.status_code == 422, rejected.text
    assert editor_client.get(path).json()["actual_end_at"] == "2026-06-01T11:00:00Z"


def test_slug_history_only_reserves_public_localized_urls(
    reader_client: TestClient, editor_client: TestClient
) -> None:
    from sqlalchemy import select

    from knut_vandrar_backend.models.hike import HikeSlugAlias
    from tests.helpers import _db_session, _save_translation

    hike_id, _, _ = publishable_plan(editor_client, publish=False)
    editor = f"/api/hikes/{hike_id}"
    publication = f"/api/hike-imports/{hike_id}"

    def rename_source(value: str, target: str = editor) -> str:
        saved = editor_client.get(target + "?locale=cs").json()
        changed = editor_client.patch(
            target,
            json={
                "context": {"published": saved["published"], "status": saved["status"]},
                "changes": [
                    {
                        "path": ["source", "title"],
                        "before": saved["translation"]["title"],
                        "value": value,
                    }
                ],
            },
        )
        assert changed.is_success, changed.text

        return str(changed.json()["translation"]["slug"])

    def rename_swedish(value: str | None) -> None:
        response = _save_translation(
            editor_client, "hike", "title", hike_id, "sv", value, confirm=value is None
        )
        assert response.is_success, response.text

    def aliases() -> set[tuple[str, str]]:
        with _db_session(editor_client) as db:
            return {
                (locale, slug)
                for locale, slug in db.execute(
                    select(HikeSlugAlias.locale_code, HikeSlugAlias.slug).where(
                        HikeSlugAlias.hike_id == UUID(hike_id)
                    )
                )
            }

    def public_url(locale: str, slug: str, canonical: str | None = None) -> None:
        response = reader_client.get(f"/api/hikes/{locale}/{slug}", follow_redirects=False)
        if canonical is None:
            assert response.status_code == 404
        elif canonical == slug:
            assert response.is_success, response.text
        else:
            assert response.status_code == 308, response.text
            assert response.headers["location"].endswith(f"/{locale}/{canonical}")

    other = editor_client.post(
        "/api/hike-imports",
        json={
            "request_id": str(uuid4()),
            "location_id": editor_client.get(editor).json()["location"]["id"],
        },
    )
    assert other.is_success, other.text
    other_path = f"/api/hikes/{other.json()['id']}"
    assert rename_source("Working title") == "working-title"
    assert rename_source("Working title", other_path) == "working-title-2"
    rename_swedish("Arbetsnamn")
    assert rename_source("First public hike") == "first-public-hike"
    rename_swedish("Första publika vandring")
    assert aliases() == set()
    rename_source("Another draft title", other_path)
    assert rename_source("Working title", other_path) == "working-title"
    assert editor_client.post(publication + "/publish").is_success
    assert aliases() == set()
    public_url("cs", "first-public-hike", "first-public-hike")
    public_url("sv", "forsta-publika-vandring", "forsta-publika-vandring")
    public_url("sv", "arbetsnamn")

    assert rename_source("Renamed public hike") == "renamed-public-hike"
    rename_swedish("Nytt publikt namn")
    assert aliases() == {("cs", "first-public-hike"), ("sv", "forsta-publika-vandring")}
    public_url("cs", "first-public-hike", "renamed-public-hike")
    public_url("sv", "forsta-publika-vandring", "nytt-publikt-namn")
    rejected = _save_translation(editor_client, "hike", "title", hike_id, "sv", None, confirm=True)
    assert rejected.status_code == 422
    public_url("sv", "nytt-publikt-namn", "nytt-publikt-namn")
    public_url("cs", "first-public-hike", "renamed-public-hike")
    rename_swedish("Helgens vandring")
    public_url("sv", "nytt-publikt-namn", "helgens-vandring")
    assert editor_client.post(publication + "/unpublish").is_success
    assert editor_client.post(publication + "/unpublish").is_success
    for title in ["Hidden one", "Hidden two", "Republished hike"]:
        rename_source(title)

    rename_swedish("Dolt namn")
    rename_swedish("Återpublicerad vandring")
    protected = {
        ("en", "test-route"),
        ("cs", "first-public-hike"),
        ("cs", "renamed-public-hike"),
        ("sv", "forsta-publika-vandring"),
        ("sv", "nytt-publikt-namn"),
        ("sv", "helgens-vandring"),
    }
    assert aliases() == protected
    assert rename_source("Renamed public hike", other_path) == "renamed-public-hike-2"
    public_url("cs", "first-public-hike")
    assert editor_client.post(publication + "/publish").is_success
    assert aliases() == protected
    for old in ("first-public-hike", "renamed-public-hike"):
        public_url("cs", old, "republished-hike")

    for old in ("forsta-publika-vandring", "nytt-publikt-namn", "helgens-vandring"):
        public_url("sv", old, "aterpublicerad-vandring")

    public_url("en", "test-route", "test-route")
    public_url("cs", "test-route")
    public_url("cs", "hidden-one")
    public_url("cs", "hidden-two")
    public_url("sv", "dolt-namn")
