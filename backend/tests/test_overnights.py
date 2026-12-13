"""Overnight detection, reconciliation, and accommodation summaries."""

import json
from datetime import UTC, date, datetime, timedelta
from http.client import HTTPMessage
from io import BytesIO
from urllib.request import Request
from uuid import UUID
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from knut_vandrar_backend.hikes.lifecycle import overnights_applicable
from knut_vandrar_backend.models.enums import AccommodationType, HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.overnights import osm, poi
from knut_vandrar_backend.overnights.detect import POLICY, candidates, group
from knut_vandrar_backend.overnights.service import reconcile
from knut_vandrar_backend.tracking.garmin import Fix, parse_kml
from tests.helpers import _db_session, _planned_payload
from tests.replay_fixtures import synthetic_kml

STOCKHOLM = ZoneInfo("Europe/Stockholm")


def when(day: int, hour: int, minute: int = 0) -> datetime:
    return datetime(2026, 9, day, hour, minute, tzinfo=STOCKHOLM).astimezone(UTC)


def fix(day: int, hour: int, longitude: float = 15, minute: int = 0) -> Fix:
    at = when(day, hour, minute)

    return Fix(at.isoformat(), at, None, {"valid": True, "coordinates": [longitude, 59]})


@pytest.mark.parametrize(
    ("status", "start", "end", "applicable"),
    [
        (HikeStatus.PLANNED, when(17, 7), when(17, 21), False),
        (HikeStatus.COMPLETED, when(17, 20), when(18, 3, 59), False),
        (HikeStatus.COMPLETED, when(17, 20), when(18, 4), True),
        (HikeStatus.ABORTED, when(17, 4), when(17, 20), False),
        (HikeStatus.COMPLETED, when(17, 20), None, None),
        (HikeStatus.ONGOING, when(17, 20), when(18, 3), None),
        (
            HikeStatus.COMPLETED,
            datetime(2026, 3, 28, 19, tzinfo=UTC),
            datetime(2026, 3, 29, 2, tzinfo=UTC),
            True,
        ),
    ],
)
def test_overnight_section_uses_the_local_confirmation_boundary(
    status: HikeStatus, start: datetime, end: datetime | None, applicable: bool | None
) -> None:
    if status == HikeStatus.PLANNED:
        dates = {"planned_start_at": start, "planned_end_at": end}
    else:
        dates = {"actual_start_at": start, "actual_end_at": end}

    hike = Hike(status=status, time_zone=STOCKHOLM.key, **dates)
    assert overnights_applicable(hike) is applicable


def test_admin_hike_read_marks_the_overnight_section_inapplicable(
    editor_client: TestClient,
) -> None:
    payload = _planned_payload()
    payload.update(
        planned_start_at=when(17, 20).isoformat(),
        planned_end_at=when(18, 3, 59).isoformat(),
        time_zone=STOCKHOLM.key,
    )
    created = editor_client.post("/_test/published-hikes", json=payload)
    assert created.status_code == 201, created.text
    result = editor_client.get(f"/api/hikes/{created.json()['id']}")
    assert result.status_code == 200
    assert result.json()["overnights_applicable"] is False


@pytest.mark.parametrize(
    ("hour", "delay"), [(0, 30), (4, 240), (15, 240), (16, 120), (18, 60), (21, 30)]
)
def test_local_provisional_windows(hour: int, delay: int) -> None:
    assert POLICY.provisional_delay(hour) == timedelta(minutes=delay)


def test_provisional_delay_uses_local_arrival_across_time_windows() -> None:
    arrival = fix(17, 20, minute=15)
    assert not list(candidates([arrival], when(17, 21), STOCKHOLM, live=True))
    (preliminary,) = candidates([arrival], when(17, 21, 15), STOCKHOLM, live=True)
    assert preliminary.provisional


