"""Public and draft read isolation and lifecycle-specific collection evidence."""

import zoneinfo
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from importlib.resources import files
from pathlib import Path
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import DateTime, String, column, literal, select, text, values
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend.api.schemas.hike import OngoingHikeRead
from knut_vandrar_backend.hikes import collection_time
from knut_vandrar_backend.hikes.collection import (
    HikeCategory,
    collection_duration,
    collection_endpoint,
    collection_overnights,
    collection_period,
    experience_category,
)
from knut_vandrar_backend.hikes.collection_time import postgres_crosses_confirmation
from knut_vandrar_backend.hikes.time_zones import IANA_ZONE_NAMES
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike, HikeSlugAlias, HikeTranslation
from knut_vandrar_backend.models.location import HikeGeographicLabel, HikeGeographicLabelTranslation
from knut_vandrar_backend.models.overnight import OvernightStay
from knut_vandrar_backend.overnights.detect import next_confirmation_boundary
from tests.helpers import _db_session
from tests.test_hike_imports import UNTIMED, draft
from tests.test_kv55_automation import patch_fields
from tests.test_kv55_domain import file, location

DAY = timedelta(days=1)


@dataclass(frozen=True)
class CategoryCase:
    title: str
    expected: HikeCategory | None
    distance: str | None = "10"
    elapsed: timedelta | None = timedelta(hours=1)
    status: HikeStatus = HikeStatus.PLANNED
    start: datetime = datetime(2026, 5, 1, 9, tzinfo=UTC)
    zone: str | None = "Europe/Stockholm"
    stay: Literal["confirmed", "provisional", "deleted"] | None = None
    source: str | None = None
    planned_distance: int | None = None


