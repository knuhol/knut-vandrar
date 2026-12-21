"""Route countries use observed geometry and a lifecycle-specific snapshot."""

from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from knut_vandrar_backend.hikes.route_countries import refresh_route_countries
from knut_vandrar_backend.maps.route_countries import point_country, route_countries
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike, HikeRouteCountries, HikeTranslation
from tests.helpers import _db_session
from tests.test_hike_imports import UNTIMED, draft
from tests.test_kv55_domain import GPX, file, location


def test_route_country_order_and_unknown_positions() -> None:
    storulvan = [12.3613, 63.169]
    trondheim = [10.3951, 63.4305]
    assert point_country(storulvan) == "SE"
    assert route_countries([trondheim, storulvan, trondheim]) == ["NO", "SE"]
    assert route_countries([[0, -40], [0, 100]]) == []
    assert route_countries([storulvan, [0, -40], storulvan]) == ["SE"]


def test_collection_reads_country_snapshot_without_falling_back_to_area_membership(
    editor_client: TestClient,
) -> None:
    now = datetime.now(UTC)
    with _db_session(editor_client) as db:
        hike = Hike(
            status=HikeStatus.PLANNED,
            published=True,
            translations=[
                HikeTranslation(
                    locale_code="en",
                    title="Route flags",
                    slug="route-flags",
                    summary_markdown="Route evidence",
                )
            ],
        )
        db.add(hike)
        db.flush()
        hike_id = hike.id
        db.add(
            HikeRouteCountries(
                hike_id=hike_id,
                status=hike.status,
                country_codes=["SE", "NO"],
                hike_updated_at=hike.updated_at,
                checked_at=now,
            )
        )
        db.commit()

    endpoint = "/api/hikes/collection?locale=en"
    assert editor_client.get(endpoint).json()[0]["country_codes"] == ["SE", "NO"]

    with _db_session(editor_client) as db:
        persisted = db.get(Hike, hike_id)
        assert persisted is not None
        persisted.status = HikeStatus.ONGOING
        persisted.updated_at = now + timedelta(seconds=1)
        db.commit()

    assert editor_client.get(endpoint).json()[0]["country_codes"] == []

    with _db_session(editor_client) as db:
        assert refresh_route_countries(db, now + timedelta(seconds=2)) == 1
        db.commit()
        snapshot = db.get(HikeRouteCountries, hike_id)
        assert snapshot and snapshot.status == "ongoing"
        assert snapshot.country_codes == []


@pytest.mark.parametrize(
    "recording, expected", [(None, ["SE"]), ([10.3951, 63.4305], ["NO"]), ([0, 0], [])]
)
def test_completed_route_countries_use_the_template_only_without_actual_positions(
    editor_client: TestClient, recording: list[float] | None, expected: list[str]
) -> None:
    recorded = None
    if recording is not None:
        lon, lat = recording
        content = UNTIMED.replace(
            b'lat="59" lon="15"', f'lat="{lat}" lon="{lon}"'.encode()
        ).replace(b'lat="59.01" lon="15"', f'lat="{lat + 0.01}" lon="{lon}"'.encode())
        recorded = file(content)

    hike = draft(
        editor_client,
        location(editor_client),
        status="completed",
        template={
            "mode": "custom",
            "direction": "forward",
            "orientation": "preserve",
            "planning": file(GPX),
        },
        recorded=recorded,
    )
    with _db_session(editor_client) as db:
        assert refresh_route_countries(db, datetime.now(UTC)) == 1
        db.commit()

    collection = editor_client.get("/api/hikes/collection-drafts?locale=cs")
    assert collection.is_success, collection.text
    result = next(item for item in collection.json() if item["id"] == hike["id"])
    assert result["country_codes"] == expected