@pytest.mark.parametrize(("hour", "confirmed"), [(13, True), (18, True), (23, True), (2, False)])
def test_early_and_late_arrival(hour: int, confirmed: bool) -> None:
    day = 17
    if hour < 4:
        day = 18

    arrival = fix(day, hour)
    stays = group(candidates([arrival], when(18, 4), STOCKHOLM, live=True))
    assert any(stay.dates for stay in stays) is confirmed
    if confirmed:
        assert stays[0].dates == [date(2026, 9, 17)]
        assert stays[0].arrival == arrival.recorded_at


def test_extended_break_and_delayed_tracking_points() -> None:
    break_fix = fix(17, 18)
    early_guess = group(candidates([break_fix], when(17, 19), STOCKHOLM, live=True))
    assert early_guess[0].provisional is not None
    assert early_guess[0].dates == []
    resumed = [break_fix, fix(17, 21, 15.02), fix(17, 22, 15.04), fix(17, 23, 15.06)]
    assert not group(candidates(resumed, when(17, 23, 10), STOCKHOLM, live=True))
    confirmed = group(candidates(resumed, when(18, 4), STOCKHOLM, live=True))
    assert confirmed[0].coordinates == [15.06, 59]
    assert confirmed[0].arrival == resumed[-1].recorded_at

    # A delayed transmission proves movement shortly before the confirmation boundary.
    delayed = [*resumed, fix(18, 3, 15.07)]
    assert all(stay.provisional for stay in candidates(delayed, when(18, 4), STOCKHOLM, live=True))


def test_zero_days_day_excursions_and_return_after_a_night_elsewhere() -> None:
    fixes = [
        fix(17, 18),
        fix(18, 9),
        fix(18, 11, 15.03),
        fix(18, 14, 15.0005),
        fix(19, 8, 15.0006),
        fix(20, 8, 15.0001),
        fix(20, 18, 15.02),
        fix(21, 11, 15.02),
        fix(21, 18),
        fix(22, 10, 15.01),
    ]
    stays = group(candidates(fixes, when(22, 10), STOCKHOLM, live=False))
    assert [[day.day for day in stay.dates] for stay in stays] == [[17, 18, 19], [20], [21]]
    assert stays[0].departure == when(20, 18)
    assert stays[-1].coordinates == stays[0].coordinates


def test_tracking_left_on_with_gps_drift() -> None:
    start = when(17, 22)
    fixes = []
    for i in range(50):
        longitude = 15 + (i % 3) * 0.0004
        if i == 16:
            longitude = 15.006

        data = {"valid": True, "coordinates": [longitude, 59]}
        fixes.append(Fix(str(i), start + timedelta(minutes=10 * i), None, data))

    stays = group(candidates(fixes, when(18, 6), STOCKHOLM, live=True))
    assert len(stays) == 1
    assert stays[0].arrival == start
    assert stays[0].dates == [date(2026, 9, 17)]


def test_imported_tracking_stops_at_the_last_fix() -> None:
    nights = [(when(day, 18, 39), 15 + (day - 17) * 0.02, 59.0) for day in range(17, 31)]
    departure = (when(30, 8) + timedelta(days=1), 15.3, 59.0)
    fixes = parse_kml(synthetic_kml([*nights, departure]))
    stays = group(candidates(fixes, fixes[-1].recorded_at, STOCKHOLM, live=False))
    assert [d for stay in stays for d in stay.dates] == [date(2026, 9, d) for d in range(17, 31)]
    assert stays[0].arrival == when(17, 18, 39)


