"""Field context, restoration and protection through actual editor writes."""

import hashlib
from typing import Any, cast
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy import select

from knut_vandrar_backend.models.translation import FieldTranslationHistory
from tests.helpers import _db_session


def location(client: TestClient) -> tuple[str, str]:
    owner = client.post(
        "/api/locations",
        json={
            "english": {
                "name": "National Park",
                "season_note": "Summer",
                "overnight_restrictions_note": "No fires",
            },
            "country_codes": ["SE"],
        },
    )
    assert owner.status_code == 201, owner.text
    owner_id = owner.json()["id"]
    return f"/api/locations/{owner_id}", f"/api/translations/fields/location/season_note/{owner_id}"


def read(client: TestClient, endpoint: str) -> dict[str, Any]:
    response = client.get(endpoint)
    assert response.status_code == 200, response.text
    return cast(dict[str, Any], response.json()[0])


def change(client: TestClient, endpoint: str, original: dict[str, Any], **action: Any) -> Response:
    return client.patch(
        f"{endpoint}/{original['locale']}",
        json={
            "source_fingerprint": original["source_fingerprint"],
            "source_revision": original["source_revision"],
            "target_revision": original["target_revision"],
            **action,
        },
    )


def edit_source(
    client: TestClient,
    endpoint: str,
    field: str,
    before: str | None,
    value: str | None,
    **extra: Any,
) -> Response:
    return client.patch(
        endpoint,
        json={
            "changes": [{"path": ["english", field], "before": before, "value": value}],
            **extra,
        },
    )


def test_source_restoration_and_review_use_independent_field_context(client: TestClient) -> None:
    owner, endpoint = location(client)
    initial = read(client, endpoint)
    corrected = change(client, endpoint, initial, action="save", text="Sommar")
    assert corrected.status_code == 200, corrected.text
    saved = corrected.json()
    assert saved["protected"] and saved["approved"] and saved["freshness"] == "current"
    assert saved["provider"] is None
    assert client.get(endpoint).json()[1]["availability"] == "missing"
    assert edit_source(
        client, owner, "overnight_restrictions_note", "No fires", "No stoves"
    ).is_success
    assert read(client, endpoint) == saved
    assert edit_source(client, owner, "season_note", "Summer", "Winter").is_success
    outdated = read(client, endpoint)
    assert outdated["protected"] and outdated["approved"] and outdated["freshness"] == "outdated"
    assert change(client, endpoint, saved, action="approve").status_code == 412
    assert edit_source(client, owner, "season_note", "Winter", "Summer").is_success
    restored = read(client, endpoint)
    assert restored["freshness"] == "current"
    assert restored["source_revision"] != saved["source_revision"]
    assert change(client, endpoint, saved, action="revoke_approval").status_code == 412
    revoked = change(client, endpoint, restored, action="revoke_approval").json()
    assert revoked["protected"] and not revoked["approved"]
    assert change(client, endpoint, restored, action="save", text="Vår").status_code == 412
    assert edit_source(client, owner, "season_note", "Summer", "Winter").is_success
    promoted = change(client, endpoint, read(client, endpoint), action="promote").json()
    assert promoted["freshness"] == "current" and promoted["approved"] and promoted["protected"]
    assert promoted["target"] == "Sommar"


