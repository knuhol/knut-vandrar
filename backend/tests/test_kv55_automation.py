"""Cross-source automation contracts at the editor's API entry points."""

from datetime import UTC, datetime, timedelta
from typing import Any, cast
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient

from knut_vandrar_backend.models.enums import AccommodationType
from knut_vandrar_backend.models.overnight import OvernightLookup, OvernightStay
from knut_vandrar_backend.overnights import retrospective, service
from knut_vandrar_backend.overnights.poi import DEFAULT, AccommodationMatch
from tests.helpers import _db_session
from tests.test_garmin_tracking import _fix, _kml
from tests.test_hike_imports import IMPORTS, TEMPLATES, UNTIMED, draft
from tests.test_kv55_domain import GPX, file, location


def read(client: TestClient, path: str) -> dict[str, Any]:
    result = client.get(path)
    assert result.is_success, result.text

    return cast(dict[str, Any], result.json())


def patch_fields(client: TestClient, path: str, **fields: object) -> dict[str, Any]:
    before = read(client, path)
    result = client.patch(
        path,
        json={
            "context": {key: before[key] for key in ("published", "status")},
            "changes": [
                {"path": [key], "before": before[key], "value": value}
                for key, value in fields.items()
            ],
        },
    )
    assert result.is_success, result.text

    return cast(dict[str, Any], result.json())


def choose(client: TestClient, path: str, group: str, **choice: object) -> dict[str, Any]:
    result = client.put(path + f"/automation/{group}", json=choice)
    assert result.is_success, result.text

    return cast(dict[str, Any], result.json())


def replace_recording(client: TestClient, path: str, content: bytes | None) -> None:
    upload = None
    if content:
        upload = file(content)

    result = client.put(
        f"{IMPORTS}/{path.split('/')[-1]}/datasets/recorded",
        json={
            "request_id": str(uuid4()),
            "expected": read(client, path)["publication_revision"],
            "file": upload,
        },
    )
    assert result.is_success, result.text


def test_aborted_stop_and_intended_end_own_separate_sources(editor_client: TestClient) -> None:
    place = location(editor_client)
    kml = file(_kml(_fix(0, 15.1, lat=59.1), _fix(60, 15.2, lat=59.2)), "track.kml")
    created = draft(editor_client, place, status="aborted", recorded=file(), mapshare=kml)
    path = f"/api/hikes/{created['id']}"
    hike = read(editor_client, path)
    assert (hike["end_latitude"], hike["end_longitude"]) == (None, None)
    assert hike["automation"]["end_coordinates"]["potential_sources"] == ["planned"]
    assert hike["automation"]["end_coordinates"]["alternatives"] == {}
    assert hike["automation"]["stopping_coordinates"]["alternatives"] == {
        "recorded": [59.01, 15],
        "mapshare": [59.2, 15.2],
    }
    rejected = editor_client.put(path + "/automation/end_coordinates", json={"source": "recorded"})
    assert rejected.status_code == 422, rejected.text

    override = choose(editor_client, path, "stopping_coordinates", source="mapshare")
    assert (override["stop_latitude"], override["stop_longitude"]) == (59.2, 15.2)
    blank = patch_fields(editor_client, path, stop_latitude=None, stop_longitude=None)
    assert blank["automation"]["stopping_coordinates"]["enabled"] is False
    intended = patch_fields(editor_client, path, end_latitude=59.3, end_longitude=15.3)
    assert intended["automation"]["end_coordinates"]["source"] == "manual"
    retained = choose(editor_client, path, "end_coordinates", enabled=True)
    assert (retained["end_latitude"], retained["end_longitude"]) == (59.3, 15.3)
    assert retained["automation"]["end_coordinates"]["source"] is None

    template = editor_client.post(
        TEMPLATES, json={"location_id": place, "orientation": "preserve", "file": file()}
    ).json()
    planned = patch_fields(
        editor_client, path, track_collection_id=template["id"], route_direction="backward"
    )
    assert planned["automation"]["end_coordinates"]["alternatives"] == {"planned": [59, 15]}
    assert (planned["end_latitude"], planned["end_longitude"]) == (59, 15)
    assert (planned["stop_latitude"], planned["stop_longitude"]) == (None, None)
    stopped = choose(editor_client, path, "stopping_coordinates", enabled=True)
    assert (stopped["stop_latitude"], stopped["stop_longitude"]) == (59.01, 15)
    replace_recording(editor_client, path, None)
    kml_removed = editor_client.put(
        f"{IMPORTS}/{created['id']}/datasets/mapshare",
        json={
            "request_id": str(uuid4()),
            "expected": read(editor_client, path)["publication_revision"],
            "file": None,
        },
    )
    assert kml_removed.is_success, kml_removed.text
    last_stop = read(editor_client, path)
    assert (last_stop["stop_latitude"], last_stop["stop_longitude"]) == (59.2, 15.2)
    assert last_stop["automation"]["stopping_coordinates"]["source"] is None
    assert last_stop["automation"]["stopping_coordinates"]["alternatives"] == {}
    assert last_stop["automation"]["end_coordinates"]["source"] == "planned"

    replace_recording(editor_client, path, GPX)
    completed = patch_fields(editor_client, path, status="completed")
    assert completed["automation"]["end_coordinates"]["source"] == "recorded"
    assert (completed["end_latitude"], completed["end_longitude"]) == (59.01, 15)