def test_tile_lookup_classifies_shelters_and_requires_one_match(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    points = (
        ([15.0, 59.0], {"subclass": "shelter", "name": "Hut"}, None),
        ([15.1, 59.0], {"subclass": "shelter"}, None),
        ([15.1005, 59.0], {"subclass": "alpine_hut"}, None),
        ([15.2, 59.0], {"subclass": "shelter"}, None),
        ([15.2, 59.0001], {"subclass": "bus_stop"}, None),
        ([15.4, 59.0], {"subclass": "shelter", "name": "Shelter A"}, None),
        ([15.4005, 59.0], {"subclass": "shelter", "name": "Shelter B"}, None),
        ([15.5, 59.0], {"subclass": "wilderness_hut", "name": "Wilderness hut"}, None),
    )
    monkeypatch.setattr(poi, "tile_index", lambda day: ("test", 14))
    monkeypatch.setattr(poi, "read_poi_tile", lambda *args: points)
    coords = [(59.0, lon) for lon in (15.0, 15.1, 15.2, 15.3, 15.4, 15.5)]
    assert osm.lookup(coords) == [
        (AccommodationType.SHELTER, "Hut"),
        (AccommodationType.TENT, None),
        (AccommodationType.TENT, None),
        (AccommodationType.TENT, None),
        (AccommodationType.SHELTER, None),
        (AccommodationType.WILDERNESS_HUT, "Wilderness hut"),
    ]


def test_unavailable_tile_does_not_discard_other_accommodation_matches(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    shelter = (AccommodationType.SHELTER, "Hut")

    def match(latitude: float, longitude: float) -> poi.AccommodationMatch:
        if longitude == 15.1:
            raise TimeoutError

        return shelter

    monkeypatch.setattr(osm, "match_accommodation", match)
    assert osm.lookup([(59, 15), (59, 15.1), (59, 15.2)]) == [shelter, None, shelter]


def test_tile_index_rejects_an_external_template(monkeypatch: pytest.MonkeyPatch) -> None:
    from knut_vandrar_backend.maps import poi_tiles

    monkeypatch.setattr(
        poi_tiles,
        "read_url",
        lambda _: json.dumps(
            {"tiles": ["https://other.example/{z}/{x}/{y}.pbf"], "maxzoom": 14}
        ).encode(),
    )
    with pytest.raises(ValueError, match="Invalid map tile index"):
        poi_tiles.tile_index(0)


def test_tile_redirects_stay_on_the_original_https_origin() -> None:
    from knut_vandrar_backend.maps.poi_tiles import _SameOriginRedirects

    handler = _SameOriginRedirects()
    request = Request("https://tiles.openfreemap.org/planet")
    args = (request, BytesIO(), 302, "Found", HTTPMessage())
    same_origin = handler.redirect_request(*args, "https://tiles.openfreemap.org/other")
    assert same_origin is not None
    with pytest.raises(ValueError, match="Cross-origin"):
        handler.redirect_request(*args, "https://other.example/tile")

    with pytest.raises(ValueError, match="HTTPS"):
        handler.redirect_request(*args, "http://tiles.openfreemap.org/other")


def test_tile_has_poi_tags_and_excludes_buffer_copies() -> None:
    from knut_vandrar_backend.maps.poi_tiles import _poi_points

    def message(field: int, value: bytes) -> bytes:
        return bytes([field << 3 | 2, len(value)]) + value

    tags = message(2, b"\x00\x00")
    # MoveTo one point at (10, 20), followed by another point outside the tile.
    first_point = tags + b"\x18\x01" + message(4, b"\x09\x14\x28")
    outside = tags + b"\x18\x01" + message(4, b"\x09\x01\x00")
    layer = (
        message(1, b"poi")
        + message(2, first_point)
        + message(2, outside)
        + message(3, b"subclass")
        + message(4, message(1, b"shelter"))
    )
    assert list(_poi_points(message(3, layer))) == [(10, 20, 4096, {"subclass": "shelter"}, None)]


@pytest.mark.usefixtures("mapshare_ready")
def test_admin_corrections_and_deleted_dates_survive_reconstruction(
    reader_client: TestClient, editor_client: TestClient
) -> None:
    fields = _planned_payload(
        status="ongoing",
        actual_start_at=when(17, 9).isoformat(),
    )
    created = editor_client.post("/_test/published-hikes", json=fields)
    assert created.status_code == 201
    hike_id = UUID(created.json()["id"])
    path = f"/api/hikes/{hike_id}/overnight-stays"

    def calculate(fixes: list[Fix], at: datetime, *, live: bool = True) -> None:
        with _db_session(editor_client) as db, db.begin():
            hike = db.get(Hike, hike_id)
            assert hike
            reconcile(db, hike, fixes, at, live=live)

    camp = fix(17, 18)
    calculate([camp], when(17, 19))
    presumed = editor_client.get(path).json()[0]
    assert presumed["night_count"] == 0
    assert editor_client.get(f"/api/hikes/{hike_id}").json()["overnights"] == []
    assert reader_client.put(f"{path}/{presumed['id']}", json={}).status_code == 401
    payload = {
        "latitude": 59,
        "longitude": 15.0002,
        "name": "My shelter",
        "accommodation_type": "shelter",
        "overnight_dates": ["2026-09-17"],
    }
    corrected = editor_client.put(f"{path}/{presumed['id']}", json=payload)
    assert corrected.status_code == 200, corrected.text

    fixes = [camp, fix(18, 18), fix(19, 18, 15.02), fix(20, 9, 15.03)]
    calculate(fixes, when(20, 10), live=False)
    edited, removed = editor_client.get(path).json()
    assert edited["id"] == presumed["id"]
    assert edited["name"] == "My shelter"
    assert edited["longitude"] == 15.0002
    assert edited["overnight_dates"] == ["2026-09-17", "2026-09-18"]
    assert editor_client.delete(f"{path}/{removed['id']}").status_code == 204

    for _ in range(2):
        calculate(fixes, when(20, 10), live=False)
        assert editor_client.get(path).json() == [edited]

    assert editor_client.get(f"/api/hikes/{hike_id}").json()["overnights"] == [
        {"accommodation_type": "shelter", "night_count": 2}
    ]

    calculate([*fixes, fix(20, 17, 15.04)], when(20, 19))
    before_finish = editor_client.get(path).json()
    assert len(before_finish) == 2
    assert before_finish[1]["provisional_date"] is not None
    with _db_session(editor_client) as db, db.begin():
        hike = db.get(Hike, hike_id)
        assert hike
        hike.provisional = True

    completed = editor_client.patch(
        f"/api/hikes/{hike_id}",
        json={
            "context": {"published": True, "status": "ongoing"},
            "changes": [
                {"path": ["status"], "before": "ongoing", "value": "completed"},
                {"path": ["actual_end_at"], "before": None, "value": when(20, 19).isoformat()},
            ],
        },
    )
    assert completed.status_code == 200, completed.text
    assert editor_client.get(path).json() == before_finish


def test_water_stays_are_withheld_until_a_land_location_is_saved(
    reader_client: TestClient, editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from knut_vandrar_backend.api import overnights
    from knut_vandrar_backend.overnights import location

    def check(latitude: float, longitude: float, window: int) -> str:
        if longitude in (15.0002, 14.9998):
            return "land"

        return "water"

    monkeypatch.setattr(location, "_check", check)
    monkeypatch.setattr(
        overnights,
        "nearby_pois",
        lambda *args: [
            poi.NearbyPoi(59.0, 15.0002, "East shelter", AccommodationType.SHELTER, 11),
            poi.NearbyPoi(59.0, 14.9998, "West shelter", AccommodationType.SHELTER, 11),
        ],
    )
    created = editor_client.post("/_test/published-hikes", json=_planned_payload())
    assert created.status_code == 201
    hike_id = UUID(created.json()["id"])
    path = f"/api/hikes/{hike_id}/overnight-stays"
    with _db_session(editor_client) as db, db.begin():
        hike = db.get(Hike, hike_id)
        assert hike
        reconcile(db, hike, [fix(17, 18)], when(18, 4), live=False)

    assert editor_client.get(path).json() == []
    assert reader_client.get(f"{path}/review").status_code == 401
    (stay,) = editor_client.get(f"{path}/review").json()
    assert stay["location_status"] == "water"
    assert stay["night_count"] == 1
    candidate_path = f"{path}/{stay['id']}/nearby-pois"
    assert reader_client.get(candidate_path).status_code == 401
    suggestions = editor_client.get(candidate_path)
    assert suggestions.headers["Cache-Control"] == "no-store"
    assert [row["name"] for row in suggestions.json()] == [
        "East shelter",
        "West shelter",
    ]
    assert editor_client.get(path).json() == []

    edit = {
        "latitude": 59,
        "longitude": 15,
        "overnight_dates": ["2026-09-17"],
        "accommodation_type": "shelter",
    }
    assert editor_client.put(f"{path}/{stay['id']}", json=edit).status_code == 422
    edit["longitude"] = 15.0002
    saved = editor_client.put(f"{path}/{stay['id']}", json=edit)
    assert saved.status_code == 200
    assert saved.json()["manual"] is True
    assert saved.json()["location_status"] == "land"
    assert len(editor_client.get(path).json()) == 1


def test_water_fix_can_be_replaced_by_observed_land_fix_in_same_cluster(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from knut_vandrar_backend.overnights import location

    def isolated_water(lat: float, lon: float, window: int) -> str:
        if lon == 15:
            return "water"

        return "land"

    monkeypatch.setattr(location, "_check", isolated_water)
    created = editor_client.post("/_test/published-hikes", json=_planned_payload())
    hike_id = UUID(created.json()["id"])
    first, second = fix(17, 18), fix(17, 18, 15.0002, minute=10)
    with _db_session(editor_client) as db, db.begin():
        hike = db.get(Hike, hike_id)
        assert hike
        (stay,) = reconcile(db, hike, [first, second], when(18, 4), live=False)
        assert stay.location_status == "land"
        assert stay.longitude == 15.0002
        assert stay.arrival_at == first.recorded_at


def test_water_tile_keeps_polygon_holes_as_land(monkeypatch: pytest.MonkeyPatch) -> None:
    from knut_vandrar_backend.maps import poi_tiles

    def message(field: int, value: bytes) -> bytes:
        return bytes([field << 3 | 2, len(value)]) + value

    # Tile-local water ring from (0, 0) to (40, 40), with an island from (10, 10) to (30, 30).
    outer = bytes([9, 0, 0, 26, 80, 0, 0, 80, 79, 0, 15])
    island = bytes([9, 20, 59, 26, 0, 40, 40, 0, 0, 39, 15])
    layer = message(1, b"water") + message(2, b"\x18\x03" + message(4, outer + island))
    monkeypatch.setattr(poi_tiles, "_read_tile", lambda *args: message(3, layer))
    monkeypatch.setattr(
        poi_tiles, "_fractional_tile_position", lambda lat, lon, zoom: (lon / 4096, lat / 4096)
    )
    poi_tiles._water_polygons.cache_clear()
    try:
        assert poi_tiles.is_water("test", 14, 5, 5)
        assert not poi_tiles.is_water("test", 14, 20, 20)
        assert not poi_tiles.is_water("test", 14, 80, 80)
    finally:
        poi_tiles._water_polygons.cache_clear()


def test_shore_projection_prefers_trail_when_shores_are_close(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from knut_vandrar_backend.maps.geometry import distance
    from knut_vandrar_backend.overnights import location

    # The west bank is 15 m away. The trail is on the east bank, 23 m away.
    def between_banks(lat: float, lon: float, window: int) -> str:
        if -15 / 111_195 < lon < 23 / 111_195:
            return "water"

        return "land"

    monkeypatch.setattr(location, "_check", between_banks)
    now = when(17, 18)
    origin = [0.0, 0.0]
    nearest = location.project_to_land(origin, now)
    preferred = location.project_to_land(origin, now, trail_point=[0.001, 0.0])
    assert nearest is not None and nearest[0] < 0
    assert preferred is not None and preferred[0] > 0
    assert distance(origin, nearest) == pytest.approx(23, abs=0.5)
    assert distance(origin, preferred) == pytest.approx(31, abs=0.5)


def _northern_shore(lat: float, lon: float, window: int) -> str:
    if lat < 59.0002:
        return "water"

    return "land"


def test_water_stay_publishes_projected_land_without_a_poi(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from knut_vandrar_backend.overnights import location

    monkeypatch.setattr(location, "_check", _northern_shore)
    created = editor_client.post("/_test/published-hikes", json=_planned_payload())
    hike_id = UUID(created.json()["id"])
    first = fix(17, 18)
    with _db_session(editor_client) as db, db.begin():
        hike = db.get(Hike, hike_id)
        assert hike
        (stay,) = reconcile(db, hike, [first], when(18, 4), live=False)
        assert stay.location_status == "land"
        assert stay.latitude > 59.0002
        assert stay.manual is False
        assert stay.arrival_at == first.recorded_at


def test_first_provisional_marker_uses_kind_from_projected_land(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from knut_vandrar_backend.overnights import location, service

    monkeypatch.setattr(location, "_check", _northern_shore)

    def match(lat: float, lon: float, minute: int) -> poi.AccommodationMatch:
        assert lat > 59.0002

        return AccommodationType.SHELTER, "Shore shelter"

    monkeypatch.setattr(service, "resolve_accommodation", match)
    created = editor_client.post("/_test/published-hikes", json=_planned_payload())
    hike_id = UUID(created.json()["id"])
    with _db_session(editor_client) as db, db.begin():
        hike = db.get(Hike, hike_id)
        assert hike
        reconcile(db, hike, [fix(17, 18)], when(17, 20), live=True)

    (marker,) = editor_client.get(f"/api/hikes/{hike_id}/overnight-stays").json()
    assert marker["provisional_date"] == "2026-09-17"
    assert marker["location_status"] == "land"
    assert marker["accommodation_type"] == "shelter"
    assert marker["name"] == "Shore shelter"


def test_provisional_marker_waits_for_lookup_but_tent_is_valid_after_no_match(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from knut_vandrar_backend.overnights import service

    created = editor_client.post("/_test/published-hikes", json=_planned_payload())
    hike_id = UUID(created.json()["id"])
    path = f"/api/hikes/{hike_id}/overnight-stays"

    def calculate() -> None:
        with _db_session(editor_client) as db, db.begin():
            hike = db.get(Hike, hike_id)
            assert hike
            reconcile(db, hike, [fix(17, 18)], when(17, 20), live=True)

    monkeypatch.setattr(service, "resolve_accommodation", lambda *args: None)
    calculate()
    assert editor_client.get(path).json() == []
    assert len(editor_client.get(f"{path}/review").json()) == 1
    monkeypatch.setattr(service, "resolve_accommodation", lambda *args: poi.DEFAULT)
    calculate()
    (marker,) = editor_client.get(path).json()
    assert marker["accommodation_type"] == "tent"
    assert marker["provisional_date"] == "2026-09-17"


def test_emergency_poi_remains_selectable_but_does_not_classify_stay(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(poi, "tile_index", lambda day: ("test", 14))
    emergency = ([15.0, 59.0], {"subclass": "shelter", "name": "Gåsån"}, 13535072951)
    regular = ([15.0005, 59.0], {"subclass": "shelter", "name": "Regular shelter"}, 123)
    monkeypatch.setattr(poi, "read_poi_tile", lambda *args: (emergency,))
    assert [match.name for match in poi.nearby_pois(59.0, 15.0)] == ["Gåsån"]
    assert poi.match_accommodation(59.0, 15.0) == poi.DEFAULT

    monkeypatch.setattr(poi, "read_poi_tile", lambda *args: (emergency, regular))
    assert poi.match_accommodation(59.0, 15.0) == (
        AccommodationType.SHELTER,
        "Regular shelter",
    )
