"""Route countries use observed geometry and a lifecycle-specific snapshot."""

from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from knut_vandrar_backend.hikes.route_countries import refresh_route_countries
from knut_vandrar_backend.maps.route_countries import point_country, route_countries
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike, HikeRouteCountries, HikeTranslation
from tests.helpers import _db_session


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
