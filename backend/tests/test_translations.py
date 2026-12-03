"""Durable field requests, failures, recovery and protection."""

import json
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from email.message import Message
from io import BytesIO
from typing import Any, cast
from urllib.error import HTTPError
from urllib.request import Request
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, select
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend.models.translation import TranslationJob
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.translations import field_provider, worker
from knut_vandrar_backend.translations.core import make_slug
from knut_vandrar_backend.translations.field_provider import FieldResult, ProviderFailure
from knut_vandrar_backend.translations.field_queue import enqueue
from knut_vandrar_backend.translations.fields import FIELDS
from knut_vandrar_backend.translations.lifecycle import apply_action, lock_owner, read_unit
from tests.helpers import _db_session
from tests.test_dependency_integrity import migrated_postgres as migrated_postgres
from tests.test_field_translations import change, edit_source, location, read


@pytest.fixture
def worker_factory(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> sessionmaker[Session]:
    monkeypatch.setattr(worker, "settings", replace(settings, openai_api_key="mock-key"))
    with _db_session(client) as db:
        return sessionmaker(bind=db.get_bind(), autoflush=False)


def test_slug_generation_keeps_non_latin_letters() -> None:
    assert make_slug("Příliš žluťoučký kůň · Δρόμος") == "prilis-zlutoucky-kun-δρομος"


def request_model(client: TestClient, model: str = "test-model") -> int:
    response = client.post(
        "/api/translations/models/submit", json={"model": model, "confirm_paid": True}
    )
    assert response.status_code == 200, response.text
    return int(response.json()["queued"])


def test_model_queue_is_explicit_and_field_specific(
    client: TestClient, worker_factory: sessionmaker[Session]
) -> None:
    _, endpoint = location(client)
    assert client.get("/api/translations/editorial-counts").json()["ai"] == 6
    assert client.get("/api/translations/processing").json()["jobs"]["total"] == 0
    assert (
        client.post(
            "/api/translations/models/submit", json={"model": "test-model", "confirm_paid": False}
        ).status_code
        == 422
    )
    assert request_model(client, "another-model") == 0
    assert request_model(client) == 6 and request_model(client) == 0
    assert client.get("/api/translations/editorial-counts").json()["ai"] == 0
    calls = []

    def translate(**args: Any) -> FieldResult:
        calls.append(args)
        assert set(args) == {"source", "locale", "configuration", "api_key"}
        return FieldResult(
            "Translated " + args["source"], "mock-returned-model", {"input_tokens": 9}
        )

    while worker.run_once(translate, worker_factory):
        pass
    assert {(call["source"], call["locale"]) for call in calls} == {
        (text, locale)
        for text in ("National Park", "Summer", "No fires")
        for locale in ("sv", "cs")
    }
    assert client.get("/api/translations/editorial-counts").json()["review"] == 6
    unit = read(client, endpoint)
    assert unit["freshness"] == "current" and not unit["approved"] and not unit["protected"]
    assert unit["model"] == "mock-returned-model" and unit["provider"] == "openai"
    assert client.get("/api/translations/processing").json()["models"] == [
        {"model": "test-model", "counts": {"succeeded": 6}}
    ]


def test_edit_during_provider_call_supersedes_one_job(
    client: TestClient, worker_factory: sessionmaker[Session]
) -> None:
    _, endpoint = location(client)
    with worker_factory.begin() as db:
        assert enqueue(
            db, FIELDS["location.season_note"], UUID(endpoint.split("/")[-1]), "sv", "test-model"
        )

    def translate(**_: Any) -> FieldResult:
        unit = read(client, endpoint)
        assert change(client, endpoint, unit, action="save", text="Human").is_success
        return FieldResult("Late", "test-model", {})

    assert worker.run_once(translate, worker_factory)
    assert read(client, endpoint)["target"] == "Human"
    assert client.get("/api/translations/processing").json()["models"] == [
        {"model": "test-model", "counts": {"superseded": 1}}
    ]


def test_backoff_limit_and_explicit_retry(
    client: TestClient, worker_factory: sessionmaker[Session]
) -> None:
    _, endpoint = location(client)
    owner = UUID(endpoint.split("/")[-1])
    with worker_factory.begin() as db:
        assert enqueue(db, FIELDS["location.season_note"], owner, "sv", "test-model")

    def translate(**_: Any) -> FieldResult:
        raise ProviderFailure("rate_limit", "Retry later", retryable=True)

    for attempt in range(1, 6):
        assert worker.run_once(translate, worker_factory)
        with worker_factory.begin() as db:
            job = db.scalars(select(TranslationJob)).one()
            assert job.attempts == attempt
            if attempt < 5:
                assert job.status == "queued" and job.available_at.replace(
                    tzinfo=UTC
                ) > datetime.now(UTC)
                job.available_at = datetime.now(UTC) - timedelta(seconds=1)
            else:
                assert job.status == "failed" and job.failure_code == "rate_limit"
            job_id = job.id
    data = client.get("/api/translations/processing").json()["jobs"]["items"][0]
    assert data["retry_model"] == "test-model" and data["last_error"] == "Retry later"
    for count in (1, 0):
        assert (
            client.post(
                f"/api/translations/processing/{job_id}/retry",
                json={"model": "test-model", "confirm_paid": True},
            ).json()["queued"]
            == count
        )


def test_manual_only_cannot_queue_and_protection_removal_does_not_pay(
    client: TestClient, worker_factory: sessionmaker[Session]
) -> None:
    owner_uri, endpoint = location(client)
    saved = change(client, endpoint, read(client, endpoint), action="save", text="Sommar").json()
    assert edit_source(client, owner_uri, "season_note", "Summer", "Winter").is_success
    assert client.get("/api/translations/editorial-counts").json()["manual"] == 1
    released = change(client, endpoint, read(client, endpoint), action="remove_protection").json()
    assert released["target"] == saved["target"] and not released["protected"]
    assert client.get("/api/translations/editorial-counts").json()["ai"] == 6
    assert client.put(
        "/api/translations/policies/location/season_note",
        json={"configuration_id": None, "missing": "fallback"},
    ).is_success
    assert client.get("/api/translations/editorial-counts").json()["manual"] == 2
    assert client.get("/api/translations/processing").json()["jobs"]["total"] == 0
    assert request_model(client) == 4


@pytest.mark.parametrize(
    ("code", "status", "expected", "retryable"),
    [
        ("credit_balance_exhausted", 429, "billing_limit", False),
        ("rate_limit_exceeded", 429, "rate_limit", True),
        ("model_not_found", 404, "configuration", False),
        ("internal_server_error", 503, "provider_unavailable", True),
    ],
)
def test_provider_error_classification(
    code: str, status: int, expected: str, retryable: bool
) -> None:
    error = HTTPError(
        "https://api.openai.com/v1/responses",
        status,
        "Error",
        Message(),
        BytesIO(json.dumps({"error": {"code": code}}).encode()),
    )
    failure = field_provider.http_failure(error)
    assert failure.code == expected and failure.retryable == retryable


def test_provider_sends_only_one_source_field_and_preserves_markdown(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    source = "## Summer\n\n[Route](https://example.test)"
    result = "## Sommar\n\n[Rutt](https://example.test)"

    def send(request: Request, *, timeout: int) -> BytesIO:
        assert timeout > 0 and request.data is not None
        data = json.loads(cast(bytes, request.data))
        assert data["model"] == "test-model" and data["reasoning"] == {"effort": "low"}
        assert data["input"][1] == {"role": "user", "content": source}
        return BytesIO(
            json.dumps(
                {
                    "status": "completed",
                    "output": [
                        {
                            "type": "message",
                            "content": [
                                {"type": "output_text", "text": json.dumps({"text": result})}
                            ],
                        }
                    ],
                }
            ).encode()
        )

    monkeypatch.setattr(field_provider, "urlopen", send)
    args = dict(
        model="test-model",
        reasoning_effort="low",
        instructions="Shared",
        target_instructions="Swedish",
        glossary=[],
    )
    assert (
        field_provider.translate_field(
            api_key="mock-key", locale="sv", source=source, configuration=args
        ).text
        == result
    )


def test_native_postgres_deduplication_crash_recovery_and_stale_owner(
    migrated_postgres: sessionmaker[Session],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from threading import Barrier

    from knut_vandrar_backend.models.location import Region, RegionTranslation
    from knut_vandrar_backend.models.translation import (
        TranslationConfiguration,
        TranslationFieldPolicy,
    )

    monkeypatch.setattr(worker, "settings", replace(settings, openai_api_key="mock-key"))
    with migrated_postgres.begin() as db:
        owner_id = uuid4()
        db.add(Region(id=owner_id))
        db.flush()
        db.add(RegionTranslation(region_id=owner_id, locale_code="en", name="National park"))
        policy = db.get(TranslationFieldPolicy, "region.name")
        assert policy is not None
        config = db.get(TranslationConfiguration, policy.configuration_id)
        assert config is not None
        model = config.model
    field = FIELDS["region.name"]
    barrier = Barrier(2)

    def submit() -> bool:
        with migrated_postgres.begin() as db:
            barrier.wait(timeout=5)
            return enqueue(db, field, owner_id, "sv", model)

    with ThreadPoolExecutor(max_workers=2) as pool:
        left, right = pool.submit(submit), pool.submit(submit)
        assert sorted((left.result(5), right.result(5))) == [False, True]
    engine = cast(Engine, migrated_postgres.kw["bind"])
    with engine.connect() as connection, migrated_postgres(bind=connection) as db:
        first = worker.claim_job(db)
        assert first is not None
        job_id, stale = first
        with migrated_postgres() as rival:
            worker.recover_abandoned(rival)
            assert worker.claim_job(rival) is None
        connection.invalidate()
    with engine.connect() as connection, migrated_postgres(bind=connection) as db:
        worker.recover_abandoned(db)
        second = worker.claim_job(db)
        assert second is not None and second[0] == job_id and second[1] != stale
        with migrated_postgres() as stale_worker:
            worker.record_failure(
                stale_worker, job_id, stale, ProviderFailure("network", "Old failure")
            )
            job = stale_worker.get(TranslationJob, job_id)
            assert job is not None and job.status == "running" and job.claim_token == second[1]
        with migrated_postgres.begin() as editor:
            lock_owner(editor, field, owner_id)
            apply_action(editor, read_unit(editor, field, owner_id, "sv"), "save", "Mänsklig")
        worker.process_job(
            db, job_id, second[1], lambda **_: pytest.fail("Superseded claim called provider")
        )
        worker.record_failure(db, job_id, second[1], ProviderFailure("network", "Late failure"))
        job = db.get(TranslationJob, job_id)
        assert job is not None and job.status == "superseded" and job.attempts == 2
        assert read_unit(db, field, owner_id, "sv").target == "Mänsklig"
        connection.invalidate()


@pytest.mark.parametrize("change_source", [False, True])
def test_native_postgres_field_editor_rejects_context_changed_while_waiting_for_owner_lock(
    migrated_postgres: sessionmaker[Session],
    change_source: bool,
) -> None:
    from threading import Event

    from fastapi import HTTPException
    from sqlalchemy import func

    from knut_vandrar_backend.models.location import Region, RegionTranslation
    from knut_vandrar_backend.translations.content import set_source

    owner_id = uuid4()
    field = FIELDS["region.name"]
    with migrated_postgres.begin() as db:
        db.add(Region(id=owner_id))
        db.flush()
        db.add(RegionTranslation(region_id=owner_id, locale_code="en", name="Original"))
        db.flush()
        initial = read_unit(db, field, owner_id, "sv")
        original_source = initial.source_fingerprint
        original_revision = initial.source_revision
        original_target = initial.revision
    assert original_source is not None
    started = Event()

    def stale_save() -> None:
        with migrated_postgres.begin() as db:
            started.set()
            lock_owner(db, field, owner_id)
            unit = read_unit(db, field, owner_id, "sv")
            unit.require_context(original_revision, original_source, original_target)
            apply_action(db, unit, "save", "Stale editor text")

    with ThreadPoolExecutor(max_workers=1) as pool:
        with migrated_postgres.begin() as db:
            owner = lock_owner(db, field, owner_id)
            assert owner is not None
            assert db.scalar(select(func.pg_backend_pid()))
            if change_source:
                set_source(db, "region", owner, {"name": "New source"})
            else:
                apply_action(db, read_unit(db, field, owner_id, "sv"), "save", "New target")
            pending = pool.submit(stale_save)
            assert started.wait(5)
            assert not pending.done()
        with pytest.raises(HTTPException) as error:
            pending.result(5)
        assert error.value.status_code == 412
    with migrated_postgres() as db:
        saved = read_unit(db, field, owner_id, "sv")
        assert saved.source == ("New source" if change_source else "Original")
        assert saved.target == (None if change_source else "New target")