def test_filtered_pages_and_compact_collection_agree_on_the_category_truth_table(
    postgres_editor_client: TestClient, postgres_reader_client: TestClient
) -> None:
    client = postgres_editor_client
    cases = [
        CategoryCase("Just below 100 km", "day", distance="99.99"),
        CategoryCase("Exactly 100 km", "day", distance="100.00"),
        CategoryCase("Just above 100 km alone", "long_distance", distance="100.01", elapsed=None),
        CategoryCase(
            "Just below five days", "multi_day", elapsed=5 * DAY - timedelta(microseconds=1)
        ),
        CategoryCase("Exactly five days", "multi_day", elapsed=5 * DAY),
        CategoryCase(
            "Just above five days alone",
            "long_distance",
            distance=None,
            elapsed=5 * DAY + timedelta(microseconds=1),
        ),
        CategoryCase("No distance", None, distance=None),
        CategoryCase("No end", None, elapsed=None),
        CategoryCase("No zone", None, zone=None),
        CategoryCase("Unknown zone", None, zone="Missing/Zone"),
        CategoryCase(
            "Before spring cutoff",
            "day",
            start=datetime(2026, 3, 29, 0, 30, tzinfo=UTC),
            elapsed=timedelta(minutes=89),
        ),
        CategoryCase(
            "At spring cutoff",
            "multi_day",
            start=datetime(2026, 3, 29, 0, 30, tzinfo=UTC),
            elapsed=timedelta(minutes=90),
        ),
        CategoryCase("Exact departure cutoff", "day", start=datetime(2026, 3, 29, 2, tzinfo=UTC)),
        CategoryCase(
            "Autumn second occurrence",
            "multi_day",
            start=datetime(2026, 10, 25, 1, 30, tzinfo=UTC),
            elapsed=timedelta(minutes=90),
        ),
        CategoryCase(
            "First occurrence of a repeated local cutoff",
            "multi_day",
            zone="Asia/Baku",
            start=datetime(2015, 10, 24, 22, 30, tzinfo=UTC),
            elapsed=timedelta(minutes=30),
        ),
        CategoryCase(
            "Second occurrence already follows the cutoff",
            "day",
            zone="Asia/Baku",
            start=datetime(2015, 10, 24, 23, 30, tzinfo=UTC),
        ),
        CategoryCase(
            "Half hour offset",
            "multi_day",
            zone="Asia/Kolkata",
            start=datetime(2026, 5, 1, 22, tzinfo=UTC),
        ),
        CategoryCase(
            "Aborted with no confirmed night", None, status=HikeStatus.ABORTED, elapsed=2 * DAY
        ),
        CategoryCase(
            "Completed with confirmed night",
            "multi_day",
            status=HikeStatus.COMPLETED,
            elapsed=2 * DAY,
            stay="confirmed",
        ),
        CategoryCase("Completed without overnight", "day", status=HikeStatus.COMPLETED),
        CategoryCase(
            "Confirmed but missing end",
            None,
            status=HikeStatus.COMPLETED,
            elapsed=None,
            stay="confirmed",
        ),
        CategoryCase(
            "Provisional night",
            None,
            status=HikeStatus.COMPLETED,
            elapsed=2 * DAY,
            stay="provisional",
        ),
        CategoryCase(
            "Deleted night", None, status=HikeStatus.COMPLETED, elapsed=2 * DAY, stay="deleted"
        ),
        CategoryCase(
            "Completed uses saved template distance",
            "day",
            distance="14.47",
            status=HikeStatus.COMPLETED,
            source="planned",
        ),
        CategoryCase(
            "Completed observed distance wins",
            "long_distance",
            distance="150",
            status=HikeStatus.COMPLETED,
            source="recorded",
        ),
        CategoryCase(
            "Terminal manual distance and a confirmed night",
            "multi_day",
            distance="100",
            status=HikeStatus.ABORTED,
            source="manual",
            stay="confirmed",
        ),
        CategoryCase(
            "Approved time-zone alias",
            "multi_day",
            zone="US/Eastern",
            start=datetime(2026, 5, 1, 7, 45, tzinfo=UTC),
        ),
        CategoryCase(
            "CET at its summer 04:00 cutoff",
            "multi_day",
            zone="CET",
            start=datetime(2026, 6, 1, 1, 30, tzinfo=UTC),
            elapsed=timedelta(minutes=45),
        ),
        CategoryCase(
            "Historical HST before its local cutoff",
            "day",
            zone="HST",
            start=datetime(1900, 6, 1, 13, 50, tzinfo=UTC),
            elapsed=timedelta(minutes=20),
        ),
        CategoryCase("PostgreSQL file notation is not an IANA input", None, zone=":CET"),
        CategoryCase("An abbreviation outside IANA", None, zone="PST"),
        CategoryCase(
            "Ongoing uses the saved distance over the planned alternative",
            "day",
            distance="10",
            status=HikeStatus.ONGOING,
            source="live",
            planned_distance=125,
        ),
        CategoryCase(
            "Planned hike uses the saved distance without a planned alternative",
            "long_distance",
            distance="120",
            source="recorded",
        ),
    ]
    expected = {}
    expected_distances: dict[str, float | None] = {}
    with _db_session(client) as db, db.begin():
        for index, scenario in enumerate(cases, start=1):
            ident = UUID(int=index)
            expected[str(ident)] = scenario.expected
            expected_distances[str(ident)] = None
            if scenario.distance is not None:
                expected_distances[str(ident)] = float(scenario.distance)

            db.add(_category_hike(ident, scenario))
            if scenario.stay:
                db.flush()
                db.add(_category_stay(ident, scenario.stay))

    locale = "cs"
    compact = client.get("/api/hikes/collection", params={"locale": locale})
    assert compact.is_success, compact.text
    assert {row["id"]: row["category"] for row in compact.json()} == expected
    for row in compact.json():
        detail = postgres_reader_client.get(f"/api/hikes/{locale}/{row['slug']}")
        assert detail.is_success, detail.text
        assert detail.json()["category"] == row["category"]
        assert detail.json()["distance_km"] == row["distance_km"] == expected_distances[row["id"]]
    all_rows = client.get("/api/hikes", params={"locale": locale, "limit": 100}).json()
    assert all_rows["total"] == len(expected)
    for category in ("long_distance", "multi_day", "day", None):
        ordered = [row["id"] for row in all_rows["items"] if expected[row["id"]] == category]
        page_params = {"locale": locale, "category": category or "unknown", "limit": "3"}
        for offset in range(0, len(ordered) + 3, 3):
            response = client.get("/api/hikes", params={**page_params, "offset": str(offset)})
            assert response.is_success, response.text
            page = response.json()
            assert page["total"] == len(ordered)
            assert [row["id"] for row in page["items"]] == ordered[offset : offset + 3]

    assert client.get("/api/hikes", params={"category": "invalid"}).status_code == 422

    # Aliases resolve the same visible owners as the listing, without adding listing rows.
    visible, hidden = UUID(int=1), UUID(int=2)
    with _db_session(client) as db, db.begin():
        db.get_one(Hike, hidden).published = False
        for ident in (visible, hidden):
            db.add(HikeSlugAlias(hike_id=ident, locale_code="sv", slug=f"old-{ident.int}"))

    reader = postgres_reader_client
    for viewer in (client, reader):
        listed = viewer.get(
            "/api/hikes", params={"category": "day", "locale": "sv", "limit": 100}
        ).json()
        ids = [row["id"] for row in listed["items"]]
        assert ids.count(str(visible)) == 1
        assert (str(hidden) in ids) == (viewer is client)
        for ident in (visible, hidden):
            alias = viewer.get(f"/api/hikes/sv/old-{ident.int}", follow_redirects=False)
            if viewer is reader and ident == hidden:
                assert alias.status_code == 404
            else:
                assert alias.status_code == 308
                assert alias.headers["location"] == f"/api/hikes/sv/hike-{ident.int}"