def test_metrics_select_the_best_available_evidence_per_field(editor_client: TestClient) -> None:
    place = location(editor_client)
    template = editor_client.post(
        TEMPLATES, json={"location_id": place, "orientation": "preserve", "file": file()}
    ).json()
    recording = UNTIMED.replace(b'lat="59.01"', b'lat="59.02"')
    kml = file(_kml(_fix(0, 15), _fix(30, 15.03)).replace(b"102 m", b"12 m", 1), "track.kml")
    hike = draft(
        editor_client,
        place,
        status="completed",
        recorded=file(recording),
        mapshare=kml,
        template={"mode": "existing", "template_id": template["id"], "direction": "forward"},
    )
    path = f"/api/hikes/{hike['id']}"
    state = read(editor_client, path)
    distance = state["automation"]["distance"]
    ascent = state["automation"]["ascent"]
    assert distance["source"] == "recorded"
    assert list(distance["alternatives"]) == ["recorded", "planned", "mapshare"]
    assert distance["alternatives"]["recorded"][0] > distance["alternatives"]["planned"][0]
    assert ascent["source"] == "planned"
    assert ascent["alternatives"] == {"planned": [10], "mapshare": [90]}

    protected = choose(editor_client, path, "distance", source="mapshare")
    assert protected["distance_km"] == distance["alternatives"]["mapshare"][0]
    replace_recording(editor_client, path, None)
    assert read(editor_client, path)["distance_km"] == protected["distance_km"]
    enabled = choose(editor_client, path, "distance", enabled=True)
    assert enabled["automation"]["distance"]["source"] == "planned"
    assert enabled["distance_km"] == distance["alternatives"]["planned"][0]

    low = draft(editor_client, place, status="completed", recorded=file(recording), mapshare=kml)
    state = read(editor_client, f"/api/hikes/{low['id']}")
    assert state["automation"]["ascent"]["source"] == "mapshare"
    assert state["ascent_m"] == 90
    low_path = f"/api/hikes/{low['id']}"
    replace_recording(editor_client, low_path, None)
    low_after_removal = read(editor_client, low_path)
    assert low_after_removal["automation"]["distance"]["source"] == "mapshare"
    assert low_after_removal["distance_km"] == distance["alternatives"]["mapshare"][0]


def test_actual_start_protection_and_route_coordinate_alternatives(
    editor_client: TestClient,
) -> None:
    place = location(editor_client)
    kml = file(_kml(_fix(0, 15.1, lat=59.1), _fix(60, 15.2, lat=59.2)), "track.kml")
    recorded = GPX.replace(b"<time>2026-06-01T09:00:00Z</time>", b"")
    created = draft(editor_client, place, status="completed", recorded=file(recorded), mapshare=kml)
    path = f"/api/hikes/{created['id']}"
    state = read(editor_client, path)
    assert state["actual_start_at"] == "2026-06-01T08:00:00Z"
    assert state["automation"]["actual_start"]["source"] == "recorded"
    assert state["automation"]["actual_end"]["source"] == "mapshare"
    assert state["automation"]["start_coordinates"]["alternatives"] == {
        "recorded": [59, 15],
        "mapshare": [59.1, 15.1],
    }
    assert (
        choose(editor_client, path, "start_coordinates", source="mapshare")["start_latitude"]
        == 59.1
    )
    blank = patch_fields(editor_client, path, actual_start_at=None)
    assert blank["automation"]["actual_start"]["source"] == "manual"
    replace_recording(editor_client, path, GPX)
    assert read(editor_client, path)["actual_start_at"] is None
    assert (
        choose(editor_client, path, "actual_start", enabled=True)["actual_start_at"]
        == "2026-06-01T08:00:00Z"
    )
    assert choose(editor_client, path, "start_coordinates", enabled=True)["start_latitude"] == 59
    replace_recording(editor_client, path, None)
    state = read(editor_client, path)
    assert state["automation"]["actual_start"]["source"] == "mapshare"
    assert (state["start_latitude"], state["start_longitude"]) == (59.1, 15.1)


