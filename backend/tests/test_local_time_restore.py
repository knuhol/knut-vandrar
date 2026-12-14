"""Round-trip both sides of a protected local clock overlap through a real PostgreSQL archive."""

from datetime import datetime
from io import StringIO
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend.database import dependencies
from knut_vandrar_backend.main import app
from knut_vandrar_backend.media.presentation import Reporter
from tests import test_media_transaction_recovery as media_recovery
from tests.beta_schema import assert_beta_schema
from tests.test_database_restore_recovery import native_endpoint
from tests.test_hike_imports import TEMPLATES, UNTIMED, draft
from tests.test_kv55_automation import patch_fields, read
from tests.test_kv55_domain import file, location
from tests.test_media_transaction_recovery import Native

native_media = media_recovery.native_media


def test_repeated_hour_edits_preserve_exact_instants_zone_and_protections_after_restore(
    postgres_editor_client: TestClient,
    migrated_postgres: sessionmaker[Session],
    postgres_url: str,
    native_media: Native,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    client = postgres_editor_client
    zone = "Europe/Stockholm"
    early = "2026-10-25T00:31:00.123456Z"
    late = "2026-10-25T01:31:00.654321Z"
    place = location(client)
    template = client.post(
        TEMPLATES,
        json={
            "name": "Overlap route",
            "location_id": place,
            "orientation": "preserve",
            "file": file(UNTIMED),
        },
    )
    assert template.is_success, template.text
    template_id = template.json()["id"]
    added = client.post(
        f"{TEMPLATES}/{template_id}/stages",
        json=file(UNTIMED.replace(b'lat="59"', b'lat="59.02"'), "second.gpx"),
    )
    assert added.is_success, added.text
    hike = draft(
        client,
        place,
        status="completed",
        template={"mode": "existing", "template_id": template_id, "direction": "forward"},
    )
    path = f"/api/hikes/{hike['id']}"
    patch_fields(client, path, time_zone=zone, actual_start_at=early, actual_end_at=late)
    stage_id = added.json()["stages"][0]["id"]
    stage = client.put(
        path + f"/stages/{stage_id}",
        json={"completion_documented": True, "completion_at": late},
    )
    assert stage.is_success, stage.text
    stay = client.post(
        path + "/overnight-stays",
        json={
            "latitude": 59,
            "longitude": 15,
            "accommodation_type": "tent",
            "overnight_dates": ["2026-10-25"],
            "arrival_at": early,
            "departure_at": late,
        },
    )
    assert stay.is_success, stay.text

    def assert_saved() -> None:
        saved = read(client, path)
        assert (saved["time_zone"], saved["actual_start_at"], saved["actual_end_at"]) == (
            zone,
            early,
            late,
        )
        assert_manual(saved, "actual_start", "actual_end")
        stages = client.get(path + "/stages").json()
        completion = next(item for item in stages if item["track_id"] == stage_id)
        assert completion["override"]["completion_at"] == late
        assert completion["override"]["completion_documented"] is True
        assert_manual(completion, "stage_completion")
        stays = client.get(path + "/overnight-stays/review").json()
        night = next(item for item in stays if item["id"] == stay.json()["id"])
        # PostgreSQL may return the same instant in the session's time zone.
        arrival = datetime.fromisoformat(night["arrival_at"])
        departure = datetime.fromisoformat(night["departure_at"])
        assert arrival == datetime.fromisoformat(early)
        assert departure == datetime.fromisoformat(late)
        hike_zone = ZoneInfo(saved["time_zone"])
        assert (
            arrival.astimezone(hike_zone).isoformat(),
            departure.astimezone(hike_zone).isoformat(),
        ) == (
            "2026-10-25T02:31:00.123456+02:00",
            "2026-10-25T02:31:00.654321+01:00",
        )
        assert_manual(night, "arrival", "departure")

    assert_saved()
    with migrated_postgres() as db:
        schema = db.scalar(text("SELECT current_schema()"))
    assert isinstance(schema, str) and schema.startswith("kv_test_")
    target, _, _ = native_media
    # The source schema is unique per test. Restore it alongside the matching, empty
    # migrated public schema of a second, disposable database and reopen the same API.
    archive = tmp_path / "overlap.dump"
    with Reporter(stream=StringIO()) as report:
        pg = native_endpoint(native_media, monkeypatch, report)
        with archive.open("wb") as stream:
            pg.pg(
                "pg_dump",
                "--format=custom",
                f"--schema={schema}",
                f"--dbname={make_url(postgres_url).database}",
                output=stream,
            )
        with archive.open("rb") as source:
            pg.pg(
                "pg_restore",
                "--exit-on-error",
                "--no-owner",
                f"--dbname={target.url.database}",
                source=source,
            )
    restored = create_engine(target.url.update_query_dict({"options": f"-csearch_path={schema}"}))
    try:
        with restored.connect() as connection:
            assert_beta_schema(connection)

        sessions = sessionmaker[Session](bind=restored, autoflush=False)
        with monkeypatch.context() as patch:
            patch.setattr(dependencies, "SessionLocal", sessions)
            patch.setattr(app.state, "testing_session_local", sessions)
            assert_saved()
    finally:
        restored.dispose()


def assert_manual(record: dict[str, Any], *groups: str) -> None:
    for group in groups:
        state = record["automation"][group]
        assert (state["enabled"], state["source"]) == (False, "manual")
