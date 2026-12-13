"""Exercise status through the authenticated surfaces and the real scheduler boundary."""

import asyncio
import logging
import re
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from email.message import Message
from urllib.error import HTTPError

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend import main
from knut_vandrar_backend.api import field, mapshare
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tracking import GarminPoint, GarminSettings
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking import connection, ingest, worker
from knut_vandrar_backend.tracking.garmin import Fix

PRIVATE = "private URL and provider payload"


def test_failed_job_logs_only_fixed_context_and_runs_again(
    caplog: pytest.LogCaptureFixture,
) -> None:
    calls = 0

    async def exercise() -> None:
        stop = asyncio.Event()
        loop = asyncio.get_running_loop()

        def run() -> None:
            nonlocal calls
            calls += 1
            if calls == 1:
                raise RuntimeError(PRIVATE)

            loop.call_soon_threadsafe(stop.set)

        await asyncio.wait_for(main.run_periodically(stop, "accommodation", run, 0), 5)

    with caplog.at_level(logging.INFO, logger=main.job_log.name):
        asyncio.run(exercise())

    assert calls == 2 and PRIVATE not in caplog.text
    records = [r for r in caplog.records if r.name == main.job_log.name]
    assert len(records) == 2
    for record, result in zip(records, ("failed", "completed"), strict=True):
        assert record.exc_info is None
        assert re.fullmatch(
            rf"job=accommodation result={result} duration_ms=\d+", record.getMessage()
        )


def test_armed_retry_handoff_and_recovery(
    migrated_postgres: sessionmaker[Session],
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    start = datetime(2026, 9, 1, tzinfo=UTC)
    now = start + timedelta(days=9)
    interval = timedelta(seconds=settings.garmin_poll_seconds)
    first = start + timedelta(days=8)
    calls = 0

    class Clock:
        @staticmethod
        def now(tz: object) -> datetime:
            return now

    def upstream(url: str, password: str, since: datetime, end: datetime) -> list[Fix]:
        nonlocal calls
        calls += 1
        if calls == 1:
            raise HTTPError(PRIVATE, 403, PRIVATE, Message(), None)
        if calls == 2:
            raise HTTPError(PRIVATE, 429, PRIVATE, Message(), None)

        if since <= first <= end:
            return [Fix("first", first, now, {"valid": True, "coordinates": [15, 59]})]

        return []

    configured = replace(settings, garmin_mapshare_username="fixture")
    for module in (worker, mapshare, connection, field):
        monkeypatch.setattr(module, "settings", configured)

    for module in (worker, mapshare):
        monkeypatch.setattr(module, "datetime", Clock)

    monkeypatch.setattr(worker, "fetch_fixes", upstream)
    monkeypatch.setattr(worker, "SessionLocal", migrated_postgres)
    with migrated_postgres.begin() as db:
        db.add(GarminSettings(id=1, password="exercise", armed_at=start))

    def status() -> mapshare.MapShareOperations:
        with migrated_postgres() as db:
            ops = mapshare.get_operations(db)
            assert PRIVATE not in ops.model_dump_json()
            assert field.get_field_workspace(db).polling == ops.polling

            return ops

    worker.poll()
    auth = status().polling
    assert auth.mode == "armed" and auth.outcome == "authentication_failed"
    assert auth.next_attempt_at == now + interval and auth.success_age_seconds is None
    with migrated_postgres.begin() as db:
        db.get_one(GarminSettings, 1).poll_error = PRIVATE

    assert status().poll_error == connection.UNREADABLE
    now += interval
    worker.poll()
    due = now + timedelta(hours=1)
    now = due - timedelta(seconds=1)
    worker.poll()
    limited = status().polling
    assert limited.outcome == "backoff" and limited.health == "failed"
    assert limited.next_attempt_at == due and calls == 2
    now = due
    worker.poll()
    empty = status().polling
    assert empty.mode == "armed" and empty.outcome == "empty"
    assert empty.covered_until == start + worker.MAX_WINDOW
    now += interval

    def fail(*args: object, **kwargs: object) -> None:
        raise RuntimeError(PRIVATE)

    with monkeypatch.context() as broken:
        broken.setattr(worker, "discover", fail)
        worker.poll()

    failed = status().polling
    assert failed.outcome == "internal_failed" and failed.mode == "armed"
    assert failed.covered_until == empty.covered_until
    assert failed.success_age_seconds == interval.total_seconds()
    now += interval
    worker.poll()
    current = status().polling
    assert current.mode == "ongoing" and current.outcome == "received"
    assert current.covered_until == now
    with migrated_postgres() as db:
        assert db.scalars(select(GarminPoint.source_id)).one() == "first"
        assert db.scalars(select(Hike)).one().published

    now += interval
    with monkeypatch.context() as broken:
        broken.setattr(ingest, "reconcile_hike", fail)
        broken.setattr(
            worker,
            "fetch_fixes",
            lambda *_: [Fix("next", now, now, {"valid": True, "coordinates": [15.01, 59]})],
        )
        worker.poll()

    degraded = status().polling
    assert degraded.outcome == "internal_failed" and degraded.covered_until == now
    assert degraded.success_age_seconds == interval.total_seconds()
    with migrated_postgres() as db:
        assert set(db.scalars(select(GarminPoint.source_id))) == {"first", "next"}

    now += interval
    worker.poll()
    assert status().polling.health == "healthy"
    now += 3 * interval
    assert status().polling.health == "stale"
    assert PRIVATE not in caplog.text


@pytest.mark.usefixtures("mapshare_ready")
def test_idle_history_is_not_a_new_arms_poll(editor_client: TestClient) -> None:
    prefix = "/api/settings/mapshare"
    with main.app.state.testing_session_local.begin() as db:
        config = db.get_one(GarminSettings, 1)
        config.poll_attempted_at = config.poll_succeeded_at = datetime.now(UTC)

    idle = editor_client.get(prefix + "/operations").json()
    assert idle["last_poll_attempt"] and idle["last_successful_poll"]
    assert idle["polling"]["attempt_age_seconds"] is None
    assert editor_client.put(prefix + "/discovery", json={"armed": True}).is_success
    armed = editor_client.get(prefix + "/operations").json()
    assert armed["polling"]["health"] == "waiting"
    assert armed["last_successful_poll"] is None and armed["last_poll_attempt"] is None
