"""Section-scoped automation changes use one transactional acknowledgement."""

from datetime import datetime
from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from knut_vandrar_backend.api import overnights, tracking
from knut_vandrar_backend.hikes.publication import PublicationError
from knut_vandrar_backend.main import app
from knut_vandrar_backend.models.stage import StageCompletion
from knut_vandrar_backend.overnights import retrospective, service
from knut_vandrar_backend.overnights.poi import DEFAULT
from tests.test_hike_imports import draft
from tests.test_kv55_automation import overnight_recording, replace_recording
from tests.test_kv55_domain import GPX, file, location


def deny_publication(*_: object) -> None:
    raise PublicationError([{"loc": ["publication"], "msg": "Audit fixture rejects this write."}])


def observed_values(rows: list[dict[str, object]]) -> list[tuple[object, ...]]:
    return [(r["track_id"], r["status"], r["completion_date"], r["completion_at"]) for r in rows]


def test_stage_wands_protect_reactivate_retain_and_roll_back(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    place = location(editor_client)
    template = editor_client.post(
        "/api/track-collections",
        json={"location_id": place, "orientation": "preserve", "file": file()},
    ).json()
    path = f"/api/track-collections/{template['id']}"
    updated = editor_client.post(
        path + "/stages", json=file(GPX.replace(b'lat="59.01"', b'lat="59.02"'))
    )
    assert updated.is_success, updated.text
    created = draft(
        editor_client,
        place,
        status="aborted",
        template={"mode": "existing", "template_id": template["id"], "direction": "forward"},
    )
    hike_path = f"/api/hikes/{created['id']}"
    path = hike_path + "/stages"
    first, second = editor_client.get(path).json()
    stamp = "2026-06-02T10:00:00Z"
    available = datetime.fromisoformat("2026-06-03T11:00:00+00:00")
    with app.state.testing_session_local.begin() as db:
        db.add(
            StageCompletion(
                hike_id=UUID(created["id"]),
                track_id=UUID(first["track_id"]),
                automatic_at=available,
                recorded_crossing_at=available,
            )
        )
    for stage in (first, second):
        result = editor_client.put(
            f"{path}/{stage['track_id']}", json={"status": "completed", "completion_at": stamp}
        )
        assert result.is_success, result.text
    initial = editor_client.get(path).json()
    non_stage = editor_client.get(hike_path).json()["automation"]

    with monkeypatch.context() as rollback:
        rollback.setattr(tracking, "validate_final_publication", deny_publication)
        assert editor_client.put(path + "/automation", json={"enabled": True}).status_code == 422
    assert editor_client.get(path).json() == initial

    request = {
        "enabled": True,
        "expected": {stage["track_id"]: stage["override"] for stage in initial},
    }
    preview = editor_client.post(path + "/automation/preview", json=request)
    assert preview.is_success, preview.text
    assert preview.json()[0]["completion_at"] == "2026-06-03T11:00:00Z"
    assert editor_client.get(path).json() == initial
    stale = editor_client.put(path + "/automation", json={**request, "expected": {}})
    assert stale.status_code == 412
    response = editor_client.put(path + "/automation", json=request)
    assert response.is_success, response.text
    enabled = response.json()
    assert [row["override"]["status"] for row in enabled] == [None, None]
    assert enabled[0]["completion_at"] == "2026-06-03T11:00:00Z"
    assert enabled[1]["completion_at"] == stamp
    assert enabled[1]["automatic_source"] is None
    assert editor_client.get(path).json() == enabled
    protected = editor_client.put(path + "/automation", json={"enabled": False})
    assert protected.is_success
    assert observed_values(protected.json()) == observed_values(enabled)
    assert [row["override"]["status"] for row in protected.json()] == ["completed", "completed"]
    individual = editor_client.put(f"{path}/{second['track_id']}", json={"status": None})
    assert individual.is_success
    assert individual.json()["override"]["status"] is None
    assert individual.json()["completion_at"] == stamp
    assert editor_client.get(hike_path).json()["automation"] == non_stage


def test_overnight_wands_add_missing_stays_protect_and_roll_back(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    for module in (service, retrospective):
        monkeypatch.setattr(module, "check_location", lambda *_: "land")
    monkeypatch.setattr(service, "resolve_accommodation", lambda *_: DEFAULT)
    created = draft(editor_client, location(editor_client), status="completed")
    hike_path = f"/api/hikes/{created['id']}"
    path = hike_path + "/overnight-stays"
    assert editor_client.put(path + "/automation", json={"enabled": False}).is_success
    replace_recording(editor_client, hike_path, overnight_recording())
    assert editor_client.get(path + "/review").json() == []
    previous = editor_client.get(hike_path).json()["automation"]
    with monkeypatch.context() as rollback:
        rollback.setattr(overnights, "validate_final_publication", deny_publication)
        assert editor_client.put(path + "/automation", json={"enabled": True}).status_code == 422
    assert editor_client.get(path + "/review").json() == []
    assert editor_client.get(hike_path).json()["automation"] == previous

    revision = editor_client.get(hike_path).json()["publication_revision"]
    request = {"enabled": True, "expected_revision": revision, "expected_stays": []}
    preview = editor_client.post(path + "/automation/preview", json=request)
    assert preview.is_success, preview.text
    assert preview.json()["stays"]
    assert editor_client.get(path + "/review").json() == []
    assert editor_client.get(hike_path).json()["automation"] == previous
    with monkeypatch.context() as rollback:
        rollback.setattr(overnights, "validate_final_publication", deny_publication)
        assert editor_client.patch(path + "/automation", json=request).status_code == 422
    assert editor_client.get(path + "/review").json() == []
    response = editor_client.patch(path + "/automation", json=request)
    assert response.is_success, response.text
    automatic = response.json()
    assert automatic["overnight_register"]["enabled"] is True
    assert automatic["stays"]
    assert all(
        group["enabled"] for stay in automatic["stays"] for group in stay["automation"].values()
    )
    protected = editor_client.put(path + "/automation", json={"enabled": False}).json()
    assert protected["overnight_register"]["enabled"] is False
    assert all(
        not group["enabled"] for stay in protected["stays"] for group in stay["automation"].values()
    )
    values = ("id", "overnight_dates", "latitude", "longitude", "arrival_at", "departure_at")
    expected = [tuple(stay[key] for key in values) for stay in automatic["stays"]]
    assert [tuple(stay[key] for key in values) for stay in protected["stays"]] == expected
    replace_recording(editor_client, hike_path, None)
    comparison = editor_client.get(hike_path).json()["automation"]
    response = editor_client.put(path + "/automation", json={"enabled": True})
    assert response.is_success, response.text
    assert [tuple(stay[key] for key in values) for stay in response.json()["stays"]] == expected
    final = editor_client.get(hike_path).json()["automation"]
    assert {k: v for k, v in final.items() if k != "overnight_register"} == {
        k: v for k, v in comparison.items() if k != "overnight_register"
    }