def test_protected_source_clear_is_atomic_and_requires_fresh_confirmation(
    client: TestClient,
) -> None:
    owner, endpoint = location(client)
    saved = change(client, endpoint, read(client, endpoint), action="save", text="Sommar").json()
    failure = edit_source(client, owner, "season_note", "Summer", None)
    assert failure.status_code == 409, failure.text
    assert read(client, endpoint) == saved
    confirmation = {"location.season_note": {"sv": saved["target_revision"]}}
    assert change(client, endpoint, saved, action="save", text="Sommartid").is_success
    assert (
        edit_source(
            client,
            owner,
            "season_note",
            "Summer",
            None,
            protected_translation_removals=confirmation,
        ).status_code
        == 409
    )
    confirmation["location.season_note"]["sv"] = read(client, endpoint)["target_revision"]
    assert edit_source(
        client, owner, "season_note", "Summer", None, protected_translation_removals=confirmation
    ).is_success
    cleared = read(client, endpoint)
    assert cleared["availability"] == "not_applicable" and cleared["target"] is None
    with _db_session(client) as db:
        history = db.scalars(
            select(FieldTranslationHistory).where(
                FieldTranslationHistory.owner_id == UUID(owner.split("/")[-1]),
            )
        ).all()
    assert {row.snapshot["text"] for row in history} >= {"Sommar", "Sommartid", None}


