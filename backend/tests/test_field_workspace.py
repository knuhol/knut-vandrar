"""Field initiation, lifecycle and overnight persistence regressions."""

from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from email.message import Message
from os import getenv
from threading import Barrier, Event
from time import monotonic, sleep
from typing import cast
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, text
from sqlalchemy.orm import sessionmaker

from knut_vandrar_backend.api import field, field_overnights, mapshare
from knut_vandrar_backend.database.base import Base
from knut_vandrar_backend.models.enums import AccommodationType, HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.overnight import OvernightStay
from knut_vandrar_backend.models.tracking import GarminPoint, GarminSettings
from knut_vandrar_backend.overnights import service
from knut_vandrar_backend.overnights.detect import candidates
from knut_vandrar_backend.overnights.poi import NearbyPoi
from knut_vandrar_backend.overnights.worker import advance_hike
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking import connection, worker
from knut_vandrar_backend.tracking.garmin import Fix
from tests.helpers import _db_session, _planned_payload

FIELD = "/api/admin/field"
TEST = "/api/settings/mapshare/connection-test"


def start_body(client: TestClient) -> dict[str, str]:
    return {"configuration_revision": client.get(FIELD).json()["configuration_revision"]}


def fix(at: datetime, longitude: float = 15) -> Fix:
    return Fix(at.isoformat(), at, at, {"valid": True, "coordinates": [longitude, 59]})


def record(hike_id: UUID, observed: Fix) -> GarminPoint:
    return GarminPoint(
        hike_id=hike_id,
        source_id=observed.source_id,
        recorded_at=observed.recorded_at,
        retrieved_at=observed.recorded_at,
        data=observed.data,
    )


def test_field_detect_now_keeps_the_early_stay_in_the_standard_review(client: TestClient) -> None:
    hike_id = UUID(client.post("/_test/published-hikes", json=_planned_payload()).json()["id"])
    path = f"{FIELD}/{hike_id}/nights"
    now = datetime.now(UTC)
    arrival = now - timedelta(minutes=2)
    with _db_session(client) as db, db.begin():
        hike = db.get(Hike, hike_id)
        assert hike is not None
        hike.status = HikeStatus.ONGOING
        hike.actual_start_at = arrival

    assert client.post(f"{path}/detect", headers={"Authorization": ""}).status_code == 401
    assert client.post(f"{path}/detect").status_code == 409
    with _db_session(client) as db, db.begin():
        hike = db.get(Hike, hike_id)
        assert hike is not None
        db.add(record(hike_id, fix(arrival)))
        db.flush()
        advance_hike(db, hike, now)
    assert client.get(FIELD).json()["ongoing"]["attention"] == []

    assert client.post(f"{path}/detect").status_code == 204
    (night,) = client.get(FIELD).json()["ongoing"]["attention"]
    assert not night["confirmed"]
    assert night["has_detection_location"]
    assert client.post(f"{path}/detect").status_code == 409
    with _db_session(client) as db, db.begin():
        hike = db.get(Hike, hike_id)
        assert hike is not None
        advance_hike(db, hike, now + timedelta(minutes=1))
    (current,) = client.get(FIELD).json()["ongoing"]["attention"]
    assert current["id"] == night["id"]
    assert (
        client.put(
            f"{path}/{night['id']}",
            json={"revision": current["revision"], "accommodation_type": "tent", "name": "Camp"},
        ).status_code
        == 204
    )
    ongoing = client.get(FIELD).json()["ongoing"]
    assert ongoing["attention"] == []
    assert ongoing["recorded_nights"] == 1
    assert ongoing["last_night"]["name"] == "Camp"
    assert ongoing["has_active_night"]
    response = client.post(f"{path}/detect")
    assert response.status_code == 409
    assert response.json()["detail"] == "An overnight stay is already active."


