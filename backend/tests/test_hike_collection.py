"""Public and draft read isolation and lifecycle-specific collection evidence."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from knut_vandrar_backend.hikes.collection import (
    collection_distance,
    collection_duration,
    collection_endpoint,
    collection_overnights,
    collection_period,
    experience_category,
)
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from tests.helpers import _db_session

DAY = timedelta(days=1)


@pytest.mark.parametrize(
    ("distance", "duration", "overnight", "expected"),
    [
        (100, 5 * DAY, True, "multi_day"),
        (100.01, None, None, "long_distance"),
        (None, 5 * DAY + timedelta(seconds=1), None, "long_distance"),
        (100, timedelta(minutes=381), False, "day"),
        (None, timedelta(minutes=381), False, None),
        (50, None, True, None),
        (50, 3 * DAY, None, None),
    ],
)
def test_category_requires_sufficient_evidence(
    distance: float | None,
    duration: timedelta | None,
    overnight: bool | None,
    expected: str | None,
) -> None:
    assert experience_category(distance, duration, overnight) == expected


def test_aborted_hike_uses_actuals_after_starting_with_a_long_distance_plan() -> None:
    start = datetime(2026, 8, 1, 10, tzinfo=UTC)
    hike = Hike(
        status=HikeStatus.PLANNED,
        time_zone="Europe/Stockholm",
        planned_start_at=start,
        planned_end_at=start + 6 * DAY,
        actual_start_at=start,
        distance_km=Decimal("150"),
        automation={"distance": {"source": "planned"}},
    )

    def category() -> str | None:
        beginning, end = collection_period(hike)
        return experience_category(
            collection_distance(hike),
            collection_duration(beginning, end),
            collection_overnights(hike, beginning, end, confirmed_stay=True),
        )

    assert category() == "long_distance"
    hike.status = HikeStatus.ONGOING
    hike.distance_km = Decimal("25")
    hike.automation = {"distance": {"source": "live", "alternatives": {"planned": [150]}}}
    assert collection_distance(hike) == 150
    assert category() == "long_distance"
    hike.status = HikeStatus.ABORTED
    hike.actual_end_at = start + 3 * DAY
    hike.distance_km = Decimal("60")
    hike.automation = {"distance": {"source": "recorded"}}
    assert category() == "multi_day"


def test_collection_and_drafts_are_distinct_authorization_paths(
    editor_client: TestClient, reader_client: TestClient
) -> None:
    date = datetime(2026, 8, 1, 10, tzinfo=UTC)
    with _db_session(editor_client) as db:
        for index, published in [(1, True), (2, False)]:
            hike = Hike(
                id=UUID(int=index),
                status=HikeStatus.PLANNED,
                published=published,
                planned_start_at=date,
                planned_end_at=date + timedelta(minutes=381),
                distance_km=Decimal("19.73"),
                start_latitude=Decimal("61"),
                start_longitude=Decimal("12"),
                time_zone="Europe/Stockholm",
            )
            hike.translations.append(
                HikeTranslation(
                    locale_code="en",
                    title=f"Hike {index}",
                    slug=f"hike-{index}",
                    summary_markdown="Summary",
                )
            )
            db.add(hike)
        db.commit()

    published = editor_client.get("/api/hikes/collection").json()
    assert [row["title"] for row in published] == ["Hike 1"]
    assert published[0]["category"] == "day"
    assert published[0]["start"] == [12, 61]
    assert published[0]["duration_minutes"] == 381
    assert published[0]["distance_km"] == 19.73

    drafts = editor_client.get("/api/hikes/collection-drafts?locale=cs")
    assert drafts.headers["cache-control"] == "private, no-store"
    assert [row["title"] for row in drafts.json()] == ["Hike 2"]
    assert not drafts.json()[0]["published"]
    first = editor_client.get("/api/hikes?locale=cs&limit=1").json()["items"][0]
    assert first["id"] == drafts.json()[0]["id"]
    assert not first["published"]

    assert reader_client.get("/api/hikes/collection").json() == published
    assert reader_client.get("/api/hikes/collection-drafts").status_code == 401
    assert reader_client.get("/api/hikes?limit=1").json()["items"][0]["published"]
    basemap = reader_client.get("/api/hikes/collection-map").json()
    assert "OpenStreetMap" in basemap["style"]["sources"]["openmaptiles"]["attribution"]


def test_actual_start_prefers_tracked_evidence_over_the_route_plan() -> None:
    hike = Hike(
        status=HikeStatus.PLANNED,
        start_latitude=Decimal("61"),
        start_longitude=Decimal("12"),
        automation={
            "start_coordinates": {
                "source": "planned",
                "alternatives": {"planned": [61, 12], "live": [62, 13]},
            }
        },
    )
    assert collection_endpoint(hike, start=True) == [12, 61]
    hike.status = HikeStatus.ONGOING
    assert collection_endpoint(hike, start=True) == [13, 62]