def test_legacy_migration_preserves_text_urls_and_job_history(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from dataclasses import replace
    from os import getenv
    from uuid import uuid4

    from alembic.config import Config
    from sqlalchemy import create_engine, text

    from alembic import command
    from knut_vandrar_backend import settings as config

    url = getenv("KV48_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Set KV48_TEST_POSTGRES_URL to a disposable PostgreSQL database")
    admin = create_engine(url)
    assert admin.dialect.name == "postgresql"
    schema = f"kv48_{uuid4().hex}"
    with admin.begin() as conn:
        conn.execute(text(f"CREATE SCHEMA {schema}"))
    engine = create_engine(admin.url.update_query_dict({"options": f"-csearch_path={schema}"}))
    try:
        with monkeypatch.context() as patch:
            patch.setattr(config, "settings", replace(config.settings, database_url=engine.url))
            command.upgrade(Config("alembic.ini"), "047_operational_replay")
            owner = uuid4()
            with engine.begin() as conn:
                conn.execute(
                    text("INSERT INTO hikes (id, status) VALUES (:id, 'planned')"), {"id": owner}
                )
                conn.execute(
                    text("""
                    INSERT INTO hike_translations (id, hike_id, locale_code, title, tagline, summary_markdown, slug, review_status)
                    VALUES (gen_random_uuid(), :id, 'en', 'Hike', NULL, 'Summer', 'hike', 'source'),
                           (gen_random_uuid(), :id, 'sv', 'Vandring', 'Source removed', 'Sommar', 'vandring', 'approved')
                """),
                    {"id": owner},
                )
                conn.execute(
                    text("""
                    INSERT INTO hike_translations (id, hike_id, locale_code, title, summary_markdown, slug, review_status, provider, model, profile_fingerprint, generated_at)
                    VALUES (gen_random_uuid(), :id, 'cs', 'Výlet', '', 'vylet', 'unreviewed', 'openai', 'legacy-model', 'old-profile', now())
                """),
                    {"id": owner},
                )
                conn.execute(
                    text("""
                    INSERT INTO hike_translation_versions (id, translation_id, version, title, summary_markdown, slug, source_revision, profile_fingerprint, provider, model, generated_at)
                    SELECT gen_random_uuid(), id, 1, title, summary_markdown, slug, source_revision, profile_fingerprint, provider, model, generated_at
                    FROM hike_translations WHERE hike_id = :id AND locale_code = 'cs'
                """),
                    {"id": owner},
                )
                conn.execute(
                    text("""
                    INSERT INTO hike_slug_aliases (id, hike_id, locale_code, slug)
                    VALUES (gen_random_uuid(), :id, 'sv', 'gammal-vandring')
                """),
                    {"id": owner},
                )
                conn.execute(
                    text("""
                    INSERT INTO translation_jobs (id, entity_type, entity_id, target_locale, source_revision, profile_fingerprint, reason, status)
                    VALUES (gen_random_uuid(), 'hike', :id, 'sv', 1, 'old', 'explicit_request', 'running')
                """),
                    {"id": owner},
                )
            command.upgrade(Config("alembic.ini"), "head")
        with engine.connect() as conn:
            states = conn.execute(
                text("""
                SELECT field_type, protected, approved, source_fingerprint
                FROM field_translations ORDER BY field_type, target_locale
            """)
            ).all()
            assert states == [
                ("hike.summary_markdown", True, True, None),
                ("hike.title", True, False, hashlib.sha256(b"Hike").hexdigest()),
                ("hike.title", True, True, None),
            ]
            assert conn.execute(
                text("""
                SELECT title, tagline, summary_markdown, slug FROM hike_translations WHERE locale_code = 'sv'
            """)
            ).one() == ("Vandring", None, "Sommar", "vandring")
            assert conn.scalar(text("SELECT slug FROM hike_slug_aliases")) == "gammal-vandring"
            assert (
                conn.scalar(
                    text(
                        "SELECT snapshot->>'tagline' FROM field_translation_history WHERE target_locale = 'sv'"
                    )
                )
                == "Source removed"
            )
            assert (
                conn.scalar(
                    text(
                        "SELECT snapshot->>'model' FROM field_translation_history WHERE action = 'legacy_version'"
                    )
                )
                == "legacy-model"
            )
            assert (
                conn.scalar(text("SELECT model FROM field_translations WHERE target_locale = 'cs'"))
                == "legacy-model"
            )
            assert conn.execute(
                text("SELECT name FROM translation_configurations ORDER BY name")
            ).scalars().all() == ["General content", "Hike content"]
            assert conn.execute(
                text(
                    "SELECT field_type, missing FROM translation_field_policies WHERE configuration_id IS NULL ORDER BY field_type"
                )
            ).all() == [
                ("hike.description_markdown", "optional"),
                ("hike.summary_markdown", "optional"),
                ("hike.tagline", "optional"),
                ("hike.title", "required"),
            ]
            assert conn.scalar(text("SELECT status FROM translation_jobs")) == "superseded"
    finally:
        engine.dispose()
        with admin.begin() as conn:
            conn.execute(text(f"DROP SCHEMA {schema} CASCADE"))
        admin.dispose()


def test_configuration_management_and_policy_independence(client: TestClient) -> None:
    _, endpoint = location(client)
    source = read(client, endpoint)
    saved = change(client, endpoint, source, action="save", text="Sommar").json()
    root = "/api/translations"
    configuration = client.get(f"{root}/configurations").json()[0]
    configuration_id = configuration["id"]
    assert "location.season_note" in configuration["field_types"]
    assert client.delete(f"{root}/configurations/{configuration_id}").status_code == 409
    copy = client.post(f"{root}/configurations/{configuration_id}/duplicate", json={"name": "Copy"})
    assert copy.status_code == 201, copy.text
    duplicate = copy.json()
    assert duplicate["swedish"] == configuration["swedish"] and not duplicate["field_types"]
    payload = {
        key: value for key, value in configuration.items() if key not in ("id", "field_types")
    }
    payload["instructions"] = "New instructions"
    assert client.put(f"{root}/configurations/{configuration_id}", json=payload).is_success
    policy = f"{root}/policies/location/season_note"
    assert client.put(policy, json={"configuration_id": None, "missing": "required"}).is_success
    assert client.put(policy, json={"missing": "fallback"}).status_code == 422
    assert client.delete(f"{root}/configurations/{duplicate['id']}").status_code == 204
    assert read(client, endpoint) == {
        **saved,
        "missing_policy": "required",
        "configuration_id": None,
    }


def test_public_reads_apply_per_field_policy_and_keep_outdated_text(client: TestClient) -> None:
    owner, endpoint = location(client)
    public = {"Authorization": ""}
    assert client.get(owner + "?locale=sv", headers=public).json()["season_note"] == "Summer"
    assert change(client, endpoint, read(client, endpoint), action="save", text="Sommar").is_success
    assert edit_source(client, owner, "season_note", "Summer", "Winter").is_success
    assert change(client, endpoint, read(client, endpoint), action="revoke_approval").is_success
    assert client.get(owner + "?locale=sv", headers=public).json()["season_note"] == "Sommar"
    assert client.get(owner + "?locale=cs", headers=public).json()["season_note"] == "Winter"
    policy = "/api/translations/policies/location/season_note"
    cfg = read(client, endpoint)["configuration_id"]
    assert client.put(policy, json={"configuration_id": cfg, "missing": "optional"}).is_success
    assert client.get(owner + "?locale=cs", headers=public).json()["season_note"] is None
    assert client.put(policy, json={"configuration_id": cfg, "missing": "required"}).is_success
    assert client.get(owner + "?locale=cs", headers=public).status_code == 404
    assert client.get(owner + "?locale=sv", headers=public).json()["season_note"] == "Sommar"
    assert client.get(owner, headers=public).json()["season_note"] == "Winter"


def test_hike_public_availability_and_aliases_follow_title_policy(client: TestClient) -> None:
    from tests.helpers import _planned_payload

    hike = client.post("/_test/published-hikes", json=_planned_payload()).json()
    owner = hike["id"]
    public = {"Authorization": ""}
    assert client.get(f"/api/hikes/{owner}?locale=cs", headers=public).status_code == 404
    field = f"/api/translations/fields/hike/title/{owner}"
    assert change(client, field, read(client, field), action="save", text="Vår vandring").is_success
    assert change(
        client, field, read(client, field), action="save", text="Höstens vandring"
    ).is_success
    get = client.get("/api/hikes/sv/var-vandring", follow_redirects=False, headers=public)
    assert get.status_code == 308 and get.headers["location"].endswith("/hostens-vandring")
    assert {
        row["locale"]
        for row in client.get(f"/api/hikes/{owner}?locale=sv", headers=public).json()[
            "available_translations"
        ]
    } == {"en", "sv"}
    assert client.put(
        "/api/translations/policies/hike/title",
        json={"configuration_id": None, "missing": "fallback"},
    ).is_success
    czech = client.get(f"/api/hikes/{owner}?locale=cs", headers=public).json()
    assert czech["translation"]["locale"] == "cs"
    assert czech["translation"]["title"] == hike["translation"]["title"]
    assert czech["translation"]["tagline"] is None


def test_derived_hike_fallback_slug_does_not_shadow_localized_urls(client: TestClient) -> None:
    from tests.helpers import _planned_payload, _save_translation

    first = client.post("/_test/published-hikes", json=_planned_payload()).json()
    second = client.post("/_test/published-hikes", json=_planned_payload()).json()
    assert _save_translation(
        client, "hike", "title", second["id"], "cs", first["translation"]["title"]
    ).is_success
    assert client.put(
        "/api/translations/policies/hike/title",
        json={"configuration_id": None, "missing": "fallback"},
    ).is_success
    public = {"Authorization": ""}
    localized_url = "/api/hikes/cs/" + first["translation"]["slug"]
    assert client.get(localized_url, headers=public).json()["id"] == second["id"]
    variant = client.get(f"/api/hikes/{first['id']}?locale=cs", headers=public).json()
    fallback_url = "/api/hikes/cs/" + variant["translation"]["slug"]
    assert client.get(fallback_url, headers=public).json()["id"] == first["id"]
    discovery = client.get("/api/discovery/hikes", headers=public).json()["items"]
    discovered = next(item for item in discovery if item["id"] == first["id"])
    assert {item["locale"]: item["slug"] for item in discovered["translations"]}["cs"] == variant[
        "translation"
    ]["slug"]
    assert _save_translation(client, "hike", "title", first["id"], "cs", "Lesní výlet").is_success
    redirect = client.get(fallback_url, headers=public, follow_redirects=False)
    assert redirect.status_code == 308 and redirect.headers["location"].endswith("/lesni-vylet")