def _category_hike(ident: UUID, scenario: CategoryCase) -> Hike:
    end = None
    if scenario.elapsed is not None:
        end = scenario.start + scenario.elapsed

    # A six-day window on the unused clock must never influence the selected lifecycle.
    unused_end = scenario.start + 6 * DAY
    planned_end: datetime | None
    actual_end: datetime | None
    if scenario.status in (HikeStatus.COMPLETED, HikeStatus.ABORTED):
        planned_end, actual_end = unused_end, end
    else:
        planned_end, actual_end = end, unused_end

    distance = None
    if scenario.distance is not None:
        distance = Decimal(scenario.distance)

    alternatives = {}
    if scenario.planned_distance is not None:
        alternatives["planned"] = [scenario.planned_distance]

    hike = Hike(
        id=ident,
        status=scenario.status,
        published=True,
        time_zone=scenario.zone,
        distance_km=distance,
        planned_start_at=scenario.start,
        planned_end_at=planned_end,
        actual_start_at=scenario.start,
        actual_end_at=actual_end,
        automation={
            "distance": {
                "source": scenario.source,
                "alternatives": alternatives,
            }
        },
    )
    for locale in ("en", "sv", "cs"):
        hike.translations.append(
            HikeTranslation(
                locale_code=locale,
                title=scenario.title,
                slug=f"hike-{ident.int}",
                summary_markdown="",
            )
        )

    return hike


def _category_stay(ident: UUID, stay: str) -> OvernightStay:
    dates = ["2026-05-01"]
    provisional_date = None
    if stay == "provisional":
        dates = []
        provisional_date = "2026-05-02"

    return OvernightStay(
        hike_id=ident,
        latitude=60,
        longitude=15,
        accommodation_type="tent",
        overnight_dates=dates,
        provisional_date=provisional_date,
        deleted=stay == "deleted",
    )


def test_native_cutoffs_use_zone_files_for_the_full_iana_set_and_historical_abbreviations(
    migrated_postgres: sessionmaker[Session],
) -> None:
    with migrated_postgres() as db:
        native_names = set(db.scalars(text("SELECT name FROM pg_timezone_names")))
        app_names = sorted(IANA_ZONE_NAMES)
        # EST, HST and MST have historical local offsets. CET, EET, MET and WET
        # also name fixed PostgreSQL abbreviations whose summer offsets differ.
        historic = ["CET", "EET", "MET", "WET", "EST", "HST", "MST"]
        for start, names in (
            (datetime(1900, 6, 1, tzinfo=UTC), historic),
            (datetime(1942, 6, 1, tzinfo=UTC), historic),
            (datetime(2026, 6, 1, tzinfo=UTC), app_names),
        ):
            bounds = values(
                column("name", String),
                column("cutoff", DateTime(timezone=True)),
                name="zone_cutoffs",
            ).data([(name, next_confirmation_boundary(start, ZoneInfo(name))[1]) for name in names])
            before = postgres_crosses_confirmation(
                db, literal(start), bounds.c.cutoff - timedelta(microseconds=1), bounds.c.name
            )
            at = postgres_crosses_confirmation(db, literal(start), bounds.c.cutoff, bounds.c.name)
            actual = db.execute(select(bounds.c.name, before, at)).all()
            assert len(actual) == len(names)
            for name, just_before, at_cutoff in actual:
                expected: tuple[bool | None, bool | None]
                if name in native_names:
                    expected = (False, True)
                else:
                    expected = (None, None)

                assert (just_before, at_cutoff) == expected, (start, name)


