"""Field context, restoration and protection through actual editor writes."""

import hashlib
from typing import Any, cast
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend.models.translation import FieldTranslationHistory
from knut_vandrar_backend.translations.fields import FIELDS, TargetLocale
from knut_vandrar_backend.translations.lifecycle import Action, Unit, apply_action, read_unit
from tests.helpers import _db_session


def location(client: TestClient, name: str = "National Park") -> tuple[str, str]:
    owner = client.post(
        "/api/locations",
        json={
            "english": {
                "name": name,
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


def test_non_http_location_edit_preserves_manual_text_and_reports_the_stale_field(
    api_database: sessionmaker[Session],
) -> None:
    from knut_vandrar_backend.models.location import HikingLocation
    from knut_vandrar_backend.models.translation import TranslationJob
    from knut_vandrar_backend.translations.content import set_source
    from knut_vandrar_backend.translations.editing import (
        SectionTranslationChange,
        apply_translations,
        prepare_translations,
    )
    from knut_vandrar_backend.translations.errors import TranslationContextChanged

    field = FIELDS["location.name"]
    with api_database.begin() as db:
        location = HikingLocation()
        db.add(location)
        db.flush()
        owner_id = location.id
        set_source(db, "location", location, {"name": "First name"})
        before = read_unit(db, field, owner_id, "sv")
        edit = SectionTranslationChange(
            field_type=field.key,
            locale="sv",
            text="Nytt namn",
            source_revision=before.source_revision,
            source_fingerprint=before.source_fingerprint,
            target_revision=before.revision,
        )
        prepared = prepare_translations(db, owner_id, [edit], "location")
        set_source(db, "location", location, {"name": "New name"})
        (saved,) = apply_translations(db, owner_id, prepared)
        assert (saved.source, saved.target) == ("New name", "Nytt namn")
        assert saved.current and saved.approved and saved.protected

    with api_database() as db:
        with pytest.raises(TranslationContextChanged) as stale:
            prepare_translations(db, owner_id, [edit], "location")
        assert stale.value.field == field.key
        assert read_unit(db, field, owner_id, "sv").target == "Nytt namn"
        assert db.scalar(select(TranslationJob.id).limit(1)) is None


def test_source_restoration_and_review_use_independent_field_context(
    editor_client: TestClient,
) -> None:
    owner, endpoint = location(editor_client)
    initial = read(editor_client, endpoint)
    corrected = change(editor_client, endpoint, initial, action="save", text="Sommar")
    assert corrected.status_code == 200, corrected.text
    saved = corrected.json()
    assert saved["protected"] and saved["approved"] and saved["freshness"] == "current"
    assert saved["provider"] is None
    assert editor_client.get(endpoint).json()[1]["availability"] == "missing"
    assert edit_source(
        editor_client, owner, "overnight_restrictions_note", "No fires", "No stoves"
    ).is_success
    assert read(editor_client, endpoint) == saved
    assert edit_source(editor_client, owner, "season_note", "Summer", "Winter").is_success
    outdated = read(editor_client, endpoint)
    assert outdated["protected"] and outdated["approved"] and outdated["freshness"] == "outdated"
    stale = change(editor_client, endpoint, saved, action="approve")
    assert stale.status_code == 412
    assert stale.json() == {"detail": {"code": "context_changed", "field": "location.season_note"}}
    assert edit_source(editor_client, owner, "season_note", "Winter", "Summer").is_success
    restored = read(editor_client, endpoint)
    assert restored["freshness"] == "current"
    assert restored["source_revision"] != saved["source_revision"]
    assert change(editor_client, endpoint, saved, action="revoke_approval").status_code == 412
    revoked = change(editor_client, endpoint, restored, action="revoke_approval").json()
    assert revoked["protected"] and not revoked["approved"]
    assert change(editor_client, endpoint, restored, action="save", text="Vår").status_code == 412
    assert edit_source(editor_client, owner, "season_note", "Summer", "Winter").is_success
    promoted = change(
        editor_client, endpoint, read(editor_client, endpoint), action="promote"
    ).json()
    assert promoted["freshness"] == "current" and promoted["approved"] and promoted["protected"]
    assert promoted["target"] == "Sommar"


def test_protected_source_clear_is_atomic_and_requires_fresh_confirmation(
    editor_client: TestClient,
) -> None:
    owner, endpoint = location(editor_client)
    saved = change(
        editor_client, endpoint, read(editor_client, endpoint), action="save", text="Sommar"
    ).json()
    failure = edit_source(editor_client, owner, "season_note", "Summer", None)
    assert failure.status_code == 409, failure.text
    assert read(editor_client, endpoint) == saved
    confirmation = {"location.season_note": {"sv": saved["target_revision"]}}
    assert change(editor_client, endpoint, saved, action="save", text="Sommartid").is_success
    assert (
        edit_source(
            editor_client,
            owner,
            "season_note",
            "Summer",
            None,
            protected_translation_removals=confirmation,
        ).status_code
        == 409
    )
    confirmation["location.season_note"]["sv"] = read(editor_client, endpoint)["target_revision"]
    assert edit_source(
        editor_client,
        owner,
        "season_note",
        "Summer",
        None,
        protected_translation_removals=confirmation,
    ).is_success
    cleared = read(editor_client, endpoint)
    assert cleared["availability"] == "not_applicable" and cleared["target"] is None
    with _db_session(editor_client) as db:
        history = db.scalars(
            select(FieldTranslationHistory).where(
                FieldTranslationHistory.owner_id == UUID(owner.split("/")[-1]),
            )
        ).all()
    assert {row.snapshot["text"] for row in history} >= {"Sommar", "Sommartid", None}


def test_legacy_migration_preserves_text_urls_and_job_history(
    postgres_url: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from dataclasses import replace
    from uuid import uuid4

    from alembic.config import Config
    from sqlalchemy import create_engine, text

    from alembic import command
    from knut_vandrar_backend import settings as config

    admin = create_engine(postgres_url)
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
                    INSERT INTO hike_translations (id, hike_id, locale_code, title, tagline, summary_markdown, slug, review_status, profile_fingerprint)
                    VALUES (gen_random_uuid(), :id, 'en', 'Hike', NULL, 'Summer', 'hike', 'source', NULL),
                           (gen_random_uuid(), :id, 'sv', 'Vandring', 'Source removed', 'Sommar', 'vandring', 'approved', 'legacy-current')
                """),
                    {"id": owner},
                )
                conn.execute(
                    text("""
                    INSERT INTO hike_translations (id, hike_id, locale_code, title, summary_markdown, slug, review_status, provider, model, profile_fingerprint, generated_at)
                    VALUES (gen_random_uuid(), :id, 'cs', 'Výlet', '', '', 'unreviewed', 'openai', 'legacy-model', 'old-profile', now())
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
            command.upgrade(Config("alembic.ini"), "056_unified_photo_storage")
        with engine.connect() as conn:
            states = conn.execute(
                text("""
                SELECT field_type, protected, approved, source_fingerprint
                FROM field_translations WHERE owner_id = :hike ORDER BY field_type, target_locale
            """),
                {"hike": owner},
            ).all()
            assert states == [
                ("hike.summary_markdown", True, True, hashlib.sha256(b"Summer").hexdigest()),
                ("hike.title", True, False, hashlib.sha256(b"Hike").hexdigest()),
                ("hike.title", True, True, hashlib.sha256(b"Hike").hexdigest()),
            ]
            assert conn.execute(
                text("""
                SELECT title, tagline, summary_markdown, slug FROM hike_translations WHERE locale_code = 'sv'
            """)
            ).one() == ("Vandring", None, "Sommar", "vandring")
            assert conn.scalar(text("SELECT slug FROM hike_slug_aliases")) == "gammal-vandring"
            assert (
                conn.scalar(text("SELECT slug FROM hike_translations WHERE locale_code = 'cs'"))
                == "vylet"
            )
            from knut_vandrar_backend.translations.fields import FIELDS

            assignments = conn.execute(
                text(
                    "SELECT p.field_type, p.missing, c.name FROM translation_field_policies p LEFT JOIN translation_configurations c ON c.id = p.configuration_id"
                )
            ).all()
            assert set(assignments) == {
                (
                    field.key,
                    field.default_missing,
                    None if field.manual_default else "General content",
                )
                for field in FIELDS.values()
            }
            assert all(field.default_missing in field.allowed_missing for field in FIELDS.values())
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


def test_configuration_management_and_policy_independence(editor_client: TestClient) -> None:
    _, endpoint = location(editor_client)
    source = read(editor_client, endpoint)
    saved = change(editor_client, endpoint, source, action="save", text="Sommar").json()
    root = "/api/translations"
    configuration = editor_client.get(f"{root}/configurations").json()[0]
    configuration_id = configuration["id"]
    assert "location.season_note" in configuration["field_types"]
    assert editor_client.delete(f"{root}/configurations/{configuration_id}").status_code == 409
    copy = editor_client.post(
        f"{root}/configurations/{configuration_id}/duplicate", json={"name": "Copy"}
    )
    assert copy.status_code == 201, copy.text
    duplicate = copy.json()
    assert duplicate["swedish"] == configuration["swedish"] and not duplicate["field_types"]
    payload = {
        key: value
        for key, value in configuration.items()
        if key not in ("id", "field_types", "active")
    }
    payload["instructions"] = "New instructions"
    assert editor_client.put(f"{root}/configurations/{configuration_id}", json=payload).is_success
    policy = f"{root}/policies/location/season_note"
    assert editor_client.put(
        policy, json={"configuration_id": None, "missing": "required"}
    ).is_success
    assert editor_client.put(policy, json={"missing": "fallback"}).status_code == 422
    assert editor_client.delete(f"{root}/configurations/{duplicate['id']}").status_code == 204
    assert read(editor_client, endpoint) == {
        **saved,
        "missing_policy": "required",
        "configuration_id": None,
        "configuration_name": None,
    }


def test_field_assignments_reject_conflicts_atomically(editor_client: TestClient) -> None:
    path = "/api/translations/policies"
    saved = {policy["field_type"]: policy for policy in editor_client.get(path).json()}
    fields = ("location.season_note", "photo.caption")
    changes = [
        {
            "field_type": field,
            "configuration_id": None,
            "missing": "optional",
            "expected": {
                "configuration_id": saved[field]["configuration_id"],
                "missing": saved[field]["missing"],
            },
        }
        for field in fields
    ]
    assert editor_client.put(
        path + "/photo/caption", json={"configuration_id": None, "missing": "fallback"}
    ).is_success
    assert editor_client.put(path, json=changes).status_code == 412
    after = {policy["field_type"]: policy for policy in editor_client.get(path).json()}
    assert after[fields[0]] == saved[fields[0]]
    changes[1]["expected"] = {"configuration_id": None, "missing": "fallback"}
    result = editor_client.put(path, json=changes)
    assert result.is_success, result.text
    assert [(policy["field_type"], policy["missing"]) for policy in result.json()] == [
        (field, "optional") for field in fields
    ]


def test_public_reads_apply_per_field_policy_and_keep_outdated_text(
    editor_client: TestClient, reader_client: TestClient
) -> None:
    owner, endpoint = location(editor_client)
    assert editor_client.post(owner + "/publication", json={"published": True}).is_success
    from tests.helpers import _save_translation

    assert reader_client.get(owner + "?locale=sv").status_code == 404
    for locale, name in (("sv", "Nationalparken"), ("cs", "Národní park")):
        assert _save_translation(
            editor_client, "location", "name", owner.split("/")[-1], locale, name
        ).is_success
    assert reader_client.get(owner + "?locale=sv").json()["season_note"] == "Summer"
    assert change(
        editor_client, endpoint, read(editor_client, endpoint), action="save", text="Sommar"
    ).is_success
    assert edit_source(editor_client, owner, "season_note", "Summer", "Winter").is_success
    assert change(
        editor_client, endpoint, read(editor_client, endpoint), action="revoke_approval"
    ).is_success
    assert reader_client.get(owner + "?locale=sv").json()["season_note"] == "Sommar"
    assert reader_client.get(owner + "?locale=cs").json()["season_note"] == "Winter"
    policy = "/api/translations/policies/location/season_note"
    cfg = read(editor_client, endpoint)["configuration_id"]
    assert editor_client.put(
        policy, json={"configuration_id": cfg, "missing": "optional"}
    ).is_success
    assert reader_client.get(owner + "?locale=cs").json()["season_note"] is None
    assert editor_client.put(
        policy, json={"configuration_id": cfg, "missing": "required"}
    ).is_success
    assert reader_client.get(owner + "?locale=cs").status_code == 404
    assert reader_client.get(owner + "?locale=sv").json()["season_note"] == "Sommar"
    assert reader_client.get(owner).json()["season_note"] == "Winter"


def test_hike_public_availability_and_aliases_follow_title_policy(
    reader_client: TestClient, editor_client: TestClient
) -> None:
    from tests.helpers import _planned_payload

    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    owner = hike["id"]
    assert reader_client.get(f"/api/hikes/{owner}?locale=cs").status_code == 404
    field = f"/api/translations/fields/hike/title/{owner}"
    assert change(
        editor_client, field, read(editor_client, field), action="save", text="Vår vandring"
    ).is_success
    assert change(
        editor_client, field, read(editor_client, field), action="save", text="Höstens vandring"
    ).is_success
    get = reader_client.get("/api/hikes/sv/var-vandring", follow_redirects=False)
    assert get.status_code == 308 and get.headers["location"].endswith("/hostens-vandring")
    assert {
        row["locale"]
        for row in reader_client.get(f"/api/hikes/{owner}?locale=sv").json()[
            "available_translations"
        ]
    } == {"en", "sv"}
    for missing in ("fallback", "optional"):
        assert (
            editor_client.put(
                "/api/translations/policies/hike/title",
                json={"configuration_id": None, "missing": missing},
            ).status_code
            == 422
        )


def test_invalid_localized_slug_is_a_blocker_and_never_appears_in_discovery(
    reader_client: TestClient,
    editor_client: TestClient,
) -> None:
    from sqlalchemy import update

    from knut_vandrar_backend.models.hike import HikeTranslation
    from tests.helpers import _db_session, _planned_payload, _save_translation

    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    owner = hike["id"]
    assert _save_translation(editor_client, "hike", "title", owner, "cs", "Lesní výlet").is_success
    with _db_session(editor_client) as db, db.begin():
        db.execute(
            update(HikeTranslation).where(HikeTranslation.locale_code == "cs").values(slug="")
        )
    blockers = editor_client.get(f"/api/hikes/{owner}/translation-readiness").json()
    assert any(
        item["locale"] == "cs" and item["reason"] == "invalid_slug" and item["owner"]["id"] == owner
        for item in blockers
    )
    assert reader_client.get(f"/api/hikes/{owner}?locale=cs").status_code == 404
    discovery = reader_client.get("/api/discovery/hikes").json()["items"]
    assert {item["locale"] for item in discovery[0]["translations"]} == {"en"}


def test_editorial_focus_uses_identity_when_other_items_move(editor_client: TestClient) -> None:
    _, endpoint = location(editor_client)
    _, another = location(editor_client, "Another park")
    assert editor_client.put(
        "/api/translations/policies/location/season_note",
        json={"configuration_id": None, "missing": "fallback"},
    ).is_success
    url = "/api/translations/editorial/manual"
    first = editor_client.get(url).json()
    assert first["total"] == 2 and first["position"] == 1 and first["previous"] is None
    assert editor_client.get("/api/translations/editorial-counts").json()["manual"] == 2
    second = editor_client.get(url, params={"focus": first["next"]}).json()
    assert second["total"] == 2 and second["position"] == 2
    first_endpoint = next(
        path for path in (endpoint, another) if path.endswith(first["item"]["owner_id"])
    )
    assert change(
        editor_client, first_endpoint, first["item"], action="save", text="Léto"
    ).is_success
    half_done = editor_client.get(url, params={"focus": first["item"]["key"]}).json()
    assert half_done["item"]["key"] == first["item"]["key"] and half_done["total"] == 2
    assert half_done["item"]["locale"] != first["item"]["locale"]
    assert change(
        editor_client, first_endpoint, half_done["item"], action="save", text="Sommar"
    ).is_success
    focused = editor_client.get(url, params={"focus": second["item"]["key"]}).json()
    assert focused["item"]["key"] == second["item"]["key"]
    assert focused["total"] == 1 and focused["position"] == 1
    moved = editor_client.get(url, params={"focus": first["item"]["key"]}).json()
    assert moved["item"] is None and moved["next"] == focused["item"]["key"] and moved["total"] == 1


def test_editorial_batch_is_atomic_and_keeps_unresolved_requests(editor_client: TestClient) -> None:
    owner, endpoint = location(editor_client)

    def targets() -> dict[str, dict[str, Any]]:
        return {unit["locale"]: unit for unit in editor_client.get(endpoint).json()}

    def transition(unit: dict[str, Any], action: str, value: str | None = None) -> dict[str, Any]:
        return {
            "locale": unit["locale"],
            "source_revision": unit["source_revision"],
            "source_fingerprint": unit["source_fingerprint"],
            "target_revision": unit["target_revision"],
            "action": action,
            "text": value,
        }

    for locale, value in (("sv", "Sommar"), ("cs", "Léto")):
        assert change(
            editor_client, endpoint, targets()[locale], action="save", text=value
        ).is_success
    assert edit_source(editor_client, owner, "season_note", "Summer", "Autumn").is_success
    assert change(editor_client, endpoint, targets()["cs"], action="remove_protection").is_success
    assert change(
        editor_client, endpoint, targets()["cs"], action="request_retranslation"
    ).is_success
    assert change(editor_client, endpoint, targets()["cs"], action="protect").is_success
    before = targets()
    edit = transition(before["sv"], "save", "Höst")
    promote = transition(before["cs"], "promote")
    assert (
        editor_client.patch(
            endpoint, json={"changes": [edit, {**promote, "target_revision": None}]}
        ).status_code
        == 412
    )
    assert targets() == before
    result = editor_client.patch(endpoint, json={"changes": [edit, promote]})
    assert result.status_code == 200, result.text
    sv, cs = result.json()
    assert sv["target"] == "Höst" and sv["approved"] and sv["protected"]
    assert sv["source_changed_at"] and sv["target_changed_at"] != before["sv"]["target_changed_at"]
    assert cs["freshness"] == "current" and cs["retranslation_requested"]
    assert cs["target"] == "Léto" and cs["target_changed_at"] == before["cs"]["target_changed_at"]


def test_nested_translation_blockers_keep_child_identity_and_link_to_parent(
    editor_client: TestClient,
) -> None:
    from tests.helpers import _planned_payload

    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    owner = hike["id"]
    names = {
        name: editor_client.post(
            "/api/achievements",
            json={"hike_id": owner, "icon": "trophy", "sort_order": 0, "english": {"title": name}},
        ).json()["id"]
        for name in ("Summit", "Beach")
    }
    assert editor_client.put(
        "/api/translations/policies/achievement/title",
        json={"configuration_id": None, "missing": "required"},
    ).is_success
    focused = editor_client.get("/api/translations/editorial/manual").json()["item"]
    assert focused["field_type"] == "achievement.title"
    assert focused["owner_id"] in names.values()
    assert focused["owner"]["entity"] == "hike"
    assert focused["owner"]["path"] == f"/admin/hikes/{owner}#achievements"
    blockers = editor_client.get(f"/api/hikes/{owner}/translation-readiness").json()
    assert {
        item["nested_title"]: item["owner_id"]
        for item in blockers
        if item["field_type"] == "achievement.title"
        and item["locale"] == "sv"
        and item["owner"]["path"] == f"/admin/hikes/{owner}#achievements"
    } == names


def test_hike_section_saves_both_targets_against_the_new_source(
    postgres_editor_client: TestClient,
) -> None:
    client = postgres_editor_client
    from tests.test_kv55_domain import publishable_plan

    owner, _, _ = publishable_plan(client)
    endpoint = f"/api/hikes/{owner}"
    fields = f"/api/translations/fields/hike/title/{owner}"

    def targets() -> dict[str, Any]:
        return {unit["locale"]: unit for unit in client.get(fields).json()}

    for locale, value in (("sv", "Vandring"), ("cs", "Původní túra")):
        result = change(client, fields, targets()[locale], action="save", text=value)
        assert result.is_success, result.text
    before = targets()

    def edit(locale: str, value: str) -> dict[str, Any]:
        unit = before[locale]
        return {
            "field_type": "hike.title",
            "locale": locale,
            "source_revision": unit["source_revision"],
            "source_fingerprint": unit["source_fingerprint"],
            "target_revision": unit["target_revision"],
            "text": value,
        }

    result = edit_source(
        client,
        endpoint,
        "title",
        "Test route",
        "New hike",
        context={"published": True, "status": "planned"},
        translation_changes=[edit("sv", "Vandring"), edit("cs", "Nová túra")],
    )
    assert result.is_success, result.text
    saved = targets()
    assert [saved[locale]["target"] for locale in ("sv", "cs")] == ["Vandring", "Nová túra"]
    for locale, unit in saved.items():
        assert unit["source"] == "New hike"
        assert unit["source_revision"] != before[locale]["source_revision"]
        assert unit["freshness"] == "current" and unit["approved"] and unit["protected"]

    assert edit_source(
        client,
        endpoint,
        "title",
        "New hike",
        "Another hike",
        context={"published": True, "status": "planned"},
    ).is_success
    assert {unit["freshness"] for unit in targets().values()} == {"outdated"}


def test_section_save_rolls_back_source_and_both_targets_on_second_target_failure(
    editor_client: TestClient,
    migrated_postgres: sessionmaker[Session],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from knut_vandrar_backend.database import dependencies
    from knut_vandrar_backend.translations import editing
    from knut_vandrar_backend.translations.errors import InvalidTranslation

    monkeypatch.setattr(dependencies, "SessionLocal", migrated_postgres)
    response = editor_client.post(
        "/api/admin/tags", json={"english": {"name": "Original"}, "icon": "tag"}
    )
    assert response.is_success, response.text
    owner = UUID(response.json()["id"])
    endpoint = f"/api/admin/tags/{owner}"
    field = FIELDS["tag.name"]
    with migrated_postgres() as db:
        baseline = read_unit(db, field, owner, "cs")
        source_revision = str(baseline.source_revision)
        source_fingerprint = baseline.source_fingerprint
    inputs = {
        "changes": [{"path": ["english", "name"], "before": "Original", "value": "New source"}],
        "translation_changes": [
            {
                "field_type": field.key,
                "locale": locale,
                "source_revision": source_revision,
                "source_fingerprint": source_fingerprint,
                "target_revision": None,
                "text": value,
            }
            for locale, value in [("cs", "Český text"), ("sv", "Svensk text")]
        ],
    }

    def fail_second(
        db: Session, unit: Unit, action: Action, value: str | None, *, rebase_source: bool = False
    ) -> None:
        if unit.locale == "sv":
            assert read_unit(db, field, owner, "cs").target == "Český text"
            raise InvalidTranslation("Second target failed")
        apply_action(db, unit, action, value, rebase_source=rebase_source)

    with monkeypatch.context() as patch:
        patch.setattr(editing, "apply_action", fail_second)
        assert editor_client.patch(endpoint, json=inputs).status_code == 422
    with migrated_postgres() as db:
        for locale in ("cs", "sv"):
            unit = read_unit(db, field, owner, locale)
            assert unit.source == "Original" and unit.target is None
    success = editor_client.patch(endpoint, json=inputs)
    assert success.is_success, success.text
    target_values: list[tuple[TargetLocale, str]] = [("cs", "Český text"), ("sv", "Svensk text")]
    with migrated_postgres() as db:
        for locale, value in target_values:
            unit = read_unit(db, field, owner, locale)
            assert unit.source == "New source" and unit.target == value and unit.approved
    stale = editor_client.patch(endpoint, json=inputs)
    assert stale.status_code == 412
    assert stale.json() == {"detail": {"code": "context_changed", "field": "tag.name"}}


def test_normalization_forecasts_noop_actions_and_matches_protected_deletion(
    editor_client: TestClient,
) -> None:
    from tests.helpers import _planned_payload

    hike = editor_client.post(
        "/_test/published-hikes",
        json=_planned_payload(
            english={
                "title": "A hike",
                "summary_markdown": "",
                "geographic_label": "National park",
            }
        ),
    ).json()
    field = "hike_geographic_label.geographic_label"
    endpoint = f"/api/translations/fields/hike_geographic_label/geographic_label/{hike['id']}"
    saved = change(
        editor_client,
        endpoint,
        read(editor_client, endpoint),
        action="save",
        text="  Národní\u0085park ",
    ).json()
    assert saved["target"] == "Národní park"
    saved = change(editor_client, endpoint, saved, action="revoke_approval").json()
    root = "/api/translations/normalize"

    def forecast(value: str) -> dict[str, Any]:
        response = editor_client.post(
            root,
            json=[
                {
                    "field_type": field,
                    "owner_id": hike["id"],
                    "locale": saved["locale"],
                    "value": value,
                }
            ],
        )
        assert response.is_success, response.text
        return cast(dict[str, Any], response.json()[0])

    expected = {"value": "Národní park", "empty": False, "changed": False, "action": "approve"}
    assert forecast(" Národní\u0085\u00a0park  ") == expected
    from knut_vandrar_backend.models.location import HikeGeographicLabel
    from knut_vandrar_backend.translations.content import set_source

    with _db_session(editor_client) as db:
        owner = db.get(HikeGeographicLabel, UUID(hike["id"]))
        assert owner is not None
        set_source(db, "hike_geographic_label", owner, {"geographic_label": "Another park"})
        db.commit()
    saved = read(editor_client, endpoint)
    assert forecast(" Národní   park ") == {**expected, "action": "promote"}
    assert forecast("\u0085")["empty"] is True
    assert forecast("\ufeff") == {
        "value": "\ufeff",
        "empty": False,
        "changed": True,
        "action": "save",
    }
    assert change(editor_client, endpoint, saved, action="save", text="\u0085").status_code == 409
    assert change(
        editor_client, endpoint, saved, action="save", text="\u0085", confirm_protected_removal=True
    ).is_success
