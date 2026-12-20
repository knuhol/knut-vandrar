"""Provider metadata controls model choices and paid-request validation."""

from dataclasses import replace
from datetime import date
from email.message import Message
from io import BytesIO
from typing import Any
from urllib.error import HTTPError
from urllib.request import Request

import pytest
from fastapi.testclient import TestClient

from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.translations import model_catalog
from knut_vandrar_backend.translations.model_catalog import model_status


def test_catalog_preserves_saved_model_when_inventory_fails(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(model_catalog, "model_inventory", lambda: (None, "authentication"))
    response = editor_client.get("/api/translations/models")
    assert response.is_success
    assert response.json()["error"] == "authentication"
    (model,) = response.json()["models"]
    assert model["id"] == "test-model"
    assert model["available"] is None and model["shutdown_date"] is None
    assert model["configurations"][0]["name"] == "General content"
    request = {"model": "test-model", "confirm_paid": True, "authorized_count": 1}
    assert editor_client.post("/api/translations/models/submit", json=request).status_code == 503


def test_catalog_filters_incompatible_and_deprecated_choices(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    root = "/api/translations"
    future = date(2099, 1, 1)
    inventory = {"test-model": future, "gpt-6-luna": None, "whisper-1": None}
    monkeypatch.setattr(model_catalog, "model_inventory", lambda: (inventory, None))
    result = editor_client.get(f"{root}/models").json()
    assert result["error"] is None
    assert [model["id"] for model in result["models"]] == ["gpt-6-luna", "test-model"]
    current, saved = result["models"]
    assert current["available"] is True and current["shutdown_date"] is None
    assert saved["available"] is True and saved["shutdown_date"] == future.isoformat()
    (existing,) = editor_client.get(f"{root}/configurations").json()
    payload: dict[str, Any] = {
        key: existing[key]
        for key in ("name", "model", "reasoning_effort", "instructions", "swedish", "english")
    }
    destination = f"{root}/configurations/{existing['id']}"
    assert editor_client.put(destination, json=payload).status_code == 422
    assert editor_client.put(destination, json={**payload, "model": "gpt-6-luna"}).is_success
    assert editor_client.put(destination, json={**payload, "model": "whisper-1"}).status_code == 409


def test_shutdown_models_cannot_be_submitted_even_if_listed(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    inventory = {"test-model": date(2000, 1, 1)}
    monkeypatch.setattr(model_catalog, "model_inventory", lambda: (inventory, None))
    assert model_status("test-model", inventory).available is False
    response = editor_client.post(
        "/api/translations/models/submit",
        json={"model": "test-model", "confirm_paid": True, "authorized_count": 1},
    )
    assert response.status_code == 409
    assert editor_client.get("/api/translations/processing").json()["jobs"]["total"] == 0


def test_read_only_model_inventory_can_retry_and_parse_shutdown_date(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(model_catalog, "settings", replace(settings, openai_api_key="test-key"))
    calls: list[Request] = []

    def fetch(request: Request, *, timeout: int) -> BytesIO:
        assert request.get_method() == "GET"
        assert request.full_url == "https://api.openai.com/v1/models"
        assert request.get_header("Authorization") == "Bearer test-key"
        assert 0 < timeout <= 10
        calls.append(request)
        if len(calls) == 1:
            raise HTTPError(request.full_url, 403, "Forbidden", Message(), None)

        return BytesIO(
            b'{"data":[{"id":"gpt-6-luna","shutdown_date":null},'
            b'{"id":"gpt-5","shutdown_date":"2026-12-11"}]}'
        )

    monkeypatch.setattr(model_catalog, "urlopen", fetch)
    model_catalog.list_openai_models.cache_clear()
    try:
        assert model_catalog.model_inventory() == (None, "authentication")
        assert model_catalog.model_inventory() == (
            {"gpt-6-luna": None, "gpt-5": date(2026, 12, 11)},
            None,
        )
    finally:
        model_catalog.list_openai_models.cache_clear()


def test_configuration_and_all_paid_entry_points_require_documented_effort(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from uuid import UUID

    from knut_vandrar_backend.models.translation import TranslationConfiguration
    from knut_vandrar_backend.translations import cli
    from tests.helpers import _db_session
    from tests.test_field_translations import location

    inventory = {"test-model": None, "gpt-6.1-sol": None}
    monkeypatch.setattr(model_catalog, "model_inventory", lambda: (inventory, None))
    base = "/api/translations"
    (current,) = editor_client.get(base + "/configurations").json()
    payload = {key: current[key] for key in ("name", "instructions", "swedish", "english")}
    payload.update(model="gpt-6.1-sol", reasoning_effort="none")
    assert (
        editor_client.post(
            base + "/configurations", json={**payload, "name": "Different"}
        ).status_code
        == 422
    )
    config = base + f"/configurations/{current['id']}"
    assert editor_client.put(config, json=payload).status_code == 422
    location(editor_client)
    with _db_session(editor_client) as db:
        record = db.get(TranslationConfiguration, UUID(current["id"]))
        assert record is not None
        record.model, record.reasoning_effort = "gpt-6.1-sol", "none"
        db.commit()
    assert editor_client.post(config + "/duplicate", json={"name": "Copy"}).status_code == 422
    response = editor_client.post(
        base + "/models/submit",
        json={
            "model": "gpt-6.1-sol",
            "confirm_paid": True,
            "authorized_count": 100,
        },
    )
    assert response.status_code == 422 and "reasoning effort" in response.text
    from sqlalchemy.orm import sessionmaker

    with _db_session(editor_client) as db:
        monkeypatch.setattr(
            "knut_vandrar_backend.database.session.SessionLocal", sessionmaker(bind=db.get_bind())
        )
    monkeypatch.setattr(
        "sys.argv",
        ["translate", "--model", "gpt-6.1-sol", "--confirm-paid", "--authorized-count", "100"],
    )
    with pytest.raises(SystemExit) as exc:
        cli.main()
    assert exc.value.code == 2
    assert editor_client.get(base + "/processing").json()["jobs"]["total"] == 0


def test_new_releases_follow_project_inventory(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    root = "/api/translations"
    release = "gpt-6.3-astra"
    snapshot = "gpt-12.14-astra-2031-07-12"
    inventory: dict[str, date | None] = dict.fromkeys(
        [release, snapshot, "gpt-12.14-audio", "gpt-12.14-astra-preview", "gpt-image-1"]
    )
    monkeypatch.setattr(model_catalog, "model_inventory", lambda: (inventory, None))
    models = editor_client.get(root + "/models").json()["models"]
    choices = {m["id"]: m["reasoning_efforts"] for m in models if m["available"]}
    efforts = ["low", "medium", "high", "xhigh", "max"]
    assert choices == {release: efforts, snapshot: efforts}

    (existing,) = editor_client.get(root + "/configurations").json()
    path = root + "/configurations/" + existing["id"]
    payload = {key: existing[key] for key in ("name", "instructions", "english", "swedish")}
    payload.update(model=release, reasoning_effort="max")
    assert editor_client.put(path, json=payload).is_success
    assert editor_client.put(path, json={**payload, "reasoning_effort": "none"}).status_code == 422
    del inventory[release]
    assert editor_client.put(path, json=payload).status_code == 409
    assert editor_client.get(root + "/processing").json()["jobs"]["total"] == 0


@pytest.mark.parametrize(
    ("model", "efforts"),
    [
        ("gpt-6.2-astra", model_catalog.EXTENDED),
        ("gpt-7.1-sol", model_catalog.EXTENDED),
        ("gpt-6-sol", ("none", *model_catalog.EXTENDED)),
        ("gpt-5.6-sol", ("none", *model_catalog.EXTENDED)),
        ("gpt-7-luna", ("none", *model_catalog.EXTENDED)),
        ("gpt-6.1-terra", ("none", *model_catalog.EXTENDED)),
        ("gpt-5.4-mini-2026-03-17", ("none", "low", "medium", "high", "xhigh")),
        ("gpt-7", ("none", "low", "medium", "high", "xhigh")),
        ("gpt-6.3-astra-2026-13-01", ()),
        ("gpt-6.3-codex", ()),
        ("gpt-4.1", ()),
    ],
)
def test_text_family_efforts(model: str, efforts: tuple[str, ...]) -> None:
    assert model_status(model, {model: None}).reasoning_efforts == efforts


@pytest.mark.parametrize(
    "model",
    ["gpt-5.1", "gpt-5.1-2025-11-13", "gpt-5.4-nano", "gpt-5.4-nano-2026-03-17"],
)
def test_deprecated_releases_without_provider_shutdown_metadata(model: str) -> None:
    inventory = {model: None}
    status = model_status(model, inventory)
    assert status.shutdown_date == date(2027, 4, 1)
    assert not status.selectable
    if model.startswith("gpt-5.1"):
        assert status.reasoning_efforts == ("none", "low", "medium", "high")
