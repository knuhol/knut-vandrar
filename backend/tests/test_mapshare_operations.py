from dataclasses import replace
from datetime import UTC, datetime, timedelta
from email.message import Message
from pathlib import Path
from urllib.error import HTTPError, URLError
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from knut_vandrar_backend.main import app
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tracking import GarminPoint, GarminSettings
from knut_vandrar_backend.models.translation import TranslationJob
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking import connection, discovery, worker
from knut_vandrar_backend.tracking.garmin import Fix
from tests.helpers import _planned_payload

MAPSHARE = "/api/settings/mapshare"
OPERATIONS = f"{MAPSHARE}/operations"
TEST = f"{MAPSHARE}/connection-test"
DISCOVERY = f"{MAPSHARE}/discovery"
pytestmark = pytest.mark.usefixtures("mapshare_ready")


def test_standalone_checks_only_saved_feed_and_invalidates_on_change(
    reader_client: TestClient, editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert reader_client.get(OPERATIONS).status_code == 401
    assert reader_client.post(TEST).status_code == 401
    tested = editor_client.post(TEST).json()
    assert tested["status"] == "empty"
    current = editor_client.get(OPERATIONS).json()
    assert current["verification"] == tested
    assert current["last_poll_attempt"] is None
    assert current["discovery"]["armed_at"] is None
    assert current["polling_health"] == "idle"

    def read_feed(_url: str, password: str, _since: datetime, end: datetime) -> list[Fix]:
        assert end - _since == timedelta(days=1)
        assert password == "replacement"

        return [Fix("test", end, end, {"valid": True, "coordinates": [14, 58]})]

    assert editor_client.put(MAPSHARE, json={"password": "replacement"}).is_success
    assert editor_client.get(OPERATIONS).json()["verification"] is None
    assert (
        editor_client.post(
            TEST, params={"configuration_revision": current["configuration_revision"]}
        ).status_code
        == 409
    )
    assert (
        editor_client.post(
            TEST, json={"configuration_revision": current["configuration_revision"]}
        ).status_code
        == 409
    )
    monkeypatch.setattr(connection, "fetch_fixes", read_feed)
    tested = editor_client.post(TEST).json()
    assert tested["status"] == "connected"
    with app.state.testing_session_local.begin() as db:
        assert db.query(Hike).count() == db.query(GarminPoint).count() == 0


@pytest.mark.parametrize(
    ("error", "status", "reason"),
    [
        (
            HTTPError("https://example.test", 401, "", Message(), None),
            "authentication_failed",
            "401",
        ),
        (HTTPError("https://example.test", 503, "", Message(), None), "feed_failed", "503"),
        (URLError(TimeoutError()), "feed_failed", "timed out"),
        (ValueError("Expected a MapShare KML document"), "feed_failed", "KML"),
    ],
)
def test_failed_fresh_check_leaves_activation_unchanged(
    editor_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    error: Exception,
    status: str,
    reason: str,
) -> None:
    from tests.test_kv55_domain import publishable_plan

    hike_id, _, _ = publishable_plan(editor_client)
    assert editor_client.post(TEST).json()["status"] == "empty"

    def failed(*_: object) -> list[Fix]:
        raise error

    monkeypatch.setattr(connection, "fetch_fixes", failed)
    assert editor_client.put(DISCOVERY, json={"armed": True}).status_code == 409
    tested = editor_client.post(TEST).json()
    assert tested["status"] == status and reason in tested["detail"]
    assert editor_client.get(OPERATIONS).json()["verification"] == tested
    assert not editor_client.get(OPERATIONS).json()["polling_expected"]
    start = editor_client.post(f"/api/admin/field/{hike_id}/start")
    assert start.status_code == 204, start.text
    assert editor_client.get(f"/api/hikes/{hike_id}").json()["status"] == "ongoing"


def test_active_connection_edit_preserves_saved_configuration_and_lifecycle_on_failure(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from tests.test_kv55_domain import publishable_plan

    armed = editor_client.put(DISCOVERY, json={"armed": True}).json()["armed_at"]
    hike_id, _, _ = publishable_plan(editor_client)
    start = f"/api/admin/field/{hike_id}/start"

    def verify(_url: str, password: str, *_: object) -> list[Fix]:
        if password != "working":
            raise HTTPError("https://example.test", 403, "", Message(), None)

        return []

    monkeypatch.setattr(connection, "fetch_fixes", verify)
    body = {"password": "wrong", "tracking_interval_minutes": 15}
    assert editor_client.put(MAPSHARE, json=body).status_code == 409
    configuration = editor_client.get(MAPSHARE).json()
    assert configuration.pop("configuration_revision")
    assert configuration == {"password": "fixture", "tracking_interval_minutes": 10}
    assert editor_client.post(start).status_code == 409
    assert editor_client.get(DISCOVERY).json()["armed_at"] == armed
    for password, expected in (("working", 200), ("wrong", 409)):
        result = editor_client.put(MAPSHARE, json={**body, "password": password})
        assert result.status_code == expected

    assert editor_client.post(start).status_code == 409
    assert editor_client.get(DISCOVERY).json()["armed_at"] == armed
    assert editor_client.put(
        DISCOVERY, json={"armed": False, "expected_armed_at": armed}
    ).is_success
    assert editor_client.post(start).is_success
    current = editor_client.get(OPERATIONS).json()
    assert current["ongoing_hike"]["id"] == hike_id
    assert current["discovery"] == {"ongoing": True, "armed_at": None, "can_arm": False}
    assert current["polling_expected"] and current["polling_health"] == "waiting"
    assert editor_client.put(DISCOVERY, json={"armed": True}).status_code == 409
    assert (
        editor_client.put(DISCOVERY, json={"armed": False, "expected_armed_at": armed}).status_code
        == 409
    )
    assert editor_client.put(MAPSHARE, json=body).status_code == 409
    assert editor_client.get(MAPSHARE).json()["password"] == "working"


def test_discovery_recovers_and_hands_polling_to_the_hike(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from sqlite3 import Connection

    from sqlalchemy import event

    factory = app.state.testing_session_local
    monkeypatch.setattr(worker, "SessionLocal", factory)
    configured = replace(settings, garmin_mapshare_username="fixture")
    monkeypatch.setattr(worker, "settings", configured)
    with factory.begin() as db:
        engine = db.get_bind()

    @event.listens_for(engine, "checkout")
    def register_lock(dbapi: Connection, *_: object) -> None:
        dbapi.create_function("pg_try_advisory_xact_lock", 1, lambda _: 1)

    armed = datetime.fromisoformat(
        editor_client.put(DISCOVERY, json={"armed": True}).json()["armed_at"]
    )
    now = armed + timedelta(minutes=5)
    stamp = armed + timedelta(minutes=1)
    point = Fix("recovered", stamp, now, {"valid": True, "coordinates": [14, 58]})

    class Clock:
        @classmethod
        def now(cls, _zone: object = None) -> datetime:
            return now

    windows = []

    def fetch(_url: str, _password: str, since: datetime, end: datetime) -> list[Fix]:
        windows.append((since, end))
        if len(windows) == 1:
            raise TimeoutError

        return [point]

    monkeypatch.setattr(worker, "fetch_fixes", fetch)
    monkeypatch.setattr(worker, "datetime", Clock)
    worker.poll()
    failed = editor_client.get(OPERATIONS).json()
    assert failed["polling_health"] == "failed"
    assert failed["last_poll_attempt"] and failed["last_successful_poll"] is None
    assert "timed out" in failed["poll_error"]
    assert failed["discovery"]["armed_at"] and not failed["ongoing_hike"]
    now += timedelta(seconds=configured.garmin_poll_seconds)
    worker.poll()
    recovered = editor_client.get(OPERATIONS).json()
    assert windows[0][0] == windows[1][0] == armed
    assert recovered["polling_health"] == "healthy" and recovered["poll_error"] is None
    assert recovered["last_successful_poll"]
    assert datetime.fromisoformat(recovered["last_tracking_point"]) == stamp
    assert recovered["ongoing_hike"] and recovered["discovery"]["armed_at"] is None
    now += timedelta(seconds=configured.garmin_poll_seconds)
    worker.poll()
    with factory.begin() as db:
        assert db.query(Hike).count() == db.query(GarminPoint).count() == 1


def test_password_values_are_absent_from_validation_conflicts_and_diagnostics(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    saved = "private-test-value"
    assert editor_client.put(MAPSHARE, json={"password": saved}).is_success
    invalid = editor_client.put(MAPSHARE, json={"password": saved * 20})
    assert invalid.status_code == 422 and saved not in invalid.text
    conflict = editor_client.patch(
        MAPSHARE, json={"changes": [{"path": ["password"], "before": "old", "value": "new"}]}
    )
    assert conflict.status_code == 412 and saved not in conflict.text
    assert conflict.json()["detail"][0]["loc"] == ["password"]

    def fail(*_: object) -> list[Fix]:
        raise ValueError(f"Untrusted upstream detail: {saved}")

    monkeypatch.setattr(connection, "fetch_fixes", fail)
    result = editor_client.post(TEST)
    assert result.json()["status"] == "feed_failed" and saved not in result.text
    assert editor_client.get(OPERATIONS).json()["verification"] == result.json()


def test_discovery_enriches_localized_titles_without_queuing_paid_work(
    editor_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    factory = app.state.testing_session_local
    monkeypatch.setattr(discovery, "SessionLocal", factory)
    monkeypatch.setattr(
        discovery, "nearby_place", lambda *_: {"name": "Forest", "name:sv": "Skogen"}
    )
    now = datetime.now(UTC)
    with factory.begin() as db:
        config = db.get(GarminSettings, 1)
        assert config is not None
        hike = discovery.discover(
            db, config, Fix("first", now, now, {"valid": True, "coordinates": [15, 59]})
        )
        hike_id = hike.id
        existing = TranslationJob(
            entity_type="hike",
            entity_id=uuid4(),
            target_locale="sv",
            source_revision=1,
            profile_fingerprint="fixture",
            reason="explicit_request",
        )
        db.add(existing)
        db.flush()
        existing_id = existing.id

    discovery.enrich_discovery()
    with factory() as db:
        hike = db.get(Hike, hike_id)
        assert hike is not None
        assert hike.published and not hike.discovery_naming["discovery_place_pending"]
        titles = {row.locale_code: row.title.split(" · ")[0] for row in hike.translations}
        assert titles == {"en": "Forest", "sv": "Skogen", "cs": "Forest"}
        (job,) = db.scalars(select(TranslationJob))
        assert job.id == existing_id and job.status == "queued"

    units = editor_client.get(f"/api/translations/fields/hike/title/{hike_id}").json()
    assert len(units) == 2
    for unit in units:
        assert unit["protected"] and unit["approved"] and unit["freshness"] == "current"
        assert unit["provider"] is None

    response = editor_client.post(
        "/api/translations/models/submit",
        json={"model": "test-model", "confirm_paid": True, "authorized_count": 1},
    )
    assert response.status_code == 200 and response.json()["queued"] == 0


def test_planned_hike_with_imported_points_never_reports_live_tracking(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from uuid import UUID

    from knut_vandrar_backend.api import tracking

    monkeypatch.setattr(tracking, "settings", replace(settings, garmin_mapshare_username="fixture"))
    assert editor_client.put(MAPSHARE, json={"password": "fixture"}).is_success
    hike_id = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()["id"]
    now = datetime.now(UTC)
    with app.state.testing_session_local.begin() as db:
        db.add(
            GarminPoint(
                hike_id=UUID(hike_id),
                source_id="mapshare:sample",
                recorded_at=now,
                retrieved_at=now,
                data={"valid": True, "coordinates": [14, 58]},
            )
        )

    progress = editor_client.get(f"/api/hikes/{hike_id}/tracking-progress").json()
    assert progress["status"] == "notStarted"
    assert progress["tracking_interval_minutes"] is None


def test_start_ignores_saved_import_end_and_keeps_imported_points(
    editor_client: TestClient,
    tmp_path: Path,
) -> None:
    from hashlib import sha256
    from uuid import UUID

    from knut_vandrar_backend.models.tracking import HikeNormalizedEvidence
    from knut_vandrar_backend.tracking.imported_evidence import ImportedEvidence
    from tests.test_kv55_domain import publishable_plan

    ident, _, _ = publishable_plan(editor_client)
    hike_id = UUID(ident)
    # Exercise a historical v1 file at its original physical key.
    raw = (
        b'{"source":"mapshare","version":1}\n'
        b'{"data":{"coordinates":[14,58],"valid":true},"recorded_at":"2020-06-02T09:00:00+00:00",'
        b'"retrieved_at":null,"source_id":"mapshare:sample"}\n'
    )
    root = tmp_path / "media"
    digest = sha256(raw).hexdigest()
    evidence_file = root / "legacy-evidence" / digest[:2] / f"{digest}.jsonl"
    evidence_file.parent.mkdir(parents=True, exist_ok=True)
    evidence_file.write_bytes(raw)
    with app.state.testing_session_local.begin() as db:
        hike = db.get_one(Hike, hike_id)
        hike.actual_end_at = datetime.now(UTC) - timedelta(days=1)
        db.add(HikeNormalizedEvidence(hike_id=hike_id, source="mapshare", digest=digest))
        db.flush()
        assert ImportedEvidence(db, hike, "mapshare", root).fixes == [
            Fix(
                "mapshare:sample",
                datetime(2020, 6, 2, 9, tzinfo=UTC),
                None,
                {"valid": True, "coordinates": [14, 58]},
            )
        ]

    response = editor_client.post(f"/api/admin/field/{hike_id}/start")
    assert response.status_code == 204, response.text
    row = editor_client.get(f"/api/hikes/{hike_id}").json()
    assert row["tracking_end_at"] is None
    assert row["actual_start_at"] is None
    assert row["awaiting_departure"] is True
    assert editor_client.get(OPERATIONS).json()["last_tracking_point"] is None
    with app.state.testing_session_local() as db:
        assert db.get(HikeNormalizedEvidence, (hike_id, "mapshare")) is not None


def test_discovery_enrichment_preserves_intervening_edit_but_approves_localized_names(
    editor_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from tests.helpers import _save_translation

    factory = app.state.testing_session_local
    monkeypatch.setattr(discovery, "SessionLocal", factory)
    monkeypatch.setattr(discovery, "nearby_place", lambda *_: {"name": "Forest"})
    stamp = datetime.now(UTC)
    with factory.begin() as db:
        config = db.get(GarminSettings, 1)
        assert config is not None
        hike = discovery.discover(
            db, config, Fix("first", stamp, stamp, {"valid": True, "coordinates": [15, 59]})
        )
        owner = str(hike.id)

    assert _save_translation(editor_client, "hike", "title", owner, "sv", "Min vandring").is_success
    discovery.enrich_discovery()
    fields = {
        item["locale"]: item
        for item in editor_client.get(f"/api/translations/fields/hike/title/{owner}").json()
    }
    assert fields["sv"]["target"] == "Min vandring" and fields["sv"]["freshness"] == "outdated"
    assert fields["en"]["target"].startswith("Forest · ") and fields["en"]["freshness"] == "current"
    assert all(
        item["protected"] and item["approved"] and item["provider"] is None
        for item in fields.values()
    )
    with factory() as db:
        assert not db.scalars(select(TranslationJob)).all()


def test_discovery_keeps_matching_area_and_enforces_required_languages(
    reader_client: TestClient, editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from knut_vandrar_backend.models.enums import LocationKind
    from knut_vandrar_backend.models.location import HikingLocation, LocationTranslation
    from tests.helpers import _save_translation

    factory = app.state.testing_session_local
    monkeypatch.setattr(discovery, "SessionLocal", factory)
    now = datetime.now(UTC)
    with factory.begin() as db:
        area = HikingLocation(
            kind=LocationKind.AREA,
            discovery_bounds={"west": 14, "east": 16, "south": 58, "north": 60},
        )
        db.add(area)
        db.flush()
        db.add(LocationTranslation(location_id=area.id, locale_code="cs", name="Les"))
        db.flush()
        config = db.get(GarminSettings, 1)
        assert config is not None
        hike = discovery.discover(
            db, config, Fix("first", now, now, {"valid": True, "coordinates": [15, 59]})
        )
        owner, area_id = str(hike.id), str(area.id)
        assert hike.location_id == area.id and hike.published

    for locale in ("cs", "en", "sv"):
        assert reader_client.get(f"/api/hikes/{owner}?locale={locale}").status_code == 404
    assert reader_client.get("/api/hikes/ongoing").json() is None
    assert reader_client.get("/api/discovery/hikes").json()["total"] == 0
    assert _save_translation(editor_client, "location", "name", area_id, "sv", "Skogen").is_success
    assert reader_client.get(f"/api/hikes/{owner}?locale=sv").status_code == 404
    assert _save_translation(editor_client, "location", "name", area_id, "en", "Forest").is_success
    for locale in ("cs", "en", "sv"):
        assert reader_client.get(f"/api/hikes/{owner}?locale={locale}").is_success
    assert reader_client.get("/api/discovery/hikes").json()["total"] == 1
    assert editor_client.get("/api/translations/processing").json()["jobs"]["total"] == 0


def test_mapshare_credential_requires_admin_and_is_written_only_as_ciphertext(
    reader_client: TestClient,
    editor_client: TestClient,
) -> None:
    private = "synthetic-round-trip-fixture"
    assert (
        editor_client.put(MAPSHARE, json={"password": private, "active": True}).status_code == 422
    )
    for route in (MAPSHARE, OPERATIONS):
        response = reader_client.get(route)
        assert response.status_code == 401 and private not in response.text

    result = editor_client.put(MAPSHARE, json={"password": private})
    assert result.is_success and result.headers["Cache-Control"] == "no-store"
    result = editor_client.get(MAPSHARE)
    assert result.json()["password"] == private and result.headers["Cache-Control"] == "no-store"
    status = editor_client.get(OPERATIONS)
    assert status.json()["configuration_revision"] == result.json()["configuration_revision"]
    assert private not in status.text and "password" not in status.json()
    with app.state.testing_session_local.begin() as db:
        config = db.get_one(GarminSettings, 1)
        ciphertext = config.password_ciphertext
        assert ciphertext and private not in ciphertext and config.password == private

    assert editor_client.put(MAPSHARE, json={"password": private}).is_success
    with app.state.testing_session_local.begin() as db:
        assert db.get_one(GarminSettings, 1).password_ciphertext == ciphertext
