"""Field context, restoration and protection through actual editor writes."""

from datetime import UTC, datetime
from typing import Any, cast
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.translation import FieldTranslationHistory
from knut_vandrar_backend.translations.fields import FIELDS, TargetLocale
from knut_vandrar_backend.translations.lifecycle import (
    Action,
    ArticleSource,
    Generation,
    Unit,
    apply_action,
    read_unit,
    write_target,
)
from tests.helpers import _db_session


def location(client: TestClient, name: str = "National Park") -> tuple[str, str]:
    owner = client.post(
        "/api/locations",
        json={
            "source": {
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

    return cast(dict[str, Any], next(unit for unit in response.json() if unit["locale"] == "sv"))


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
            "changes": [{"path": ["source", field], "before": before, "value": value}],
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
    assert editor_client.get(endpoint).json()[0]["availability"] == "missing"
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
    assert editor_client.put(policy, json={"configuration_id": None}).is_success
    assert (
        editor_client.put(
            policy, json={"configuration_id": None, "missing": "fallback"}
        ).status_code
        == 422
    )
    assert editor_client.delete(f"{root}/configurations/{duplicate['id']}").status_code == 204
    assert read(editor_client, endpoint) == {
        **saved,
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
            "expected": {
                "configuration_id": saved[field]["configuration_id"],
            },
        }
        for field in fields
    ]
    assert editor_client.put(path + "/photo/caption", json={"configuration_id": None}).is_success
    assert editor_client.put(path, json=changes).status_code == 412
    after = {policy["field_type"]: policy for policy in editor_client.get(path).json()}
    assert after[fields[0]] == saved[fields[0]]
    changes[1]["expected"] = {"configuration_id": None}
    result = editor_client.put(path, json=changes)
    assert result.is_success, result.text
    assert [(policy["field_type"], policy["configuration_id"]) for policy in result.json()] == [
        (field, None) for field in fields
    ]


def test_location_publication_and_reads_require_complete_locales(
    editor_client: TestClient, reader_client: TestClient
) -> None:
    from tests.helpers import _save_translation

    owner, endpoint = location(editor_client)
    owner_id = owner.split("/")[-1]
    assert editor_client.post(owner + "/publication", json={"published": True}).status_code == 422
    assert reader_client.get(owner + "?locale=sv").status_code == 404
    for locale, name, season, overnight in (
        ("sv", "Nationalparken", "Sommar", "Elda inte"),
        ("en", "National park", "Summer in English", "No fires"),
    ):
        for field, value in (
            ("name", name),
            ("season_note", season),
            ("overnight_restrictions_note", overnight),
        ):
            response = _save_translation(editor_client, "location", field, owner_id, locale, value)
            assert response.is_success, response.text
    from tests.test_location_publication import prepare_location

    prepare_location(editor_client, UUID(owner.split("/")[-1]))
    assert editor_client.post(owner + "/publication", json={"published": True}).is_success
    assert edit_source(editor_client, owner, "season_note", "Summer", "Winter").is_success
    assert read(editor_client, endpoint)["freshness"] == "outdated"
    assert reader_client.get(owner + "?locale=sv").json()["season_note"] == "Sommar"
    assert reader_client.get(owner + "?locale=cs").json()["season_note"] == "Winter"
    assert reader_client.get(owner).json()["season_note"] == "Summer in English"
    cleared = change(
        editor_client,
        endpoint,
        read(editor_client, endpoint),
        action="save",
        text=None,
        confirm_protected_removal=True,
    )
    assert cleared.status_code == 422
    assert reader_client.get(owner + "?locale=sv").json()["season_note"] == "Sommar"


def test_hike_public_availability_and_aliases_follow_title_policy(
    reader_client: TestClient, editor_client: TestClient
) -> None:
    from tests.helpers import _planned_payload

    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    owner = hike["id"]
    assert reader_client.get(f"/api/hikes/{owner}?locale=cs").is_success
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
    } == {"cs", "en", "sv"}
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
    assert _save_translation(
        editor_client, "hike", "title", owner, "en", "Forest outing"
    ).is_success
    publication = f"/api/hike-imports/{owner}"
    assert editor_client.post(publication + "/unpublish").is_success
    with _db_session(editor_client) as db, db.begin():
        db.execute(
            update(HikeTranslation).where(HikeTranslation.locale_code == "cs").values(slug="")
        )
    blockers = editor_client.get(f"/api/hikes/{owner}/translation-readiness").json()
    assert any(
        item["locale"] == "cs" and item["reason"] == "invalid_slug" and item["owner"]["id"] == owner
        for item in blockers
    )
    assert editor_client.post(publication + "/publish").status_code == 422
    assert reader_client.get(f"/api/hikes/{owner}?locale=cs").status_code == 404
    discovery = reader_client.get("/api/discovery/hikes").json()["items"]
    assert discovery == []


def test_editorial_focus_uses_identity_when_other_items_move(editor_client: TestClient) -> None:
    _, endpoint = location(editor_client)
    _, another = location(editor_client, "Another park")
    assert editor_client.put(
        "/api/translations/policies/location/season_note",
        json={"configuration_id": None},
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

    for locale, value in (("sv", "Sommar"), ("en", "Léto")):
        assert change(
            editor_client, endpoint, targets()[locale], action="save", text=value
        ).is_success
    assert edit_source(editor_client, owner, "season_note", "Summer", "Autumn").is_success
    assert change(editor_client, endpoint, targets()["en"], action="remove_protection").is_success
    assert change(
        editor_client, endpoint, targets()["en"], action="request_retranslation"
    ).is_success
    assert change(editor_client, endpoint, targets()["en"], action="protect").is_success
    before = targets()
    edit = transition(before["sv"], "save", "Höst")
    promote = transition(before["en"], "promote")
    assert (
        editor_client.patch(
            endpoint, json={"changes": [edit, {**promote, "target_revision": None}]}
        ).status_code
        == 412
    )
    assert targets() == before
    result = editor_client.patch(endpoint, json={"changes": [edit, promote]})
    assert result.status_code == 200, result.text
    sv, en = result.json()
    assert sv["target"] == "Höst" and sv["approved"] and sv["protected"]
    assert sv["source_changed_at"] and sv["target_changed_at"] != before["sv"]["target_changed_at"]
    assert en["freshness"] == "current" and en["retranslation_requested"]
    assert en["target"] == "Léto" and en["target_changed_at"] == before["en"]["target_changed_at"]


def test_nested_translation_blockers_keep_child_identity_and_link_to_parent(
    editor_client: TestClient,
) -> None:
    from tests.helpers import _planned_payload

    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    with _db_session(editor_client) as db, db.begin():
        record = db.get_one(Hike, UUID(hike["id"]))
        record.published = False
    owner = hike["id"]
    names = {}
    for name in ("Summit", "Beach"):
        created = editor_client.post(
            "/api/achievements",
            json={"hike_id": owner, "icon": "trophy", "sort_order": 0, "source": {"title": name}},
        )
        assert created.is_success
        names[name] = created.json()["id"]

    assert editor_client.put(
        "/api/translations/policies/achievement/title",
        json={"configuration_id": None},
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


def test_hiking_locality_uses_managed_translations_without_blocking_publication(
    editor_client: TestClient, reader_client: TestClient
) -> None:
    from tests.test_kv55_domain import publishable_plan

    client = editor_client
    owner, _, _ = publishable_plan(client)
    endpoint = f"/api/hikes/{owner}"
    fields = f"/api/translations/fields/hike/hiking_locality/{owner}"
    field = "hike.hiking_locality"
    saved = client.get(endpoint).json()
    assert saved["translation"]["hiking_locality"] is None
    assert saved["location"] is not None
    assert all(unit["availability"] == "not_applicable" for unit in client.get(fields).json())
    policies = {row["field_type"]: row for row in client.get("/api/translations/policies").json()}
    assert policies[field]["configuration_id"] == policies["location.name"]["configuration_id"]
    assert policies[field]["configuration_id"] is not None

    source = edit_source(
        client,
        endpoint,
        "hiking_locality",
        None,
        "  Údolí   pod horou  ",
        context={"published": True, "status": "planned"},
    )
    assert source.is_success, source.text
    assert source.json()["translation"]["hiking_locality"] == "Údolí pod horou"
    assert source.json()["translation_blockers"] == saved["translation_blockers"]

    slugs = {row["locale"]: row["slug"] for row in saved["available_translations"]}
    unfilled = reader_client.get(f"/api/hikes/en/{slugs['en']}")
    assert unfilled.is_success, unfilled.text
    assert unfilled.json()["translation"]["hiking_locality"] is None

    locality = {
        "cs": "Údolí pod horou",
        "en": "Valley below the mountain",
        "sv": "Dalen nedanför fjället",
    }
    targets = {}
    for unit in client.get(fields).json():
        assert unit["availability"] == "missing" and not unit["publication_required"]
        assert unit["configuration_name"] == "General content"
        result = change(client, fields, unit, action="save", text=locality[unit["locale"]])
        assert result.is_success, result.text
        targets[unit["locale"]] = result.json()["target_revision"]

    for locale, slug in slugs.items():
        detail = reader_client.get(f"/api/hikes/{locale}/{slug}")
        assert detail.is_success, detail.text
        assert detail.json()["translation"]["hiking_locality"] == locality[locale]
        collection = reader_client.get("/api/hikes/collection", params={"locale": locale})
        row = next(item for item in collection.json() if item["id"] == owner)
        assert row["hiking_locality"] == locality[locale]
        assert row["location_name"] != locality[locale]

    cleared = edit_source(
        client,
        endpoint,
        "hiking_locality",
        "Údolí pod horou",
        None,
        context={"published": True, "status": "planned"},
        protected_translation_removals={field: targets},
    )
    assert cleared.is_success, cleared.text
    assert cleared.json()["translation_blockers"] == saved["translation_blockers"]
    for locale, slug in slugs.items():
        detail = reader_client.get(f"/api/hikes/{locale}/{slug}")
        assert detail.is_success, detail.text
        assert detail.json()["translation"]["hiking_locality"] is None
    assert all(unit["availability"] == "not_applicable" for unit in client.get(fields).json())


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

    for locale, value in (("sv", "Vandring"), ("en", "Původní túra")):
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
        translation_changes=[edit("sv", "Vandring"), edit("en", "Nová túra")],
    )
    assert result.is_success, result.text
    saved = targets()
    assert [saved[locale]["target"] for locale in ("sv", "en")] == ["Vandring", "Nová túra"]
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
        "/api/admin/tags", json={"source": {"name": "Original"}, "icon": "tag"}
    )
    assert response.is_success, response.text
    owner = UUID(response.json()["id"])
    endpoint = f"/api/admin/tags/{owner}"
    field = FIELDS["tag.name"]
    with migrated_postgres() as db:
        baseline = read_unit(db, field, owner, "en")
        source_revision = str(baseline.source_revision)
        source_fingerprint = baseline.source_fingerprint
    inputs = {
        "changes": [{"path": ["source", "name"], "before": "Original", "value": "New source"}],
        "translation_changes": [
            {
                "field_type": field.key,
                "locale": locale,
                "source_revision": source_revision,
                "source_fingerprint": source_fingerprint,
                "target_revision": None,
                "text": value,
            }
            for locale, value in [("en", "Český text"), ("sv", "Svensk text")]
        ],
    }

    def fail_second(
        db: Session,
        unit: Unit,
        action: Action,
        value: str | None,
        *,
        rebase_source: bool = False,
        article_source: ArticleSource | None = None,
    ) -> None:
        if unit.locale == "sv":
            assert read_unit(db, field, owner, "en").target == "Český text"
            raise InvalidTranslation("Second target failed")
        apply_action(
            db, unit, action, value, rebase_source=rebase_source, article_source=article_source
        )

    with monkeypatch.context() as patch:
        patch.setattr(editing, "apply_action", fail_second)
        assert editor_client.patch(endpoint, json=inputs).status_code == 422
    with migrated_postgres() as db:
        for locale in ("en", "sv"):
            unit = read_unit(db, field, owner, locale)
            assert unit.source == "Original" and unit.target is None
    success = editor_client.patch(endpoint, json=inputs)
    assert success.is_success, success.text
    target_values: list[tuple[TargetLocale, str]] = [("en", "Český text"), ("sv", "Svensk text")]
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
            source={
                "title": "A hike",
                "summary_markdown": "",
                "geographic_label": "National park",
            }
        ),
    ).json()
    with _db_session(editor_client) as db, db.begin():
        db.get_one(Hike, UUID(hike["id"])).published = False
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


