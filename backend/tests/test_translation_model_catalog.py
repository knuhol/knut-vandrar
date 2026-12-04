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

from knut_vandrar_backend.api import translation_configurations
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.translations import model_catalog
from knut_vandrar_backend.translations.model_catalog import model_status


def test_catalog_preserves_saved_model_when_inventory_fails(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(
        translation_configurations, "model_inventory", lambda: (None, "authentication")
    )
    response = client.get("/api/translations/models")
    assert response.is_success
    assert response.json()["error"] == "authentication"
    (model,) = response.json()["models"]
    assert model["id"] == "test-model"
    assert model["available"] is None and model["shutdown_date"] is None
    assert model["configurations"][0]["name"] == "General content"
    request = {"model": "test-model", "confirm_paid": True, "authorized_count": 1}
    assert client.post("/api/translations/models/submit", json=request).status_code == 503


def test_catalog_filters_incompatible_and_deprecated_choices(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    root = "/api/translations"
    future = date(2099, 1, 1)
    inventory = {"test-model": future, "gpt-6-luna": None, "whisper-1": None}
    monkeypatch.setattr(translation_configurations, "model_inventory", lambda: (inventory, None))
    result = client.get(f"{root}/models").json()
    assert result["error"] is None
    assert [model["id"] for model in result["models"]] == ["gpt-6-luna", "test-model"]
    current, saved = result["models"]
    assert current["available"] is True and current["shutdown_date"] is None
    assert saved["available"] is True and saved["shutdown_date"] == future.isoformat()
    (existing,) = client.get(f"{root}/configurations").json()
    payload: dict[str, Any] = {
        key: existing[key]
        for key in ("name", "model", "reasoning_effort", "instructions", "swedish", "czech")
    }
    destination = f"{root}/configurations/{existing['id']}"
    assert client.put(destination, json=payload).status_code == 422
    assert client.put(destination, json={**payload, "model": "gpt-6-luna"}).is_success
    assert client.put(destination, json={**payload, "model": "whisper-1"}).status_code == 409


def test_shutdown_models_cannot_be_submitted_even_if_listed(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    inventory = {"test-model": date(2000, 1, 1)}
    monkeypatch.setattr(translation_configurations, "model_inventory", lambda: (inventory, None))
    assert model_status("test-model", inventory).available is False
    response = client.post(
        "/api/translations/models/submit",
        json={"model": "test-model", "confirm_paid": True, "authorized_count": 1},
    )
    assert response.status_code == 409
    assert client.get("/api/translations/processing").json()["jobs"]["total"] == 0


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