@pytest.mark.usefixtures("mapshare_ready")
def test_field_poll_health_recovers_without_changing_last_point(client: TestClient) -> None:
    now = datetime.now(UTC)
    with _db_session(client) as db, db.begin():
        hike = Hike(status=HikeStatus.ONGOING, actual_start_at=now - timedelta(hours=1))
        db.add(hike)
        db.flush()
        hike_id = hike.id
        db.add(record(hike_id, fix(now - timedelta(minutes=22))))
        config = db.get(GarminSettings, 1)
        assert config is not None
        config.active = False
        password = config.password

    def tracking_read() -> dict[str, str | int | None]:
        return cast(dict[str, str | int | None], client.get(FIELD).json()["ongoing"]["tracking"])

    waiting = tracking_read()
    assert waiting["polling_health"] == "waiting"
    with _db_session(client) as db, db.begin():
        config = db.get(GarminSettings, 1)
        assert config is not None
        config.poll_target = connection.poll_target(password, str(hike_id))
        config.poll_attempted_at = now
        config.poll_error = "The MapShare feed timed out."
    failed = tracking_read()
    assert failed["polling_health"] == "failed"
    assert failed["poll_error"] == "The MapShare feed timed out."
    assert failed["last_point"] == waiting["last_point"]
    with _db_session(client) as db, db.begin():
        config = db.get(GarminSettings, 1)
        assert config is not None
        config.poll_attempted_at = now - timedelta(hours=1)
        config.poll_error = None
    assert tracking_read()["polling_health"] == "stale"
    with _db_session(client) as db, db.begin():
        config = db.get(GarminSettings, 1)
        assert config is not None
        config.poll_attempted_at = config.poll_succeeded_at = now
    recovered = tracking_read()
    assert recovered["polling_health"] == "healthy"
    assert recovered["poll_error"] is None
    assert recovered["last_point"] == waiting["last_point"]
    assert client.get(f"/api/hikes/{hike_id}/tracking-progress").json()["status"] == "stopped"


