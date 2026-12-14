"""Offset-bearing hike edits must preserve the same instants through both database engines."""

from datetime import datetime
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response

from knut_vandrar_backend.models.hike import Hike
from tests.helpers import _db_session
from tests.test_kv55_domain import location, publishable_plan


def patch_values(client: TestClient, hike_id: str, **values: str | float | None) -> Response:
    path = f"/api/hikes/{hike_id}"
    before = client.get(path).json()

    return client.patch(
        path,
        json={
            "context": {"published": before["published"], "status": before["status"]},
            "changes": [
                {"path": [field], "before": before[field], "value": value}
                for field, value in values.items()
            ],
        },
    )


@pytest.mark.parametrize("client_fixture", ["editor_client", "postgres_editor_client"])
def test_planned_offset_is_preserved_in_public_category_reads(
    client_fixture: str, request: pytest.FixtureRequest, reader_client: TestClient
) -> None:
    client = request.getfixturevalue(client_fixture)
    hike_id, _, _ = publishable_plan(client)
    start, end = "2026-06-01T01:30:00Z", "2026-06-01T02:15:00Z"
    result = patch_values(
        client,
        hike_id,
        planned_start_at="2026-06-01T03:30:00+02:00",
        planned_end_at="2026-06-01T04:15:00+02:00",
        time_zone="Europe/Stockholm",
        distance_km=10.0,
    )
    assert result.is_success, result.text
    assert (result.json()["planned_start_at"], result.json()["planned_end_at"]) == (start, end)
    with _db_session(client) as db:
        hike = db.get(Hike, UUID(hike_id))
        assert hike and hike.planned_start_at == datetime.fromisoformat(start)
        assert hike.planned_end_at == datetime.fromisoformat(end)

    # The same instants represented on the previous calendar date remain a no-op.
    equivalent = patch_values(
        client,
        hike_id,
        planned_start_at="2026-05-31T21:30:00-04:00",
        planned_end_at="2026-05-31T22:15:00-04:00",
    )
    assert equivalent.is_success, equivalent.text
    assert equivalent.json()["publication_revision"] == result.json()["publication_revision"]
    for locale in ("en", "sv", "cs"):
        compact = reader_client.get("/api/hikes/collection", params={"locale": locale}).json()
        assert [
            (row["id"], row["start_at"], row["end_at"], row["category"]) for row in compact
        ] == [(hike_id, start, end, "multi_day")]
        for category, expected in [("multi_day", [hike_id]), ("day", [])]:
            page = reader_client.get(
                "/api/hikes", params={"locale": locale, "category": category}
            ).json()
            assert [row["id"] for row in page["items"]] == expected
            assert page["total"] == len(expected)


@pytest.mark.parametrize("client_fixture", ["editor_client", "postgres_editor_client"])
def test_actual_clocks_retain_negative_offsets_precision_and_null(
    client_fixture: str, request: pytest.FixtureRequest
) -> None:
    client = request.getfixturevalue(client_fixture)
    created = client.post(
        "/api/hike-imports",
        json={"request_id": str(uuid4()), "location_id": location(client), "status": "completed"},
    )
    assert created.is_success, created.text
    hike_id = created.json()["id"]
    result = patch_values(
        client,
        hike_id,
        actual_start_at="2026-05-31T21:30:00.123456-04:00",
        actual_end_at="2026-05-31T22:15:00.123456-04:00",
        distance_km=10.0,
    )
    assert result.is_success, result.text
    start, end = "2026-06-01T01:30:00.123456Z", "2026-06-01T02:15:00.123456Z"
    assert (result.json()["actual_start_at"], result.json()["actual_end_at"]) == (start, end)
    compact = client.get("/api/hikes/collection-drafts").json()
    assert [(row["start_at"], row["end_at"]) for row in compact] == [(start, end)]
    assert (
        patch_values(client, hike_id, actual_end_at="2026-06-01T03:00:00+02:00").status_code == 422
    )
    assert patch_values(client, hike_id, actual_end_at="2026-06-01T03:00:00").status_code == 422
    cleared = patch_values(client, hike_id, actual_end_at=None)
    assert cleared.is_success, cleared.text
    assert (cleared.json()["actual_start_at"], cleared.json()["actual_end_at"]) == (start, None)