def test_a_draft_without_a_czech_row_reopens_and_accepts_a_source_edit(
    editor_client: TestClient,
) -> None:
    from sqlalchemy import delete

    from knut_vandrar_backend.models.hike import HikeTranslation
    from tests.helpers import _planned_payload

    created = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    owner = created["id"]
    with _db_session(editor_client) as db, db.begin():
        hike = db.get(Hike, UUID(owner))
        assert hike is not None
        hike.published = False
        db.execute(
            delete(HikeTranslation).where(
                HikeTranslation.hike_id == hike.id,
                HikeTranslation.locale_code == "cs",
            )
        )

    path = f"/api/hikes/{owner}"
    source = editor_client.get(path + "?locale=cs")
    assert source.is_success, source.text
    assert source.json()["translation"]["title"] == ""
    changed = edit_source(
        editor_client,
        path,
        "title",
        "",
        "Pěšky přes hory",
        context={"published": False, "status": source.json()["status"]},
    )
    assert changed.is_success, changed.text
    assert changed.json()["translation"]["title"] == "Pěšky přes hory"
    assert (
        editor_client.get(path + "?locale=en").json()["translation"]["title"]
        == "Hike through the Highlands"
    )


@pytest.mark.parametrize("published", [False, True])
@pytest.mark.parametrize("protected", [False, True])
def test_replace_hike_preserves_omitted_locality(
    editor_client: TestClient, api_database: sessionmaker[Session], published: bool, protected: bool
) -> None:
    from knut_vandrar_backend.api.editing import editable_fields
    from knut_vandrar_backend.hikes.values import HikeWrite
    from tests.test_kv55_domain import publishable_plan

    owner, _, _ = publishable_plan(editor_client, publish=published)
    endpoint = f"/api/hikes/{owner}"
    fields = f"/api/translations/fields/hike/hiking_locality/{owner}"
    assert edit_source(
        editor_client,
        endpoint,
        "hiking_locality",
        None,
        "Åre",
        context={"published": published, "status": "planned"},
    ).is_success
    with api_database.begin() as db:
        unit = read_unit(db, FIELDS["hike.hiking_locality"], UUID(owner), "en")
        if protected:
            write_target(db, unit, "Åre valley", action="save")
        else:
            write_target(
                db,
                unit,
                "Åre valley",
                action="generated",
                generation=Generation("fixture", "fixture", "test", datetime.now(UTC)),
            )

    before = editor_client.get(fields).json()
    detail = editor_client.get(endpoint, params={"locale": "cs"}).json()
    payload = editable_fields(HikeWrite, detail)
    del payload["source"]["hiking_locality"]
    response = editor_client.put(endpoint, json=payload)
    assert response.status_code == 200, response.text
    assert editor_client.get(fields).json() == before

    payload["source"]["hiking_locality"] = None
    response = editor_client.put(endpoint, json=payload)
    if protected:
        assert response.status_code == 409
        assert editor_client.get(fields).json() == before
    else:
        assert response.status_code == 200, response.text
        assert all(
            not row["source"] and not row["target"] for row in editor_client.get(fields).json()
        )
