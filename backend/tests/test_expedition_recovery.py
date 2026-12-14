"""Cross the provider's retention boundary without inventing fixes or bridging a gap."""

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend.api import field, mapshare
from knut_vandrar_backend.hikes import reconcile
from knut_vandrar_backend.hikes.automation import protect, protected
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tracking import GarminPoint, GarminSettings
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking import connection, worker
from knut_vandrar_backend.tracking.garmin import Fix


def test_recovery_after_feed_expiry_and_final_field_read(
    migrated_postgres: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    start = datetime(2026, 10, 16, tzinfo=UTC)
    recovery = datetime(2026, 10, 25, 1, 30, tzinfo=UTC)
    retention = timedelta(hours=2)
    interval = timedelta(minutes=2)
    now = start + interval
    ledger = {
        "committed": (now, 15.0),
        "expired": (start + timedelta(days=3), 15.1),
        "first-0230": (recovery - timedelta(hours=1), 15.0),
        "before-jump": (recovery - timedelta(minutes=10), 15.001),
        "jump": (recovery - timedelta(minutes=8), 45.0),
        "after-jump": (recovery - timedelta(minutes=5), 15.002),
        "invalid": (recovery - timedelta(minutes=3), None),
        "second-0230": (recovery, 15.004),
        "final": (recovery + 3 * interval, 15.006),
    }

    class Clock:
        @staticmethod
        def now(tz: object) -> datetime:
            return now

    def fetch(url: str, password: str, since: datetime, end: datetime) -> list[Fix]:
        if start + interval < now < recovery:
            raise TimeoutError

        available = []
        for key, (at, lon) in ledger.items():
            if not max(now - retention, since) <= at <= end:
                continue

            coordinates = None
            if lon is not None:
                coordinates = [lon, 59]

            available.append(
                Fix(key, at, now, {"valid": lon is not None, "coordinates": coordinates})
            )

        return list(reversed(available)) + available[:1]

    configured = replace(settings, garmin_mapshare_username="fixture", garmin_poll_seconds=120)
    for module in (worker, connection, mapshare):
        monkeypatch.setattr(module, "settings", configured)

    for module in (worker, field, mapshare):
        monkeypatch.setattr(module, "datetime", Clock)

    monkeypatch.setattr(worker, "fetch_fixes", fetch)
    monkeypatch.setattr(worker, "SessionLocal", migrated_postgres)
    monkeypatch.setattr(reconcile, "nearby_place", lambda *_: None)
    with migrated_postgres.begin() as db:
        db.add(GarminSettings(id=1, password="fixture", armed_at=start))

    worker.poll()
    with migrated_postgres.begin() as db:
        hike = db.scalars(select(Hike)).one()
        hike_id = hike.id
        assert hike.status == HikeStatus.ONGOING and hike.published
        assert db.get_one(GarminSettings, 1).armed_at is None
        hike.actual_start_at = start
        protect(hike, "actual_start")
        committed = db.scalars(select(GarminPoint)).one()
        original = (committed.recorded_at, committed.retrieved_at, committed.data)

    now += interval
    worker.poll()
    with migrated_postgres() as db:
        polling = mapshare.get_operations(db).polling
        assert polling.outcome == "feed_failed"
        assert polling.covered_until == start + interval

    # The first seven-day read is empty. Catch up across overlapping windows.
    now = recovery
    worker.poll()
    with migrated_postgres() as db:
        polling = mapshare.get_operations(db).polling
        assert polling.outcome == "empty"
        assert polling.covered_until == start + timedelta(days=7)

    now += interval
    worker.poll()
    with migrated_postgres() as db:
        polling = mapshare.get_operations(db).polling
        assert polling.outcome == "received" and polling.covered_until == now
        retained = {key for key, (at, _) in ledger.items() if now - retention <= at <= now}
        assert set(db.scalars(select(GarminPoint.source_id))) == {"committed"} | retained

    # Re-reading the same observations advances the cursor without claiming a new fix.
    now += interval
    worker.poll()
    with migrated_postgres() as db:
        polling = mapshare.get_operations(db).polling
        assert polling.outcome == "empty" and polling.covered_until == now

    # A new observation arrives between the last regular poll and the finish action.
    now += interval
    with migrated_postgres() as db:
        result = field.finish_field_hike(
            hike_id, field.FinishFieldHike(status=HikeStatus.COMPLETED), db
        )
        assert result.final_mapshare_error is None

    worker.poll()
    with migrated_postgres() as db:
        hike = db.scalars(select(Hike)).one()
        assert hike.id == hike_id and hike.status == HikeStatus.COMPLETED
        assert protected(hike, "actual_start") and hike.actual_start_at == start
        assert hike.actual_end_at == now
        points = {row.source_id: row for row in db.scalars(select(GarminPoint))}
        assert set(points) == ledger.keys() - {"expired"}
        assert all(point.recorded_at == ledger[key][0] for key, point in points.items())
        first = points["committed"]
        assert (first.recorded_at, first.retrieved_at, first.data) == original
        zone = ZoneInfo("Europe/Stockholm")
        assert points["first-0230"].recorded_at.astimezone(zone).fold == 0
        assert points["second-0230"].recorded_at.astimezone(zone).fold == 1
        # Only the two short steps after the jump contribute. No elevation was supplied.
        assert hike.distance_km == Decimal("0.23")
        assert hike.ascent_m is None


def test_late_fix_on_the_first_mapshare_second_survives_every_read(
    migrated_postgres: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    activation = datetime(2026, 10, 1, 1, 30, 0, 500000, tzinfo=UTC)
    now = activation + timedelta(days=5)
    configured = replace(settings, garmin_mapshare_username="fixture")
    expected = iter(("before-arm", "discovery", "ongoing", "final"))

    class Clock:
        @staticmethod
        def now(tz: object) -> datetime:
            return now

    def upstream(url: str, password: str, since: datetime, end: datetime) -> list[Fix]:
        # MapShare d1 omits microseconds. The provider includes that whole second.
        return [
            Fix(
                next(expected),
                since.replace(microsecond=0),
                now,
                {"valid": True, "coordinates": [15, 59]},
            )
        ]

    monkeypatch.setattr(worker, "settings", configured)
    monkeypatch.setattr(worker, "datetime", Clock)
    monkeypatch.setattr(worker, "fetch_fixes", upstream)
    monkeypatch.setattr(worker, "SessionLocal", migrated_postgres)
    with migrated_postgres.begin() as db:
        db.add(GarminSettings(id=1, password="exercise", armed_at=activation))

    worker.poll()
    with migrated_postgres() as db:
        assert db.get_one(GarminSettings, 1).armed_at == activation
        assert db.get_one(GarminSettings, 1).discovery_cursor == now
        assert db.scalar(select(Hike.id)) is None

    for source in ("discovery", "ongoing", "final"):
        boundary = (now - worker.OVERLAP).replace(microsecond=0)
        now += timedelta(seconds=configured.garmin_poll_seconds)
        if source == "final":
            with migrated_postgres.begin() as db:
                hike = db.scalars(select(Hike)).one()
                assert (
                    worker.retrieve_final_points(db, hike, db.get_one(GarminSettings, 1), now)
                    is None
                )
        else:
            worker.poll()

        with migrated_postgres() as db:
            point = db.scalars(select(GarminPoint).where(GarminPoint.source_id == source)).one()
            assert point.recorded_at == boundary
            assert point.hike_id == db.scalars(select(Hike.id)).one()