@pytest.mark.usefixtures("mapshare_ready")
def test_field_start_gates_and_eligible_order(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    late = client.post("/_test/published-hikes", json=_planned_payload()).json()["id"]
    early = client.post(
        "/_test/published-hikes", json=_planned_payload(planned_start_at="2026-02-01T10:00:00Z")
    ).json()["id"]
    with _db_session(client) as db, db.begin():
        draft = Hike(id=uuid4(), status=HikeStatus.PLANNED, published=False)
        undated = Hike(id=uuid4(), status=HikeStatus.PLANNED, published=True)
        ended = Hike(id=uuid4(), status=HikeStatus.ABORTED, published=True)
        db.add_all([draft, undated, ended])
        draft_id, undated_id, ended_id = str(draft.id), str(undated.id), str(ended.id)
    assert client.get(FIELD, headers={"Authorization": ""}).status_code == 401
    assert client.get(FIELD).headers["cache-control"] == "private, no-store"
    assert [hike["id"] for hike in client.get(FIELD).json()["planned"]] == [early, late, undated_id]
    url = f"{FIELD}/{late}/start"
    assert client.post(url, json=start_body(client)).status_code == 409
    assert client.put(FIELD + "/discovery", json={"armed": True}).status_code == 409
    assert client.post(TEST).json()["status"] == "empty"
    assert client.get(FIELD).json()["ongoing"] is None
    for ineligible in (draft_id, ended_id):
        assert (
            client.post(f"{FIELD}/{ineligible}/start", json=start_body(client)).status_code == 409
        )

    stamp = datetime.now(UTC) - timedelta(hours=1)
    with _db_session(client) as db, db.begin():
        config = db.get(GarminSettings, 1)
        assert config is not None
        connection.remember_verification(
            config, connection.MapShareConnection(status="empty", tested_at=stamp), field_test=True
        )
    assert client.post(url, json=start_body(client)).status_code == 409
    assert client.post(TEST).is_success
    original_revision = start_body(client)
    assert client.put(
        "/api/settings/mapshare",
        json={"password": "fixture", "active": False, "tracking_interval_minutes": 15},
    ).is_success
    assert client.get(FIELD).json()["test"]["valid_until"] is None
    assert client.post(url, json=original_revision).status_code == 409
    assert client.post(TEST).is_success

    def failed(*_: object) -> list[Fix]:
        raise TimeoutError

    with monkeypatch.context() as unavailable:
        unavailable.setattr(connection, "fetch_fixes", failed)
        assert client.post(url, json=start_body(client)).status_code == 409
        assert client.get(FIELD).json()["ongoing"] is None
        discovery = {"armed": True, **start_body(client)}
        assert client.put(FIELD + "/discovery", json=discovery).status_code == 409
        assert client.post(TEST).json()["status"] == "feed_failed"
    assert client.post(url, json=start_body(client)).status_code == 409
    assert client.post(TEST).is_success
    armed = client.put(FIELD + "/discovery", json={"armed": True, **start_body(client)}).json()[
        "armed_at"
    ]
    assert client.post(url, json=start_body(client)).status_code == 409
    with _db_session(client) as db, db.begin():
        config = db.get(GarminSettings, 1)
        assert config is not None
        connection.remember_verification(
            config, connection.MapShareConnection(status="empty", tested_at=stamp), field_test=True
        )
    assert client.get(FIELD).json()["discovery"]["armed_at"] == armed
    assert client.put(
        FIELD + "/discovery", json={"armed": False, "expected_armed_at": armed}
    ).is_success
    assert client.post(TEST).is_success
    start_before = datetime.now(UTC)
    assert client.post(url, json=start_body(client)).status_code == 204
    snapshot = client.get(FIELD).json()["ongoing"]
    assert snapshot["id"] == late and snapshot["tracking"] == {
        "polling_health": "waiting",
        "poll_error": None,
        "last_point": None,
        "interval_minutes": 15,
    }
    assert snapshot["last_night"] is None and snapshot["stages"] is None
    assert client.post(f"{FIELD}/{early}/start", json=start_body(client)).status_code == 409
    with _db_session(client) as db, db.begin():
        hike = db.get(Hike, UUID(late))
        assert hike and hike.actual_start_at and hike.published
        started = hike.actual_start_at.replace(tzinfo=UTC)
        assert start_before <= started <= datetime.now(UTC)
        db.add(record(hike.id, fix(started + timedelta(minutes=1))))
        db.flush()
        monkeypatch.setattr(service, "resolve_accommodation", lambda *_: None)
        advance_hike(db, hike, started + timedelta(minutes=2))
        assert hike.actual_start_at.replace(tzinfo=UTC) == started


@pytest.mark.parametrize("terminal", ["completed", "aborted"])
@pytest.mark.parametrize("field_workspace", [True, False])
@pytest.mark.parametrize("fails", [True, False])
def test_field_finish_preserves_observations_and_unreviewed_stays(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    terminal: str,
    field_workspace: bool,
    fails: bool,
) -> None:
    from urllib.error import HTTPError

    from knut_vandrar_backend.models.hike import HikeTranslation

    monkeypatch.setattr(service, "resolve_accommodation", lambda *_: None)
    monkeypatch.setattr(worker, "settings", replace(settings, garmin_mapshare_username="fixture"))
    start = datetime.now(UTC) - timedelta(hours=4)
    night_id, hike_id = uuid4(), uuid4()
    night_date = start.date().isoformat()
    previous = fix(start + timedelta(hours=2, minutes=10))
    last = fix(start + timedelta(hours=2, minutes=20), 15.01)
    windows: list[tuple[datetime, datetime]] = []

    def retrieve(_url: str, _password: str, since: datetime, end: datetime) -> list[Fix]:
        windows.append((since, end))
        if fails:
            raise HTTPError("https://example.test", 429, "Too Many Requests", Message(), None)
        return [previous, last, fix(end + timedelta(minutes=5))]

    monkeypatch.setattr(worker, "fetch_fixes", retrieve)
    with _db_session(client) as db, db.begin():
        db.add(Hike(id=hike_id, status=HikeStatus.ONGOING, actual_start_at=start, published=False))
        db.add(GarminSettings(id=1, password="fixture"))
        db.flush()
        db.add_all(
            [
                record(hike_id, fix(start + timedelta(hours=2))),
                record(hike_id, previous),
                HikeTranslation(
                    hike_id=hike_id,
                    locale_code="en",
                    slug="fixture",
                    title="Walk",
                    summary_markdown="",
                ),
            ]
        )
        db.add(
            OvernightStay(
                id=night_id,
                hike_id=hike_id,
                latitude=59,
                longitude=15,
                accommodation_type="tent",
                overnight_dates=[],
                provisional_date=night_date,
                stationary_since=start + timedelta(hours=2),
                arrival_at=start + timedelta(hours=2),
                location_status="land",
            )
        )
    before = datetime.now(UTC)
    if field_workspace:
        result = client.post(f"{FIELD}/{hike_id}/finish", json={"status": terminal})
        assert (
            client.post(f"{FIELD}/{hike_id}/finish", json={"status": terminal}).status_code == 409
        )
    else:
        result = client.put(
            f"/api/hikes/{hike_id}",
            json=_planned_payload(
                status=terminal,
                actual_start_at=start.isoformat(),
                actual_end_at=before.isoformat(),
            ),
        )
    assert result.status_code == 200, result.text
    error = result.json()["final_mapshare_error"]
    assert "429" in error if fails else error is None
    assert len(windows) == 1
    assert client.get(FIELD).json()["ongoing"] is None
    with _db_session(client) as db:
        hike = db.get(Hike, hike_id)
        stay = db.get(OvernightStay, night_id)
        assert hike and hike.actual_start_at and hike.actual_end_at and not hike.published
        assert hike.status == terminal
        expected_start = (
            start if field_workspace or terminal == "aborted" else start + timedelta(hours=2)
        )
        assert hike.actual_start_at.replace(tzinfo=UTC) == expected_start
        end = hike.actual_end_at.replace(tzinfo=UTC)
        if field_workspace or terminal == "aborted":
            assert before <= end <= datetime.now(UTC)
        else:
            assert end == (previous if fails else last).recorded_at
        assert stay and stay.provisional_date == night_date and stay.departure_at is None
        assert len(db.scalars(select(GarminPoint).where(GarminPoint.hike_id == hike_id)).all()) == (
            2 if fails else 3
        )


def test_after_midnight_arrival_and_departure_same_local_date() -> None:
    zone = ZoneInfo("Europe/Stockholm")
    arrival = datetime(2026, 9, 18, 2, tzinfo=zone).astimezone(UTC)
    departure = datetime(2026, 9, 18, 5, 15, tzinfo=zone).astimezone(UTC)
    observed = [fix(arrival), fix(departure, 15.01)]
    (preliminary,) = candidates(
        observed[:1], arrival + timedelta(hours=1), zone, live=True, field_boundaries=True
    )
    (confirmed,) = candidates(observed, departure, zone, live=True, field_boundaries=True)
    assert preliminary.provisional and not confirmed.provisional
    assert preliminary.day == confirmed.day
    assert confirmed.departure is not None
    assert confirmed.arrival.astimezone(zone).date() == confirmed.departure.astimezone(zone).date()


def test_early_and_confirmed_detections_on_the_same_date_share_a_number(
    client: TestClient,
) -> None:
    zone = ZoneInfo("Europe/Stockholm")
    arrival = datetime(2026, 9, 17, 20, tzinfo=zone).astimezone(UTC)
    next_location = arrival + timedelta(hours=5)
    now = next_location + timedelta(minutes=5)
    with _db_session(client) as db, db.begin():
        hike = Hike(
            id=uuid4(), status=HikeStatus.ONGOING, time_zone=zone.key, actual_start_at=arrival
        )
        db.add(hike)
        db.flush()
        confirmed, provisional = service.reconcile(
            db,
            hike,
            [fix(arrival), fix(next_location, 15.01), fix(now, 15.01)],
            now,
            live=True,
            field_boundaries=True,
            detect_now=True,
        )
        assert confirmed.overnight_dates == ["2026-09-17"]
        assert confirmed.provisional_date is None
        assert (confirmed.longitude, confirmed.latitude) == (15, 59)
        assert provisional.provisional_date == "2026-09-17"
        assert [night.number for night, _, _ in field_overnights.field_nights(db, hike)] == [1, 1]


def test_field_night_numbers_keep_gaps_after_rejection(client: TestClient) -> None:
    hike_id = uuid4()
    zone = ZoneInfo("Europe/Stockholm")
    local_start = datetime(2026, 10, 24, 0, 15, tzinfo=zone)
    with _db_session(client) as db, db.begin():
        hike = Hike(
            id=hike_id,
            status=HikeStatus.ONGOING,
            actual_start_at=local_start.astimezone(UTC),
            time_zone=zone.key,
        )
        db.add(hike)
        for day, longitude in ((24, 15), (26, 15.1), (27, 15.2), (27, 15.3)):
            db.add(
                OvernightStay(
                    hike_id=hike_id,
                    latitude=59,
                    longitude=longitude,
                    accommodation_type="tent",
                    overnight_dates=[f"2026-10-{day}"],
                )
            )
    ongoing = client.get(FIELD).json()["ongoing"]
    assert [night["number"] for night in ongoing["attention"]] == [4, 4, 3, 1]
    assert ongoing["recorded_nights"] == 3
    third_night = ongoing["attention"][2]
    assert (
        client.delete(
            f"{FIELD}/{hike_id}/nights/{third_night['id']}",
            params={"revision": third_night["revision"]},
        ).status_code
        == 204
    )
    ongoing = client.get(FIELD).json()["ongoing"]
    assert [night["number"] for night in ongoing["attention"]] == [4, 4, 1]
    assert ongoing["recorded_nights"] == 2
    assert (
        client.post(
            f"/api/hikes/{hike_id}/overnight-stays",
            json={
                "overnight_dates": ["2026-10-26"],
                "latitude": 59,
                "longitude": 15.15,
                "accommodation_type": "tent",
            },
        ).status_code
        == 201
    )
    with _db_session(client) as db:
        saved = db.get(Hike, hike_id)
        assert saved is not None
        assert [night.number for night, _, _ in field_overnights.field_nights(db, saved)] == [
            1,
            3,
            4,
            4,
        ]


def test_rejecting_a_grouped_night_preserves_the_other_night(client: TestClient) -> None:
    start = datetime(2026, 9, 17, 18, tzinfo=UTC)
    end = start + timedelta(days=2)
    hike_id = uuid4()
    observed = [fix(start), fix(end)]
    with _db_session(client) as db, db.begin():
        hike = Hike(id=hike_id, status=HikeStatus.ONGOING, actual_start_at=start, published=True)
        db.add(hike)
        db.flush()
        (grouped,) = service.reconcile(db, hike, observed, end, live=True)
        assert grouped.overnight_dates == ["2026-09-17", "2026-09-18"]

    latest, oldest = client.get(FIELD).json()["ongoing"]["attention"]
    path = f"{FIELD}/{hike_id}/nights/{latest['id']}"
    assert client.post(f"{FIELD}/{hike_id}/nights/detect").status_code == 409
    assert client.delete(path, params={"revision": "stale"}).status_code == 409
    assert client.delete(path, params={"revision": latest["revision"]}).status_code == 204
    with _db_session(client) as db, db.begin():
        saved = db.get(Hike, hike_id)
        assert saved is not None
        (visible,) = service.reconcile(db, saved, observed, end, live=True)
        assert visible.overnight_dates == ["2026-09-17"]
    ongoing = client.get(FIELD).json()["ongoing"]
    assert [night["id"] for night in ongoing["attention"]] == [oldest["id"]]
    assert ongoing["recorded_nights"] == 1


def test_rejected_provisional_stay_does_not_block_another_location(client: TestClient) -> None:
    zone = ZoneInfo("Europe/Stockholm")
    start = datetime(2026, 9, 17, 20, tzinfo=zone).astimezone(UTC)
    move = start + timedelta(hours=5)
    later = move + timedelta(minutes=5)
    hike_id = uuid4()
    with _db_session(client) as db, db.begin():
        hike = Hike(id=hike_id, status=HikeStatus.ONGOING, time_zone=zone.key)
        db.add(hike)
        db.flush()
        service.reconcile(db, hike, [fix(start)], start, live=True, detect_now=True)
    (provisional,) = client.get(FIELD).json()["ongoing"]["attention"]
    path = f"{FIELD}/{hike_id}/nights/{provisional['id']}"
    assert client.delete(path, params={"revision": provisional["revision"]}).status_code == 204
    with _db_session(client) as db, db.begin():
        saved = db.get(Hike, hike_id)
        assert saved is not None
        assert not service.reconcile(db, saved, [fix(start)], start, live=True, detect_now=True)
        (next_stay,) = service.reconcile(
            db,
            saved,
            [fix(start), fix(move, 15.01), fix(later, 15.01)],
            later,
            live=True,
            field_boundaries=True,
            detect_now=True,
        )
        assert next_stay.provisional_date == "2026-09-17"
        assert next_stay.longitude == 15.01


@pytest.mark.parametrize("first_review", ["after_departure", "before_departure", "with_correction"])
def test_tracking_retains_each_automatically_confirmed_night_until_review(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, first_review: str
) -> None:
    monkeypatch.setattr(service, "check_location", lambda *_: "land")
    monkeypatch.setattr(service, "resolve_accommodation", lambda *_: None)
    arrival = datetime(2026, 9, 18, 2, tzinfo=UTC)
    departure = arrival + timedelta(hours=31)
    hike_id = uuid4()
    with _db_session(client) as db, db.begin():
        db.add(
            Hike(id=hike_id, status=HikeStatus.ONGOING, actual_start_at=arrival, time_zone="UTC")
        )
        db.flush()
        db.add(record(hike_id, fix(arrival)))

    def advance(at: datetime) -> list[field_overnights.FieldNight]:
        with _db_session(client) as db, db.begin():
            hike = db.get(Hike, hike_id)
            assert hike is not None
            advance_hike(db, hike, at)
        return [
            field_overnights.FieldNight.model_validate(item)
            for item in client.get(FIELD).json()["ongoing"]["attention"]
        ]

    def review(night: field_overnights.FieldNight, name: str | None) -> None:
        assert client.put(
            f"{FIELD}/{hike_id}/nights/{night.id}",
            json={
                "revision": night.revision,
                "accommodation_type": night.accommodation_type,
                "name": name,
            },
        ).is_success

    (provisional,) = advance(arrival + timedelta(hours=1))
    assert not provisional.confirmed and provisional.ongoing
    (first,) = advance(arrival + timedelta(hours=3))
    assert first.id == provisional.id and first.confirmed and first.ongoing

    second_morning = arrival + timedelta(hours=26)
    second, first = advance(second_morning)
    assert [night.date.isoformat() for night in (second, first)] == ["2026-09-18", "2026-09-17"]
    assert first.id == provisional.id
    assert all(night.confirmed and night.attention and night.ongoing for night in (first, second))
    with _db_session(client) as db, db.begin():
        (grouped,) = service.read_stays(db, hike_id)
        assert service.reviewed_nights(grouped) == set()

    if first_review != "after_departure":
        name = "Corrected camp" if first_review == "with_correction" else first.name
        review(first, name)
        assert [night.id for night in advance(second_morning + timedelta(minutes=5))] == [second.id]

    with _db_session(client) as db, db.begin():
        db.add(record(hike_id, fix(departure, 15.01)))

    now = departure + timedelta(hours=4)
    current, *completed = advance(now)
    assert not current.confirmed
    expected_ids = [second.id, first.id] if first_review == "after_departure" else [second.id]
    assert [night.id for night in completed] == expected_ids
    assert all(night.confirmed and not night.ongoing for night in completed)
    for night in completed:
        review(night, night.name)
        assert expected_ids.pop(0) == night.id
        assert [remaining.id for remaining in advance(now + timedelta(minutes=5))] == [
            current.id,
            *expected_ids,
        ]

    with _db_session(client) as db:
        hike = db.get(Hike, hike_id)
        assert hike is not None
        nights = field_overnights.field_nights(db, hike)
        reviewed = {night.id: night for night, _, evidence in nights if evidence.get("reviewed_at")}
        assert set(reviewed) == {first.id, second.id}
        assert all(
            night.departure_at == departure and not night.ongoing for night in reviewed.values()
        )
        if first_review == "with_correction":
            assert reviewed[first.id].name == "Corrected camp"


def test_overnight_attention_and_explicit_snap(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(service, "resolve_accommodation", lambda *_: None)
    start = datetime(2026, 9, 17, 17, tzinfo=UTC)
    first = start + timedelta(days=2)
    hike_id = uuid4()
    with _db_session(client) as db, db.begin():
        hike = Hike(id=hike_id, status=HikeStatus.ONGOING, actual_start_at=start, published=True)
        db.add(hike)
        db.flush()
        service.reconcile(
            db,
            hike,
            [fix(start), fix(first, 15.1)],
            first + timedelta(hours=1),
            live=True,
            field_boundaries=True,
        )

    def attention() -> list[field_overnights.FieldNight]:
        data = client.get(FIELD).json()["ongoing"]["attention"]
        return [field_overnights.FieldNight.model_validate(item) for item in data]

    current, latest, oldest = attention()
    assert not current.confirmed and latest.confirmed and oldest.confirmed
    assert [current.number, latest.number, oldest.number] == [3, 2, 1]
    matches = [NearbyPoi(59, 15.1002, "Hut", AccommodationType.SHELTER, 11)]

    def nearby(lat: float, lon: float) -> list[NearbyPoi]:
        assert (lat, lon) == (59, 15.1)
        return matches

    monkeypatch.setattr(field_overnights, "nearby_pois", nearby)
    path = f"{FIELD}/{hike_id}/nights/{current.id}"
    assert client.get(path + "/pois", headers={"Authorization": ""}).status_code == 401
    assert client.get(path + "/pois").json()[0]["name"] == "Hut"
    matches.clear()
    assert client.get(path + "/pois").json() == []
    matches.extend(
        [
            NearbyPoi(59, 15.1002, "Hut", AccommodationType.SHELTER, 11),
            NearbyPoi(59, 15.1004, "Camp", AccommodationType.TENT, 22),
        ]
    )
    assert [poi["name"] for poi in client.get(path + "/pois").json()] == ["Hut", "Camp"]
    review = {"revision": current.revision, "accommodation_type": "tent", "name": "My camp"}
    assert client.put(path, json={**review, "revision": "stale"}).status_code == 409
    assert (
        client.put(path, json={**review, "snap": {"latitude": 59, "longitude": 15.2}}).status_code
        == 422
    )
    assert (
        client.put(
            path, json={**review, "snap": {"latitude": 59, "longitude": 15.1002}}
        ).status_code
        == 204
    )
    assert [night.id for night in attention()] == [latest.id, oldest.id]
    latest_path = f"{FIELD}/{hike_id}/nights/{latest.id}"
    assert (
        client.put(
            latest_path,
            json={
                "revision": latest.revision,
                "accommodation_type": "tent",
                "name": "Previous camp",
            },
        ).status_code
        == 204
    )
    with _db_session(client) as db, db.begin():
        saved_hike = db.get(Hike, hike_id)
        assert saved_hike is not None
        leave = first + timedelta(hours=4)
        service.reconcile(
            db,
            saved_hike,
            [fix(start), fix(first, 15.1), fix(leave, 15.2)],
            leave,
            live=True,
            field_boundaries=True,
        )
        stays = service.read_stays(db, hike_id)
        corrected = next(stay for stay in stays if stay.name == "My camp")
        assert corrected.longitude == 15.1002 and corrected.accommodation_type == "tent"
        assert corrected.departure_at and corrected.departure_at.replace(tzinfo=UTC) == leave
        assert corrected.field_nights and corrected.field_nights["2026-09-19"]["detected"] == [
            15.1,
            59,
        ]
        assert next(stay for stay in stays if stay.name == "Previous camp").longitude == 15
    assert [night.id for night in attention()] == [oldest.id]


def test_native_postgres_tracking_races(monkeypatch: pytest.MonkeyPatch) -> None:
    url = getenv("KV45_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Set KV45_TEST_POSTGRES_URL to a disposable PostgreSQL database")
    isolated = "kv45_" + uuid4().hex
    admin = create_engine(url)
    with admin.begin() as conn:
        conn.execute(text(f"CREATE SCHEMA {isolated}"))
    engine = create_engine(url, connect_args={"options": f"-csearch_path={isolated}"})
    factory = sessionmaker(bind=engine, autoflush=False)
    configured = replace(settings, garmin_mapshare_username="field-fixture")
    monkeypatch.setattr(mapshare, "settings", configured)
    monkeypatch.setattr(connection, "settings", configured)
    monkeypatch.setattr(connection, "fetch_fixes", lambda *_: [])
    monkeypatch.setattr(worker, "settings", configured)
    monkeypatch.setattr(worker, "SessionLocal", factory)
    try:
        Base.metadata.create_all(engine)
        ids = uuid4(), uuid4()
        with factory.begin() as db:
            config = GarminSettings(id=1, password="fixture", tracking_interval_minutes=10)
            db.add_all(
                [
                    config,
                    *(Hike(id=item, status=HikeStatus.PLANNED, published=True) for item in ids),
                ]
            )
            connection.remember_verification(
                config, connection.verify_connection("fixture"), field_test=True
            )
            revision = connection.field_test_revision(config)
        start = field.StartFieldHike(configuration_revision=revision)
        gate = Barrier(2, timeout=5)

        def competing(item: UUID, arm: bool = False) -> int:
            with factory() as db:
                gate.wait()
                try:
                    if arm:
                        mapshare.change_discovery(
                            mapshare.DiscoverySetting(armed=True, configuration_revision=revision),
                            db,
                            field=True,
                        )
                    else:
                        field.start_field_hike(item, start, db)
                except HTTPException as error:
                    return error.status_code
                return 200

        with ThreadPoolExecutor(max_workers=2) as threads:
            assert sorted(threads.map(competing, ids)) == [200, 409]
            with factory() as db:
                active = db.scalars(select(Hike.id).where(Hike.status == HikeStatus.ONGOING)).one()
                active_hike = db.get(Hike, active)
                assert active_hike is not None and active_hike.actual_start_at is not None
                when = active_hike.actual_start_at
            fetching, release = Event(), Event()
            calls = []

            def delayed_poll(*_: object) -> list[Fix]:
                calls.append(True)
                if len(calls) == 2:
                    return [fix(when), fix(when + timedelta(microseconds=1), 15.01)]
                fetching.set()
                assert release.wait(5)
                return [fix(when)]

            monkeypatch.setattr(worker, "fetch_fixes", delayed_poll)
            polling = threads.submit(worker.poll)
            assert fetching.wait(5)

            def finish() -> None:
                with factory() as db:
                    field.finish_field_hike(
                        active, field.FinishFieldHike(status=HikeStatus.COMPLETED), db
                    )

            finishing = threads.submit(finish)
            deadline = monotonic() + 5
            with factory() as db:
                while not db.scalar(
                    text(
                        "SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted)"
                    )
                ):
                    assert monotonic() < deadline, "Field completion never waited on the poller"
                    sleep(0.02)
            release.set()
            polling.result(timeout=5)
            finishing.result(timeout=5)
            with factory.begin() as db:
                completed = db.get(Hike, active)
                assert completed is not None and completed.status == HikeStatus.COMPLETED
                assert len(calls) == 2
                assert (
                    len(db.scalars(select(GarminPoint).where(GarminPoint.hike_id == active)).all())
                    == 2
                )
                for item in ids:
                    reset = db.get(Hike, item)
                    assert reset is not None
                    reset.status = HikeStatus.PLANNED
            starting = threads.submit(competing, ids[0])
            arming = threads.submit(competing, ids[1], True)
            assert sorted([starting.result(timeout=5), arming.result(timeout=5)]) == [200, 409]
            with factory() as db:
                saved_config = db.get(GarminSettings, 1)
                assert saved_config is not None
                ongoing = list(db.scalars(select(Hike.id).where(Hike.status == HikeStatus.ONGOING)))
                assert len(ongoing) <= 1
                assert bool(ongoing) != bool(saved_config.armed_at)
    finally:
        engine.dispose()
        with admin.begin() as conn:
            conn.execute(text(f"DROP SCHEMA {isolated} CASCADE"))
        admin.dispose()