def test_native_abbreviation_without_a_tzfile_stays_unknown_across_tzdata_releases(
    migrated_postgres: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    # PostgreSQL parses PST as an abbreviation but does not ship a file named PST.
    # Simulate the application gaining that IANA key ahead of the server.
    monkeypatch.setattr(collection_time, "IANA_ZONE_NAMES", frozenset({"PST"}))
    with migrated_postgres() as db:
        assert db.scalar(text("SELECT pg_input_is_valid('2000-01-01 12:00 PST', 'timestamptz')"))
        assert not db.scalar(
            text("SELECT EXISTS (SELECT FROM pg_catalog.pg_timezone_names WHERE name = 'PST')")
        )
        start = datetime(2026, 6, 1, tzinfo=UTC)
        crossed = postgres_crosses_confirmation(
            db, literal(start), literal(start + DAY), literal("PST")
        )
        assert db.scalar(select(crossed)) is None


@pytest.fixture
def host_only_zone_files(tmp_path: Path) -> Iterator[tuple[str, ...]]:
    names = ("posixrules", "localtime", "posix/UTC", "right/UTC", "Host/Expedition")
    utc_file = files("tzdata.zoneinfo").joinpath("UTC").read_bytes()
    for name in names:
        path = tmp_path / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(utc_file)

    original_path = zoneinfo.TZPATH
    try:
        zoneinfo.reset_tzpath([str(tmp_path)])
        ZoneInfo.clear_cache(only_keys=names)
        assert all(ZoneInfo(name).key == name for name in names)
        yield names
    finally:
        zoneinfo.reset_tzpath(original_path)
        ZoneInfo.clear_cache(only_keys=names)


def add_planned_timezone_hike(db: Session, index: int, zone: str, distance: int = 10) -> str:
    start = datetime(2026, 6, 1, tzinfo=UTC)
    hike = Hike(
        id=UUID(int=index),
        published=True,
        status=HikeStatus.PLANNED,
        time_zone=zone,
        distance_km=Decimal(distance),
        planned_start_at=start,
        planned_end_at=start + DAY,
    )
    hike.translations.append(
        HikeTranslation(
            locale_code="en", title=f"Hike {index}", slug=f"hike-{index}", summary_markdown=""
        )
    )
    db.add(hike)

    return str(hike.id)


def assert_public_categories(client: TestClient, expected: dict[str, HikeCategory | None]) -> None:
    compact = client.get("/api/hikes/collection")
    assert compact.is_success, compact.text
    assert {row["id"]: row["category"] for row in compact.json()} == expected
    for category in ("multi_day", "day", "long_distance", None):
        response = client.get("/api/hikes", params={"category": category or "unknown"})
        assert response.is_success, response.text
        matches = {ident for ident, value in expected.items() if value == category}
        assert response.json()["total"] == len(matches)
        assert {row["id"] for row in response.json()["items"]} == matches


def test_loadable_host_only_files_are_unknown_and_cannot_be_submitted_as_iana_names(
    postgres_editor_client: TestClient,
    postgres_reader_client: TestClient,
    host_only_zone_files: tuple[str, ...],
) -> None:
    editor = postgres_editor_client
    with _db_session(editor) as db, db.begin():
        expected: dict[str, HikeCategory | None] = {
            add_planned_timezone_hike(db, index, name): None
            for index, name in enumerate(host_only_zone_files, start=1)
        }
        expected[add_planned_timezone_hike(db, 20, "localtime", 101)] = "long_distance"
        alias = add_planned_timezone_hike(db, 21, "US/Eastern")
        expected[alias] = "multi_day"

    assert_public_categories(postgres_reader_client, expected)

    for name in host_only_zone_files:
        rejected = editor.put(
            f"/api/hikes/{alias}", json={"time_zone": name, "source": {"title": "Alias"}}
        )
        assert rejected.status_code == 422, rejected.text
        assert [issue["loc"][-1] for issue in rejected.json()["detail"]] == ["time_zone"]

    stored = editor.get(f"/api/hikes/{UUID(int=1)}").json()
    assert stored["time_zone"] == "posixrules"
    assert stored["overnights_applicable"] is None
    assert any(issue["loc"] == ["time_zone"] for issue in stored["publication_blockers"])

    with _db_session(editor) as db, db.begin():
        db.get_one(Hike, UUID(int=1)).published = False

    repaired = editor.patch(
        f"/api/hikes/{UUID(int=1)}",
        json={
            "context": {"published": False, "status": "planned"},
            "confirm_calendar_reset": True,
            "changes": [{"path": ["time_zone"], "before": "posixrules", "value": "US/Eastern"}],
        },
    )
    assert repaired.is_success, repaired.text
    assert repaired.json()["time_zone"] == "US/Eastern"
    assert repaired.json()["overnights_applicable"] is True


def test_compact_and_filtered_reads_share_the_native_timezone_snapshot(
    postgres_editor_client: TestClient, postgres_reader_client: TestClient
) -> None:
    newer_zone = "America/Coyhaique"
    with _db_session(postgres_editor_client) as db, db.begin():
        # A server on older tzdata has no file for this IANA key introduced in 2025.
        names = collection_time.collection_zone_names(db)
        assert newer_zone in IANA_ZONE_NAMES
        db.connection().info["collection_tzfile_names"] = names - {newer_zone}
        expected: dict[str, HikeCategory | None] = {
            add_planned_timezone_hike(db, 1, newer_zone): None,
            add_planned_timezone_hike(db, 2, newer_zone, 101): "long_distance",
            add_planned_timezone_hike(db, 3, "US/Eastern"): "multi_day",
        }

    assert_public_categories(postgres_reader_client, expected)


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
            hike.distance_km,
            collection_duration(beginning, end),
            collection_overnights(hike, beginning, end, confirmed_stay=True),
        )

    assert category() == "long_distance"
    hike.status = HikeStatus.ONGOING
    hike.distance_km = Decimal("25")
    hike.automation = {"distance": {"source": "live", "alternatives": {"planned": [150]}}}
    assert category() == "long_distance"  # The planned duration still exceeds five days.
    hike.status = HikeStatus.ABORTED
    hike.actual_end_at = start + 3 * DAY
    hike.distance_km = Decimal("60")
    hike.automation = {"distance": {"source": "recorded"}}
    assert category() == "multi_day"