def overnight_recording() -> bytes:
    return b"""<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1"><trk><trkseg>
    <trkpt lat="59" lon="15"><time>2026-09-17T17:00:00Z</time></trkpt>
    <trkpt lat="59" lon="15"><time>2026-09-18T06:00:00Z</time></trkpt>
    <trkpt lat="59.03" lon="15"><time>2026-09-18T08:00:00Z</time></trkpt>
    <trkpt lat="59.03" lon="15"><time>2026-09-19T07:00:00Z</time></trkpt>
    <trkpt lat="59.1" lon="15"><time>2026-09-19T09:00:00Z</time></trkpt>
    </trkseg></trk></gpx>"""


def test_retrospective_lookup_failure_no_match_and_recovery_use_shared_cache(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    attempts: list[float] = []
    recovered = False

    def lookup(latitude: float, _longitude: float, _minute: int) -> AccommodationMatch | None:
        attempts.append(latitude)
        if latitude == 59:
            if recovered:
                return (AccommodationType.SHELTER, "Beaver shelter")

            return None

        return DEFAULT

    for module in (service, retrospective):
        monkeypatch.setattr(module, "check_location", lambda *_: "land")

    monkeypatch.setattr(service, "resolve_accommodation", lookup)
    created = draft(
        editor_client,
        location(editor_client),
        status="completed",
        recorded=file(overnight_recording()),
    )
    path = f"/api/hikes/{created['id']}/overnight-stays"
    result = editor_client.get(path + "/review")
    assert result.is_success, result.text
    failed, no_match = sorted(result.json(), key=lambda row: row["latitude"])
    assert [row["accommodation_type"] for row in (failed, no_match)] == ["tent", "tent"]
    assert sorted(attempts) == [59, 59.03]
    with _db_session(editor_client) as db, db.begin():
        for data, failed_lookup in ((failed, True), (no_match, False)):
            row = db.get_one(OvernightStay, UUID(data["id"]))
            assert row.enrichment_key is not None
            cache = db.get_one(OvernightLookup, row.enrichment_key)
            assert cache.failed == failed_lookup
            if failed_lookup:
                cache.checked_at = (
                    datetime.now(UTC) - service.ACCOMMODATION_LOOKUP_BACKOFF - timedelta(seconds=1)
                )

    from knut_vandrar_backend.hikes import reconcile

    def unexpected_hike_reconciliation(*args: object, **kwargs: object) -> None:
        pytest.fail("An accommodation choice started unrelated hike reconciliation.")

    monkeypatch.setattr(reconcile, "apply_crossings", unexpected_hike_reconciliation)
    monkeypatch.setattr(reconcile, "reconcile_route_names", unexpected_hike_reconciliation)
    recovered = True
    manual_blank = choose(editor_client, path + "/" + failed["id"], "accommodation", source="tent")
    assert manual_blank["name"] is None and manual_blank["accommodation_type"] == "tent"
    assert manual_blank["automation"]["accommodation"]["source"] == "manual"
    assert manual_blank["automation"]["accommodation"]["alternatives"]["osm"] == [
        "shelter",
        "Beaver shelter",
    ]
    restored = choose(editor_client, path + "/" + failed["id"], "accommodation", enabled=True)
    assert restored["automation"]["accommodation"]["source"] == "osm"
    assert restored["name"] == "Beaver shelter"
    assert sorted(attempts) == [59, 59, 59.03]

    with _db_session(editor_client) as db:
        row = db.get_one(OvernightStay, UUID(failed["id"]))
        assert row.enrichment_key is not None
        cache = db.get_one(OvernightLookup, row.enrichment_key)
        assert not cache.failed and cache.name == "Beaver shelter"


def test_ambiguous_stopping_stage_and_retained_scope_results(editor_client: TestClient) -> None:
    place = location(editor_client)
    first, second = UNTIMED, UNTIMED.replace(b'lat="59"', b'lat="59.02"')
    created = editor_client.post(
        TEMPLATES,
        json={
            "location_id": place,
            "name": "Crossing fixture",
            "orientation": "preserve",
            "file": file(first),
        },
    )
    assert created.is_success, created.text
    template_id = created.json()["id"]
    expanded = editor_client.post(
        f"{TEMPLATES}/{template_id}/stages", json=file(second, "second.gpx")
    )
    assert expanded.is_success, expanded.text
    stage_a, stage_b = [row["id"] for row in expanded.json()["stages"]]
    hike = draft(
        editor_client,
        place,
        status="aborted",
        recorded=file(first),
        template={"mode": "existing", "template_id": template_id, "direction": "forward"},
    )
    path = f"/api/hikes/{hike['id']}"
    state = read(editor_client, path)
    assert state["stop_stage"] == stage_a
    assert state["automation"]["stopping_stage"]["source"] == "first_pending"
    manual = patch_fields(editor_client, path, stop_stage=stage_b)
    assert manual["automation"]["stopping_stage"]["source"] == "manual"
    ambiguous = choose(editor_client, path, "stopping_stage", enabled=True)
    assert ambiguous["stop_stage"] == stage_b
    assert ambiguous["automation"]["stopping_stage"]["source"] is None
    moved = patch_fields(editor_client, path, stop_latitude=59.001, stop_longitude=15)
    assert moved["stop_stage"] == stage_a
    assert moved["automation"]["stopping_stage"]["source"] == "coordinate_match"
    patch_fields(editor_client, path, stop_stage=stage_b)
    for stage in (stage_a, stage_b):
        result = editor_client.put(
            path + f"/stages/{stage}", json={"status": "completed", "completion_date": "2026-09-17"}
        )
        assert result.is_success, result.text

    scoped = patch_fields(editor_client, path, start_stage=stage_b, end_stage=stage_b)
    assert scoped["stop_stage"] == stage_b
    assert scoped["automation"]["stopping_stage"]["source"] == "manual"
    (remaining,) = editor_client.get(path + "/stages").json()
    assert (
        remaining["track_id"] == stage_b
        and remaining["override"]["completion_date"] == "2026-09-17"
    )
    completed = patch_fields(editor_client, path, status="completed")
    assert completed["status"] == "completed"
    enabled = editor_client.put(path + f"/stages/{stage_b}", json={"completion_documented": False})
    assert enabled.is_success, enabled.text
    (remaining,) = editor_client.get(path + "/stages").json()
    assert remaining["status"] == "completed" and remaining["automatic_source"] is None
    assert "stage_status" not in remaining["automation"]
    assert remaining["completion_at"] is None and remaining["completion_date"] == "2026-09-17"


@pytest.mark.parametrize("initially_disabled", [(), ("arrival",), ("all",)])
def test_overnight_poi_save_returns_canonical_wands(
    editor_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    initially_disabled: tuple[str, ...],
) -> None:
    from knut_vandrar_backend.api import overnights
    from knut_vandrar_backend.overnights.poi import NearbyPoi

    created = draft(
        editor_client,
        location(editor_client),
        status="completed",
        recorded=file(overnight_recording()),
    )
    stays = f"/api/hikes/{created['id']}/overnight-stays"
    first, *_ = editor_client.get(stays + "/review").json()
    stay = f"{stays}/{first['id']}"
    if initially_disabled == ("all",):
        disabled = first["automation"]
    else:
        disabled = initially_disabled

    for key in disabled:
        choose(editor_client, stay, key, enabled=False)

    before = next(
        item for item in editor_client.get(stays + "/review").json() if item["id"] == first["id"]
    )
    monkeypatch.setattr(
        overnights,
        "nearby_pois",
        lambda lat, lon: [
            NearbyPoi(lat + 0.0001, lon, "Audit shelter", AccommodationType.SHELTER, 11)
        ],
    )
    (poi,) = editor_client.get(stay + "/nearby-pois").json()
    record = editor_client.patch(
        stay,
        json={
            "changes": [
                {"path": [key], "before": before[key], "value": poi[key]}
                for key in ("latitude", "longitude", "name", "accommodation_type")
            ]
        },
    )
    assert record.is_success, record.text
    saved = record.json()
    assert set(saved["automation"]) == set(before["automation"])
    for key in ("accommodation", "overnight_coordinates"):
        assert saved["automation"][key]["enabled"] is False
        assert saved["automation"][key]["source"] == "manual"

    for group, field in (
        ("overnight_dates", "overnight_dates"),
        ("arrival", "arrival_at"),
        ("departure", "departure_at"),
    ):
        assert saved["automation"][group] == before["automation"][group]
        assert saved[field] == before[field]

    reloaded = next(
        item for item in editor_client.get(stays + "/review").json() if item["id"] == first["id"]
    )
    assert reloaded == saved
    restored = choose(editor_client, stay, "overnight_coordinates", enabled=True)
    assert restored["automation"]["overnight_coordinates"]["source"] == "recorded"
    assert restored["latitude"] == before["latitude"]


def test_overlapping_stay_automation_reconciles_arrival_departure_and_dates(
    editor_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    for module in (service, retrospective):
        monkeypatch.setattr(module, "check_location", lambda *_: "land")

    monkeypatch.setattr(service, "resolve_accommodation", lambda *_: DEFAULT)
    tracker = file(
        _kml(
            _fix(420, 15.001),
            _fix(1180, 15.001),
            _fix(1320, 15.005, lat=59.03),
            _fix(2700, 15.005, lat=59.03),
            _fix(2820, 15.01, lat=59.1),
        ),
        "alternative.kml",
    )
    created = draft(
        editor_client,
        location(editor_client),
        status="completed",
        recorded=file(overnight_recording()),
        mapshare=tracker,
    )
    hike_path = f"/api/hikes/{created['id']}"
    stays_path = hike_path + "/overnight-stays"
    first, *_ = editor_client.get(stays_path + "/review").json()
    path = stays_path + "/" + first["id"]
    for group in ("arrival", "departure", "overnight_dates", "overnight_coordinates"):
        assert first["automation"][group]["source"] == "recorded"
        assert set(first["automation"][group]["alternatives"]) == {"recorded", "mapshare"}

    blank = editor_client.patch(
        path,
        json={
            "changes": [{"path": ["departure_at"], "before": first["departure_at"], "value": None}]
        },
    )
    assert blank.is_success, blank.text
    manual_arrival = choose(editor_client, path, "arrival", source="mapshare")
    assert manual_arrival["automation"]["arrival"]["source"] == "manual"
    assert manual_arrival["arrival_at"] != first["arrival_at"]
    assert choose(editor_client, path, "overnight_coordinates", source="mapshare")[
        "longitude"
    ] == pytest.approx(15.001)
    dates = choose(editor_client, path, "overnight_dates", source="mapshare")
    assert dates["automation"]["overnight_dates"]["source"] == "manual"
    assert dates["overnight_dates"] == first["overnight_dates"]
    enabled = choose(editor_client, path, "arrival", enabled=True)
    assert enabled["arrival_at"] == first["arrival_at"] and enabled["departure_at"] is None
    restored = choose(editor_client, path, "departure", enabled=True)
    assert restored["departure_at"] == first["departure_at"]
    assert (
        choose(editor_client, path, "overnight_dates", enabled=True)["automation"][
            "overnight_dates"
        ]["source"]
        == "recorded"
    )
    replace_recording(editor_client, hike_path, None)
    fallback = next(
        row for row in editor_client.get(stays_path + "/review").json() if row["id"] == first["id"]
    )
    assert fallback["automation"]["arrival"]["source"] == "mapshare"
    assert fallback["automation"]["departure"]["source"] == "mapshare"
    assert fallback["automation"]["overnight_coordinates"]["source"] == "manual"

    protected_dates = choose(editor_client, path, "overnight_dates", source="mapshare")
    assert protected_dates["overnight_dates"] == fallback["overnight_dates"]
    last_source = editor_client.put(
        f"{IMPORTS}/{created['id']}/datasets/mapshare",
        json={
            "request_id": str(uuid4()),
            "expected": read(editor_client, hike_path)["publication_revision"],
            "file": None,
        },
    )
    assert last_source.is_success, last_source.text
    retained = next(
        row for row in editor_client.get(stays_path + "/review").json() if row["id"] == first["id"]
    )
    assert retained["overnight_dates"] == protected_dates["overnight_dates"]
    assert (retained["latitude"], retained["longitude"]) == (
        fallback["latitude"],
        fallback["longitude"],
    )
    assert retained["arrival_at"] == fallback["arrival_at"]
    assert retained["departure_at"] == fallback["departure_at"]
    for group in ("overnight_dates", "overnight_coordinates"):
        assert retained["automation"][group]["source"] == "manual"
        assert retained["automation"][group]["alternatives"] == {}

    for group in ("arrival", "departure"):
        assert retained["automation"][group]["source"] is None
        assert retained["automation"][group]["alternatives"] == {}


def test_scoped_wand_preview_is_read_only_and_save_is_atomic(editor_client: TestClient) -> None:
    created = draft(editor_client, location(editor_client), status="completed", recorded=file())
    path = f"/api/hikes/{created['id']}"
    original = read(editor_client, path)
    assert original["automation"]["distance"]["source"] == "recorded"
    edit = {
        "expected": original["publication_revision"],
        "choices": {"distance": {"enabled": False}, "ascent": {"enabled": False}},
    }
    preview = editor_client.post(path + "/automation/preview", json=edit)
    assert preview.is_success, preview.text
    for group in ("distance", "ascent"):
        assert preview.json()["automation"][group]["source"] == "manual"
        assert read(editor_client, path)["automation"][group] == original["automation"][group]

    scope = {
        "context": {key: original[key] for key in ("published", "status")},
        "changes": [],
        "automation": edit,
    }
    stale = editor_client.patch(path, json={**scope, "automation": {**edit, "expected": "stale"}})
    assert stale.status_code == 412
    save = editor_client.patch(path, json=scope)
    assert save.is_success, save.text
    after = read(editor_client, path)
    assert after["automation"]["distance"]["source"] == "manual"
    assert after["automation"]["ascent"]["source"] == "manual"
    assert after["distance_km"] == original["distance_km"]
    assert after["ascent_m"] == original["ascent_m"]


def test_metric_wands_do_not_reconcile_calendar_and_reuse_unchanged_gpx(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from knut_vandrar_backend.hikes import reconcile
    from knut_vandrar_backend.tracking import recordings

    created = draft(editor_client, location(editor_client), status="completed", recorded=file())
    path = f"/api/hikes/{created['id']}"
    original = read(editor_client, path)
    original_reader = recordings.read_part
    filenames = []

    def read_part(name: str, data: bytes) -> recordings.RecordingPart:
        filenames.append(name)

        return original_reader(name, data)

    def rejected(*args: object, **kwargs: object) -> None:
        pytest.fail("A metric wand ran unrelated hike reconciliation")

    monkeypatch.setattr(recordings, "read_part", read_part)
    monkeypatch.setattr(reconcile, "apply_crossings", rejected)
    monkeypatch.setattr(reconcile, "reconcile_route_names", rejected)
    for enabled in (False, True, True):
        response = editor_client.post(
            path + "/automation/preview",
            json={
                "expected": original["publication_revision"],
                "choices": {"ascent": {"enabled": enabled}},
            },
        )
        assert response.is_success, response.text
        assert response.json()["values"] == {"ascent_m": original["ascent_m"]}
        assert set(response.json()["automation"]) == {"ascent"}

    assert filenames == []
    assert read(editor_client, path)["publication_revision"] == original["publication_revision"]


def test_recalculate_is_local_revision_guarded_and_preserves_protected_hike_fields(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from dataclasses import replace

    from knut_vandrar_backend.settings import settings
    from knut_vandrar_backend.tracking import replay

    created = draft(editor_client, location(editor_client), status="completed", recorded=file())
    path = f"/api/hikes/{created['id']}"
    original = patch_fields(editor_client, path, distance_km=42)
    query = {"expected": original["publication_revision"]}
    monkeypatch.setattr(replay, "settings", replace(settings, deployment_environment="prod"))
    assert editor_client.post(path + "/recalculate", params=query).status_code == 404
    monkeypatch.setattr(replay, "settings", replace(settings, deployment_environment="local"))
    assert (
        editor_client.post(path + "/recalculate", params={"expected": "stale"}).status_code == 412
    )
    result = editor_client.post(path + "/recalculate", params=query)
    assert result.is_success, result.text
    assert result.json()["distance_km"] == 42
    assert result.json()["automation"]["distance"]["source"] == "manual"
    assert result.json()["automation"]["ascent"] == original["automation"]["ascent"]