def test_completed_draft_with_distance_automation_shows_saved_distance_everywhere(
    editor_client: TestClient,
) -> None:
    hike = draft(
        editor_client,
        location(editor_client),
        template={
            "mode": "custom",
            "direction": "forward",
            "orientation": "preserve",
            "template_name": "Distance automation regression",
            "planning": file(UNTIMED),
        },
    )
    hike_id = hike["id"]
    detail = patch_fields(
        editor_client,
        f"/api/hikes/{hike_id}",
        status="completed",
        actual_start_at="2023-07-15T11:19:00Z",
        actual_end_at="2023-07-15T16:40:00Z",
    )
    distance = detail["distance_km"]
    assert distance > 0
    assert detail["automation"]["distance"]["enabled"] is True
    assert detail["automation"]["distance"]["source"] == "planned"
    assert detail["category"] == "day"

    collection = editor_client.get("/api/hikes/collection-drafts?locale=cs")
    assert collection.is_success, collection.text
    card = next(row for row in collection.json() if row["id"] == hike_id)
    assert card["distance_km"] == distance
    assert card["category"] == "day"
    filtered = editor_client.get("/api/hikes?locale=cs&category=day")
    assert filtered.is_success, filtered.text
    assert {row["id"]: row["distance_km"] for row in filtered.json()["items"]}[hike_id] == distance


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
            for locale in ("cs", "en", "sv"):
                hike.translations.append(
                    HikeTranslation(
                        locale_code=locale,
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
    published_detail = reader_client.get("/api/hikes/cs/hike-1")
    assert published_detail.is_success, published_detail.text
    assert published_detail.json()["category"] == published[0]["category"]
    draft_detail = editor_client.get("/api/hikes/cs/hike-2")
    assert draft_detail.is_success, draft_detail.text
    assert draft_detail.json()["category"] == drafts.json()[0]["category"]
    assert reader_client.get("/api/hikes/cs/hike-2").status_code == 404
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


def test_ongoing_announcement_uses_locality_then_public_location(
    editor_client: TestClient, reader_client: TestClient, api_database: sessionmaker[Session]
) -> None:
    from tests.test_kv55_domain import publishable_plan

    owner, _, _ = publishable_plan(editor_client)
    with api_database.begin() as db:
        hike = db.get_one(Hike, UUID(owner))
        hike.status = HikeStatus.ONGOING
        hike.actual_start_at = datetime.now(UTC)
        translation = next(row for row in hike.translations if row.locale_code == "en")
        translation.hiking_locality = "Local valley"
        db.merge(HikeGeographicLabel(id=hike.id))
        db.flush()
        db.merge(
            HikeGeographicLabelTranslation(
                label_id=hike.id, locale_code="en", geographic_label="Northern region"
            )
        )

    def place() -> str | None:
        result = reader_client.get("/api/hikes/ongoing?include_announcement=true&locale=en")
        assert result.is_success

        announcement = OngoingHikeRead.model_validate(result.json()).announcement
        assert announcement is not None

        return announcement.geographic_label

    assert place() == "Local valley"
    with api_database.begin() as db:
        hike = db.get_one(Hike, UUID(owner))
        next(row for row in hike.translations if row.locale_code == "en").hiking_locality = None
    assert place() == "Test area"
    with api_database.begin() as db:
        db.get_one(Hike, UUID(owner)).location_id = None
    assert place() is None
