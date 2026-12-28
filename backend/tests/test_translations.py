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

from knut_vandrar_backend.models.translation import (
    FieldTranslation,
    FieldTranslationHistory,
    TranslationJob,
)
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.translations import field_provider, worker
from knut_vandrar_backend.translations.core import make_slug
from knut_vandrar_backend.translations.field_provider import FieldResult, ProviderFailure
from knut_vandrar_backend.translations.field_queue import enqueue
from knut_vandrar_backend.translations.fields import FIELDS, fingerprint
from knut_vandrar_backend.translations.lifecycle import (
    Generation,
    apply_action,
    lock_owner,
    read_unit,
)
from tests.helpers import _db_session, _save_translation
from tests.test_field_translations import change, edit_source, location, read


@pytest.fixture
def worker_factory(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> sessionmaker[Session]:
    monkeypatch.setattr(worker, "settings", replace(settings, openai_api_key="mock-key"))
    with _db_session(editor_client) as db:
        return sessionmaker(bind=db.get_bind(), autoflush=False)


def test_slug_generation_keeps_non_latin_letters() -> None:
    assert make_slug("Příliš žluťoučký kůň · Δρόμος") == "prilis-zlutoucky-kun-δρομος"


def request_model(client: TestClient, model: str = "test-model") -> int:
    response = client.post(
        "/api/translations/models/submit",
        json={"model": model, "confirm_paid": True, "authorized_count": 100},
    )
    assert response.status_code == 200, response.text

    return int(response.json()["queued"])


@pytest.mark.parametrize("abandoned_claim", [False, True])
def test_keyless_worker_start_preserves_populated_queue(
    editor_client: TestClient,
    worker_factory: sessionmaker[Session],
    monkeypatch: pytest.MonkeyPatch,
    abandoned_claim: bool,
) -> None:
    location(editor_client)
    assert request_model(editor_client) == 6
    with worker_factory.begin() as db:
        if abandoned_claim:
            job = db.scalars(select(TranslationJob).order_by(TranslationJob.id)).first()
            assert job is not None
            job.status = "running"
            job.provider_outcome = "pending"

    snapshot = select(TranslationJob.__table__).order_by(TranslationJob.id)
    with worker_factory() as db:
        before = db.execute(snapshot).all()

    monkeypatch.setattr(worker, "settings", replace(settings, openai_api_key=None))
    monkeypatch.setattr(worker, "SessionLocal", worker_factory)
    monkeypatch.setattr(worker, "sleep", lambda _: pytest.fail("Invalid configuration retried"))
    monkeypatch.setattr(field_provider, "urlopen", lambda *a, **k: pytest.fail("Provider called"))
    with pytest.raises(worker.WorkerConfigurationError, match="OPENAI_API_KEY"):
        worker.run_forever()

    with worker_factory() as db:
        assert db.execute(snapshot).all() == before


def test_model_queue_is_explicit_and_field_specific(
    editor_client: TestClient, worker_factory: sessionmaker[Session]
) -> None:
    _, endpoint = location(editor_client)
    assert editor_client.get("/api/translations/editorial-counts").json()["ai"] == 6
    assert editor_client.get("/api/translations/processing").json()["jobs"]["total"] == 0
    assert (
        editor_client.post(
            "/api/translations/models/submit",
            json={"model": "test-model", "confirm_paid": False, "authorized_count": 6},
        ).status_code
        == 422
    )
    assert request_model(editor_client, "another-model") == 0
    assert request_model(editor_client) == 6 and request_model(editor_client) == 0
    assert editor_client.get("/api/translations/editorial-counts").json()["ai"] == 0
    calls = []

    def translate(**args: Any) -> FieldResult:
        calls.append(args)
        assert set(args) == {"source", "locale", "configuration", "api_key"}
        assert args["configuration"]["source_locale"] == "cs"
        assert args["configuration"]["target_locale"] == args["locale"]

        return FieldResult(
            "Translated " + args["source"], "mock-returned-model", {"input_tokens": 9}
        )

    while worker.run_once(translate, worker_factory):
        pass

    assert {(call["source"], call["locale"]) for call in calls} == {
        (text, locale)
        for text in ("National Park", "Summer", "No fires")
        for locale in ("sv", "en")
    }
    assert editor_client.get("/api/translations/editorial-counts").json()["review"] == 3
    unit = read(editor_client, endpoint)
    assert unit["freshness"] == "current" and not unit["approved"] and not unit["protected"]
    assert unit["model"] == "mock-returned-model" and unit["provider"] == "openai"
    processing = editor_client.get("/api/translations/processing").json()
    assert processing["models"] == []
    history = editor_client.get("/api/translations/processing/submissions").json()
    assert history["items"][0]["counts"] == {"succeeded": 6}
    assert all(row["owner"]["title"] == "National Park" for row in processing["jobs"]["items"])
    assert {row["owner"]["entity"] for row in processing["jobs"]["items"]} == {"trail"}


def test_edit_during_provider_call_supersedes_one_job(
    editor_client: TestClient, worker_factory: sessionmaker[Session]
) -> None:
    owner, endpoint = location(editor_client)
    with worker_factory.begin() as db:
        assert enqueue(
            db, FIELDS["location.season_note"], UUID(endpoint.split("/")[-1]), "sv", "test-model"
        )

    def translate(**_: Any) -> FieldResult:
        unit = read(editor_client, endpoint)
        assert change(editor_client, endpoint, unit, action="save", text="Human").status_code == 409
        assert edit_source(editor_client, owner, "season_note", "Summer", "Winter").is_success
        assert change(
            editor_client, endpoint, read(editor_client, endpoint), action="save", text="Human"
        ).is_success

        return FieldResult("Late", "test-model", {})

    assert worker.run_once(translate, worker_factory)
    assert read(editor_client, endpoint)["target"] == "Human"
    assert editor_client.get("/api/translations/processing").json()["models"] == []
    history = editor_client.get("/api/translations/processing/submissions").json()
    assert history["items"][0]["counts"] == {"superseded": 1}


@pytest.mark.parametrize("outcome", ["failed", "uncertain"])
def test_legacy_empty_target_needs_a_settled_failure_and_explicit_retry(
    editor_client: TestClient, worker_factory: sessionmaker[Session], outcome: str
) -> None:
    location_path, endpoint = location(editor_client)
    owner = location_path.rsplit("/", 1)[-1]
    owner_id = UUID(owner)
    field = FIELDS["location.season_note"]
    assert edit_source(editor_client, location_path, "season_note", "Summer", "Léto").is_success
    assert _save_translation(
        editor_client, "location", "season_note", owner, "en", "Summer"
    ).is_success
    with worker_factory.begin() as db:
        assert enqueue(db, field, owner_id, "sv", "test-model")
        original = db.scalars(select(TranslationJob)).one()
        original.source_locale = "en"
        original.source_fingerprint = fingerprint("Summer")
        original.status = "failed"
        original.provider_outcome = outcome
        job_id = original.id
        db.add(
            FieldTranslationHistory(
                field_type=field.key,
                owner_id=owner_id,
                target_locale="sv",
                source_locale="en",
                action="source_cutover_retry_hold",
                snapshot={"job_id": str(job_id)},
            )
        )
        db.add(
            FieldTranslation(
                field_type=field.key,
                owner_id=owner_id,
                target_locale="sv",
                revision=uuid4(),
                content_revision=uuid4(),
                source_review_required=True,
                approved=False,
                protected=False,
            )
        )

    with worker_factory.begin() as db:
        assert not enqueue(db, field, owner_id, "sv", "test-model")
    assert not worker.run_once(lambda **_: pytest.fail("A held job dispatched"), worker_factory)
    assert _save_translation(
        editor_client, "location", "season_note", owner, "en", "Summer revision"
    ).is_success
    progress = editor_client.get("/api/translations/processing").json()["jobs"]["items"]
    original = next(row for row in progress if row["id"] == str(job_id))
    retry_path = f"/api/translations/processing/{job_id}/retry"
    payload = {"model": "test-model", "confirm_paid": True, "confirm_additional_charge": True}
    retry = editor_client.post(retry_path, json=payload)
    if outcome == "uncertain":
        assert original["retry_model"] is None
        assert retry.status_code == 409, retry.text

        return

    assert original["retry_model"] == "test-model"
    assert retry.json() == {"queued": 1, "skipped": 0}
    assert editor_client.post(retry_path, json=payload).status_code == 409

    def translate(**kwargs: Any) -> FieldResult:
        assert kwargs["source"] == "Léto"
        assert kwargs["locale"] == "sv"
        assert kwargs["configuration"]["source_locale"] == "cs"

        return FieldResult("Sommar", "test-model", {})

    assert worker.run_once(translate, worker_factory)
    assert read(editor_client, endpoint)["target"] == "Sommar"
    with worker_factory() as db:
        preserved = db.get(TranslationJob, job_id)
        assert preserved is not None
        assert (preserved.source_locale, preserved.status, preserved.provider_outcome) == (
            "en",
            "failed",
            "failed",
        )


def test_backoff_limit_and_explicit_retry(
    editor_client: TestClient, worker_factory: sessionmaker[Session]
) -> None:
    _, endpoint = location(editor_client)
    owner = UUID(endpoint.split("/")[-1])
    with worker_factory.begin() as db:
        assert enqueue(db, FIELDS["location.season_note"], owner, "sv", "test-model")

    def translate(**_: Any) -> FieldResult:
        raise ProviderFailure("rate_limit", "Retry later", retryable=True)

    for attempt in range(1, 6):
        assert worker.run_once(translate, worker_factory)
        if attempt == 1:
            attention = editor_client.get(
                "/api/translations/processing", params={"scope": "attention"}
            ).json()
            assert attention["models"][0]["counts"] == {"retry": 1}
            assert attention["jobs"]["items"][0]["current_submission"]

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

    data = editor_client.get("/api/translations/processing").json()["jobs"]["items"][0]
    assert data["retry_model"] == "test-model" and data["last_error"] == "Retry later"
    retry_path = f"/api/translations/processing/{job_id}/retry"
    payload = {"model": "test-model", "confirm_paid": True, "confirm_additional_charge": True}
    assert editor_client.post(retry_path, json=payload).json() == {"queued": 1, "skipped": 0}
    assert editor_client.post(retry_path, json=payload).status_code == 409
    progress = editor_client.get("/api/translations/processing").json()
    assert progress["models"][0]["counts"] == {"queued": 1}
    assert progress["jobs"]["total"] == 2
    for scope, status in (("history", "failed"), ("current", "queued")):
        (scoped_job,) = editor_client.get(
            "/api/translations/processing", params={"scope": scope}
        ).json()["jobs"]["items"]
        assert scoped_job["status"] == status and scoped_job["current_submission"] == (
            scope == "current"
        )


def test_manual_only_cannot_queue_and_protection_removal_does_not_pay(
    editor_client: TestClient, worker_factory: sessionmaker[Session]
) -> None:
    owner_uri, endpoint = location(editor_client)
    saved = change(
        editor_client, endpoint, read(editor_client, endpoint), action="save", text="Sommar"
    ).json()
    assert edit_source(editor_client, owner_uri, "season_note", "Summer", "Winter").is_success
    assert editor_client.get("/api/translations/editorial-counts").json()["manual"] == 1
    released = change(
        editor_client, endpoint, read(editor_client, endpoint), action="remove_protection"
    ).json()
    assert released["target"] == saved["target"] and not released["protected"]
    assert editor_client.get("/api/translations/editorial-counts").json()["ai"] == 6
    assert editor_client.put(
        "/api/translations/policies/location/season_note",
        json={"configuration_id": None},
    ).is_success
    assert editor_client.get("/api/translations/editorial-counts").json()["manual"] == 1
    assert editor_client.get("/api/translations/processing").json()["jobs"]["total"] == 0
    assert request_model(editor_client) == 4


@pytest.mark.parametrize(
    ("code", "status", "expected", "retryable"),
    [
        ("credit_balance_exhausted", 429, "billing_limit", False),
        ("rate_limit_exceeded", 429, "rate_limit", True),
        ("model_not_found", 404, "configuration", False),
        ("internal_server_error", 503, "provider_outcome_uncertain", False),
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


def test_provider_sends_only_one_source_field(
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

    from knut_vandrar_backend.models.tag import Tag, TagTranslation
    from knut_vandrar_backend.models.translation import (
        TranslationConfiguration,
        TranslationFieldPolicy,
    )

    monkeypatch.setattr(worker, "settings", replace(settings, openai_api_key="mock-key"))
    with migrated_postgres.begin() as db:
        owner_id = uuid4()
        db.add(Tag(id=owner_id, name_key=str(owner_id), icon="tag", position=100))
        db.flush()
        db.add(TagTranslation(tag_id=owner_id, locale_code="cs", name="National park"))
        policy = db.get(TranslationFieldPolicy, "tag.name")
        assert policy is not None
        config = db.get(TranslationConfiguration, policy.configuration_id)
        assert config is not None
        model = config.model

    field = FIELDS["tag.name"]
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
            store = editor.get(Tag, owner_id)
            assert store is not None
            from knut_vandrar_backend.translations.content import set_source

            set_source(editor, "tag", store, {"name": "New source"})
            apply_action(editor, read_unit(editor, field, owner_id, "sv"), "save", "Mänsklig")

        worker.process_job(
            db,
            job_id,
            second[1],
            lambda **_: pytest.fail("Superseded claim called provider"),
            api_key="mock-key",
        )
        worker.record_failure(db, job_id, second[1], ProviderFailure("network", "Late failure"))
        job = db.get(TranslationJob, job_id)
        assert job is not None and job.status == "superseded" and job.attempts == 0
        assert read_unit(db, field, owner_id, "sv").target == "Mänsklig"
        connection.invalidate()


@pytest.mark.parametrize("change_source", [False, True])
def test_native_postgres_field_editor_rejects_context_changed_while_waiting_for_owner_lock(
    migrated_postgres: sessionmaker[Session],
    change_source: bool,
) -> None:
    from threading import Event

    from sqlalchemy import func

    from knut_vandrar_backend.models.tag import Tag, TagTranslation
    from knut_vandrar_backend.translations.content import set_source
    from knut_vandrar_backend.translations.errors import TranslationContextChanged

    owner_id = uuid4()
    field = FIELDS["tag.name"]
    with migrated_postgres.begin() as db:
        db.add(Tag(id=owner_id, name_key=str(owner_id), icon="tag", position=100))
        db.flush()
        db.add(TagTranslation(tag_id=owner_id, locale_code="cs", name="Original"))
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
                set_source(db, "tag", owner, {"name": "New source"})
            else:
                apply_action(db, read_unit(db, field, owner_id, "sv"), "save", "New target")

            pending = pool.submit(stale_save)
            assert started.wait(5)
            assert not pending.done()

        with pytest.raises(TranslationContextChanged) as error:
            pending.result(5)

        assert error.value.field == field.key

    with migrated_postgres() as db:
        saved = read_unit(db, field, owner_id, "sv")
        if change_source:
            assert saved.source == "New source"
            assert saved.target is None
        else:
            assert saved.source == "Original"
            assert saved.target == "New target"


def test_model_submission_refuses_unconfirmed_expansion_and_freezes_active_settings(
    editor_client: TestClient,
) -> None:
    owner_uri, field_uri = location(editor_client)
    root = "/api/translations"
    payload = {"model": "test-model", "confirm_paid": True, "authorized_count": 5}
    response = editor_client.post(f"{root}/models/submit", json=payload)
    assert response.status_code == 409 and response.json()["detail"]["eligible_count"] == 6
    assert editor_client.get(f"{root}/processing").json()["jobs"]["total"] == 0

    assert (
        editor_client.post(f"{root}/models/submit", json={**payload, "authorized_count": 6}).json()[
            "queued"
        ]
        == 6
    )
    configuration = editor_client.get(f"{root}/configurations").json()[0]
    assert configuration["active"]
    values = {
        key: value
        for key, value in configuration.items()
        if key not in ("id", "active", "field_types")
    }
    assert (
        editor_client.put(f"{root}/configurations/{configuration['id']}", json=values).status_code
        == 409
    )
    policy_uri = f"{root}/policies/location/season_note"
    assert editor_client.put(policy_uri, json={"configuration_id": None}).status_code == 409
    assert read(editor_client, field_uri)["protection_locked"]
    assert (
        change(
            editor_client, field_uri, read(editor_client, field_uri), action="save", text="Sommar"
        ).status_code
        == 409
    )
    assert edit_source(editor_client, owner_uri, "season_note", "Summer", "Winter").is_success
    assert not read(editor_client, field_uri)["protection_locked"]
    assert editor_client.put(policy_uri, json={"configuration_id": None}).is_success


def test_uncertain_transport_requires_specific_retry(
    editor_client: TestClient, worker_factory: sessionmaker[Session]
) -> None:
    from urllib.error import URLError

    _, uri = location(editor_client)
    owner = UUID(uri.split("/")[-1])
    with worker_factory.begin() as db:
        assert enqueue(db, FIELDS["location.season_note"], owner, "sv", "test-model")

    def lose_outcome(**_: Any) -> FieldResult:
        raise field_provider.uncertain_outcome() from URLError(TimeoutError())

    assert worker.run_once(lose_outcome, worker_factory)
    assert not worker.run_once(lose_outcome, worker_factory)
    job = editor_client.get("/api/translations/processing").json()["jobs"]["items"][0]
    assert job["failure_code"] == "provider_outcome_uncertain" and job["attempts"] == 1
    assert editor_client.get("/api/translations/editorial-counts").json()["ai"] == 5
    retry_path = f"/api/translations/processing/{job['id']}/retry"
    payload = {"model": "test-model", "confirm_paid": True}
    assert editor_client.post(retry_path, json=payload).status_code == 422
    assert (
        editor_client.post(retry_path, json={**payload, "confirm_additional_charge": True}).json()[
            "queued"
        ]
        == 1
    )


def test_native_postgres_crash_after_dispatch_is_terminal(
    migrated_postgres: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    from knut_vandrar_backend.models.tag import Tag, TagTranslation
    from knut_vandrar_backend.models.translation import (
        TranslationConfiguration,
        TranslationFieldPolicy,
    )

    class WorkerCrash(BaseException):
        pass

    monkeypatch.setattr(worker, "settings", replace(settings, openai_api_key="fake-test-key"))
    owner = uuid4()
    field = FIELDS["tag.name"]
    with migrated_postgres.begin() as db:
        db.add(Tag(id=owner, name_key=str(owner), icon="tag", position=100))
        db.flush()
        db.add(TagTranslation(tag_id=owner, locale_code="cs", name="Park"))
        db.flush()
        policy = db.get(TranslationFieldPolicy, field.key)
        assert policy is not None
        config = db.get(TranslationConfiguration, policy.configuration_id)
        assert config is not None and enqueue(db, field, owner, "sv", config.model)

    def accepted_then_crashed(**_: Any) -> FieldResult:
        raise WorkerCrash()

    engine = cast(Engine, migrated_postgres.kw["bind"])
    with engine.connect() as connection, migrated_postgres(bind=connection) as db:
        claim = worker.claim_job(db)
        assert claim is not None
        with pytest.raises(WorkerCrash):
            worker.process_job(db, *claim, accepted_then_crashed, api_key="fake-test-key")

        connection.invalidate()

    assert not worker.run_once(
        lambda **_: pytest.fail("Uncertain call was resubmitted"), migrated_postgres
    )
    with migrated_postgres() as db:
        job = db.get(TranslationJob, claim[0])
        assert job is not None and job.status == "failed" and job.attempts == 1
        assert job.failure_code == "provider_outcome_uncertain"
        db.rollback()
        worker.record_failure(db, *claim, ProviderFailure("network", "Late error", retryable=True))
        still_failed = db.get(TranslationJob, claim[0])
        assert still_failed is not None and still_failed.status == "failed"
        assert read_unit(db, field, owner, "sv").target is None


def test_native_postgres_crossed_model_submissions_lock_owners_consistently(
    migrated_postgres: sessionmaker[Session],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from threading import Barrier

    from knut_vandrar_backend.models.location import HikingLocation, LocationTranslation
    from knut_vandrar_backend.models.translation import (
        TranslationConfiguration,
        TranslationFieldPolicy,
    )
    from knut_vandrar_backend.translations import model_catalog
    from knut_vandrar_backend.translations.field_queue import enqueue_model

    inventory = {"model-a": None, "model-b": None}
    monkeypatch.setattr(model_catalog, "model_inventory", lambda: (inventory, None))
    monkeypatch.setattr(
        model_catalog,
        "LEGACY_EFFORTS",
        model_catalog.LEGACY_EFFORTS | dict.fromkeys(inventory, ("medium",)),
    )
    first, second = sorted((uuid4(), uuid4()))
    with migrated_postgres.begin() as db:
        models = [
            TranslationConfiguration(
                name=model,
                model=model,
                reasoning_effort="medium",
                instructions="",
                swedish={"instructions": "", "glossary": []},
                english={"instructions": "", "glossary": []},
            )
            for model in ("model-a", "model-b")
        ]
        db.add_all([HikingLocation(id=first), HikingLocation(id=second), *models])
        db.flush()
        db.add_all(
            [
                LocationTranslation(
                    location_id=first,
                    locale_code="cs",
                    name="First",
                    season_note="Season one",
                    overnight_restrictions_note="Overnight one",
                ),
                LocationTranslation(
                    location_id=second, locale_code="cs", name="Second", season_note="Season two"
                ),
            ]
        )
        db.flush()
        for locale in ("sv", "en"):
            apply_action(
                db, read_unit(db, FIELDS["location.name"], first, locale), "save", "Translated name"
            )

        for field, config in zip(
            ("name", "overnight_restrictions_note", "season_note"),
            (models[0], models[0], models[1]),
            strict=True,
        ):
            policy = db.get(TranslationFieldPolicy, f"location.{field}")
            assert policy is not None
            policy.configuration_id = config.id

    barrier = Barrier(2)

    def submit(model: str) -> tuple[int, int]:
        with migrated_postgres.begin() as db:
            barrier.wait(timeout=5)

            return enqueue_model(db, model, 4)

    with ThreadPoolExecutor(max_workers=2) as pool:
        left = pool.submit(submit, "model-a")
        right = pool.submit(submit, "model-b")
        assert left.result(10) == right.result(10) == (4, 0)

    with migrated_postgres() as db:
        jobs = db.scalars(select(TranslationJob)).all()
        assert (
            len(jobs) == 8
            and len({(job.field_type, job.entity_id, job.target_locale) for job in jobs}) == 8
        )


def test_native_postgres_unicode_presence_matches_python(
    migrated_postgres: sessionmaker[Session],
) -> None:
    from sqlalchemy import literal

    from knut_vandrar_backend.models.tag import Tag, TagTranslation
    from knut_vandrar_backend.models.translation import TranslationFieldPolicy
    from knut_vandrar_backend.translations.editorial import editorial_items
    from knut_vandrar_backend.translations.fields import WHITESPACE, has_text, present
    from knut_vandrar_backend.translations.public import missing_for_owner

    blank, named = uuid4(), uuid4()
    with migrated_postgres.begin() as db:
        db.add_all(
            [
                Tag(id=blank, name_key=str(blank), icon="tag", position=100),
                Tag(id=named, name_key=str(named), icon="tag", position=100),
            ]
        )
        db.flush()
        db.add_all(
            [
                TagTranslation(tag_id=blank, locale_code="cs", name="\xa0\u202f"),
                TagTranslation(tag_id=named, locale_code="cs", name="Příroda"),
                TagTranslation(tag_id=named, locale_code="sv", name="\u3000"),
                TagTranslation(tag_id=named, locale_code="en", name="\u200b"),
            ]
        )
        db.flush()
        policy = db.get(TranslationFieldPolicy, "tag.name")
        assert policy is not None
        db.flush()
        for value in ("", WHITESPACE, "\u200b", "  Příroda  "):
            assert db.scalar(select(has_text(literal(value), "postgresql"))) is present(value)

        assert db.scalar(select(missing_for_owner(db, "tag", blank, "sv")))
        assert db.scalar(select(missing_for_owner(db, "tag", named, "sv")))
        assert not db.scalar(select(missing_for_owner(db, "tag", named, "en")))
        items = editorial_items("postgresql")
        assert not db.execute(select(items).where(items.c.owner_id == blank)).all()
        queues = dict(
            db.execute(select(items.c.locale, items.c.queue).where(items.c.owner_id == named))
            .tuples()
            .all()
        )
        assert queues == {"sv": "ai", "en": "ai"}


def test_retranslation_stays_independent_of_freshness_approval_and_public_text(
    editor_client: TestClient,
    reader_client: TestClient,
) -> None:
    owner, field = location(editor_client)
    from tests.helpers import _complete_location

    _complete_location(
        editor_client, owner, swedish={"name": "Nationalparken", "season_note": "Sommar"}
    )
    assert editor_client.post(owner + "/publication", json={"published": True}).is_success
    saved = change(
        editor_client, field, read(editor_client, field), action="save", text="Sommar"
    ).json()
    assert change(editor_client, field, saved, action="request_retranslation").status_code == 422
    saved = change(editor_client, field, saved, action="remove_protection").json()
    requested = change(editor_client, field, saved, action="request_retranslation").json()
    assert (
        requested["retranslation_requested"]
        and requested["target_revision"] != saved["target_revision"]
    )
    assert {key: requested[key] for key in ("freshness", "approved", "protected", "target")} == {
        key: saved[key] for key in ("freshness", "approved", "protected", "target")
    }
    assert reader_client.get(owner + "?locale=sv").json()["season_note"] == "Sommar"
    assert editor_client.get("/api/translations/processing").json()["jobs"]["total"] == 0
    assert change(editor_client, field, saved, action="cancel_retranslation").status_code == 412
    assert change(editor_client, field, requested, action="save", text="Sommar").json()[
        "retranslation_requested"
    ]
    assert edit_source(editor_client, owner, "season_note", "Summer", "Autumn").is_success
    promoted = change(editor_client, field, read(editor_client, field), action="promote").json()
    assert promoted["freshness"] == "current" and promoted["retranslation_requested"]
    cancelled = change(editor_client, field, promoted, action="cancel_retranslation").json()
    assert (
        cancelled["freshness"] == "current"
        and cancelled["approved"]
        and not cancelled["retranslation_requested"]
    )
    assert editor_client.put(
        "/api/translations/policies/location/season_note",
        json={"configuration_id": None},
    ).is_success
    assert (
        change(editor_client, field, cancelled, action="request_retranslation").status_code == 422
    )
    config_id = editor_client.get("/api/translations/configurations").json()[0]["id"]
    assert editor_client.put(
        "/api/translations/policies/location/season_note",
        json={"configuration_id": config_id},
    ).is_success
    assert change(editor_client, field, cancelled, action="request_retranslation").is_success
    corrected = change(
        editor_client, field, read(editor_client, field), action="save", text="Höst"
    ).json()
    assert corrected["freshness"] == "current" and not corrected["retranslation_requested"]
    with _db_session(editor_client) as db:
        from knut_vandrar_backend.models.translation import FieldTranslationHistory

        history = db.scalars(
            select(FieldTranslationHistory).where(
                FieldTranslationHistory.field_type == "location.season_note"
            )
        ).all()
        assert any(
            row.action == "request_retranslation" and row.snapshot["retranslation_requested"]
            for row in history
        )
        assert any(
            row.action == "cancel_retranslation" and not row.snapshot["retranslation_requested"]
            for row in history
        )


def test_requested_current_target_obeys_known_and_uncertain_worker_outcomes(
    editor_client: TestClient, worker_factory: sessionmaker[Session]
) -> None:
    owner, field = location(editor_client)
    owner_id = UUID(owner.split("/")[-1])
    saved = change(
        editor_client, field, read(editor_client, field), action="save", text="Sommar"
    ).json()
    released = change(editor_client, field, saved, action="remove_protection").json()
    requested = change(editor_client, field, released, action="request_retranslation").json()
    assert requested["freshness"] == "current"
    assert editor_client.get("/api/translations/editorial-counts").json()["ai"] == 6
    with worker_factory.begin() as db:
        assert enqueue(db, FIELDS["location.season_note"], owner_id, "sv", "test-model")

    assert (
        change(
            editor_client, field, read(editor_client, field), action="cancel_retranslation"
        ).status_code
        == 409
    )
    assert (
        change(
            editor_client, field, read(editor_client, field), action="request_retranslation"
        ).status_code
        == 409
    )

    def lose_outcome(**_: Any) -> FieldResult:
        raise field_provider.uncertain_outcome()

    assert worker.run_once(lose_outcome, worker_factory)
    failed = read(editor_client, field)
    assert (
        failed["target"] == "Sommar"
        and failed["retranslation_requested"]
        and failed["freshness"] == "current"
    )
    assert change(editor_client, field, failed, action="cancel_retranslation").is_success
    assert change(
        editor_client, field, read(editor_client, field), action="request_retranslation"
    ).is_success
    assert editor_client.get("/api/translations/editorial-counts").json()["ai"] == 5
    assert read(editor_client, field)["processing"] == "failed"
    with worker_factory.begin() as db:
        assert not enqueue(db, FIELDS["location.season_note"], owner_id, "sv", "test-model")
        previous = db.scalars(select(TranslationJob)).one()
        assert enqueue(
            db, FIELDS["location.season_note"], owner_id, "sv", "test-model", retry_of=previous.id
        )

    assert worker.run_once(lambda **_: FieldResult("Sommar", "test-model", {}), worker_factory)
    finished = read(editor_client, field)
    assert (
        finished["freshness"] == "current"
        and not finished["approved"]
        and not finished["retranslation_requested"]
    )
    assert editor_client.get("/api/translations/editorial-counts").json()["review"] == 1


def test_completed_submission_moves_to_history_after_final_job(
    editor_client: TestClient, worker_factory: sessionmaker[Session]
) -> None:
    owner, _ = location(editor_client)
    owner_id = UUID(owner.split("/")[-1])
    processing = "/api/translations/processing"
    submissions = processing + "/submissions"

    def translate(**_: Any) -> FieldResult:
        return FieldResult("Translation", "test-model", {})

    with worker_factory.begin() as db:
        assert enqueue(db, FIELDS["location.season_note"], owner_id, "sv", "test-model")
    (first,) = editor_client.get(processing).json()["models"]
    assert worker.run_once(translate, worker_factory)

    assert editor_client.get(processing).json()["models"] == []
    assert (
        editor_client.get(submissions).json()["items"][0]["submission_id"] == first["submission_id"]
    )

    queued = request_model(editor_client)
    assert queued > 1
    for _ in range(queued - 1):
        assert worker.run_once(translate, worker_factory)

    (last,) = editor_client.get(processing, params={"scope": "attention"}).json()["models"]
    assert last["counts"] == {"succeeded": queued - 1, "queued": 1}
    assert editor_client.get(submissions).json()["total"] == 1

    assert worker.run_once(translate, worker_factory)

    for scope in ("attention", "current"):
        current = editor_client.get(processing, params={"scope": scope}).json()
        assert current["models"] == []
        assert current["jobs"]["total"] == 0

    history = editor_client.get(submissions, params={"limit": 1}).json()
    assert history["total"] == 2
    assert history["items"] == [{**last, "counts": {"succeeded": queued}}]
    older = editor_client.get(submissions, params={"limit": 1, "offset": 1}).json()
    assert older["items"] == [{**first, "counts": {"succeeded": 1}}]

    details = editor_client.get(
        processing, params={"scope": "history", "submission_id": last["submission_id"]}
    ).json()["jobs"]
    assert details["total"] == queued
    assert len({job["id"] for job in details["items"]}) == queued
    assert all(
        job["status"] == "succeeded" and not job["current_submission"] for job in details["items"]
    )


def test_prior_submission_history_and_current_processing_attention(
    editor_client: TestClient, worker_factory: sessionmaker[Session]
) -> None:
    owner, field = location(editor_client)
    owner_id = UUID(owner.split("/")[-1])
    processing = "/api/translations/processing"
    with worker_factory.begin() as db:
        assert enqueue(db, FIELDS["location.season_note"], owner_id, "sv", "test-model")

    def lose_outcome(**_: Any) -> FieldResult:
        raise field_provider.uncertain_outcome()

    assert worker.run_once(lose_outcome, worker_factory)
    attention = editor_client.get(processing, params={"scope": "attention"}).json()
    (failed,) = attention["jobs"]["items"]
    assert failed["current_submission"]
    assert attention["models"][0]["counts"] == {"failed": 1}
    assert editor_client.get(processing + "/submissions").json()["total"] == 0
    with worker_factory.begin() as db:
        assert enqueue(db, FIELDS["location.name"], owner_id, "sv", "test-model")

    assert (
        editor_client.get("/api/translations/editorial-counts").json()["processing_signal"]
        == "error"
    )
    history = editor_client.get(processing + "/submissions?limit=1").json()
    assert history["total"] == 1
    assert history["items"][0]["submission_id"] == failed["submission_id"]
    assert history["items"][0]["counts"] == {"failed": 1}
    details = editor_client.get(processing + f"?submission_id={failed['submission_id']}").json()
    assert details["jobs"]["total"] == 1
    assert details["jobs"]["items"][0]["field_label"] == "Location season note"
    assert details["jobs"]["items"][0]["retry_model"] == "test-model"
    assert read(editor_client, field)["processing"] == "failed"


@pytest.mark.parametrize("outcome", ["ambiguous", "success", "worker_loss", "review_only"])
def test_dispatched_provider_outcomes_survive_writeback_changes(
    editor_client: TestClient,
    migrated_postgres: sessionmaker[Session],
    monkeypatch: pytest.MonkeyPatch,
    outcome: str,
) -> None:
    from knut_vandrar_backend.models.tag import Tag, TagTranslation
    from knut_vandrar_backend.models.translation import (
        TranslationConfiguration,
        TranslationFieldPolicy,
    )
    from knut_vandrar_backend.translations.content import set_source
    from knut_vandrar_backend.translations.field_provider import uncertain_outcome

    class WorkerLost(BaseException):
        pass

    monkeypatch.setattr(worker, "settings", replace(settings, openai_api_key="mock-key"))
    field = FIELDS["tag.name"]
    owner_id = uuid4()
    with migrated_postgres.begin() as db:
        db.add(Tag(id=owner_id, name_key=str(owner_id), icon="tag", position=100))
        db.flush()
        for locale, name in [
            ("en", "National park"),
            ("sv", "Nationalpark"),
            ("cs", "Národní park"),
        ]:
            db.add(TagTranslation(tag_id=owner_id, locale_code=locale, name=name))

        db.flush()
        unit = read_unit(db, field, owner_id, "sv")
        from knut_vandrar_backend.translations.lifecycle import write_target

        write_target(
            db,
            unit,
            "Nationalpark",
            action="generated",
            generation=Generation("openai", "test-model", "fixture", datetime.now(UTC)),
        )
        write_target(db, read_unit(db, field, owner_id, "en"), "Národní park", action="manual")
        policy = db.get(TranslationFieldPolicy, field.key)
        assert policy is not None
        cfg = db.get(TranslationConfiguration, policy.configuration_id)
        assert cfg is not None
        cfg.model = "test-model"
        cfg.reasoning_effort = "medium"
        db.flush()
        apply_action(db, read_unit(db, field, owner_id, "sv"), "request_retranslation")
        assert enqueue(db, field, owner_id, "sv", "test-model")

    def provider(**_: Any) -> FieldResult:
        with migrated_postgres.begin() as editor:
            owner = lock_owner(editor, field, owner_id)
            unit = read_unit(editor, field, owner_id, "sv")
            for action in ("approve", "revoke_approval", "promote"):
                apply_action(editor, read_unit(editor, field, owner_id, "sv"), action)
            if outcome != "review_only":
                set_source(editor, "tag", owner, {"name": "Different park"})
                # Identical approved input with a new source revision cannot inherit writeback.
                set_source(editor, "tag", owner, {"name": unit.source})

        with migrated_postgres() as observer:
            job = observer.scalar(
                select(TranslationJob).where(TranslationJob.entity_id == owner_id)
            )
            assert job is not None and job.dispatched_at is not None
            assert job.provider_outcome == "pending"
            if outcome == "review_only":
                assert job.status == "running"
            else:
                assert job.status == "superseded"
        if outcome == "ambiguous":
            raise uncertain_outcome()
        if outcome == "worker_loss":
            raise WorkerLost()

        return FieldResult("Sen översättning", "test-model", {"input_tokens": 3})

    if outcome == "worker_loss":
        with pytest.raises(WorkerLost):
            worker.run_once(provider, migrated_postgres)

        assert not worker.run_once(
            lambda **_: pytest.fail("Dispatched job resubmitted"), migrated_postgres
        )
    else:
        assert worker.run_once(provider, migrated_postgres)

    with migrated_postgres() as db:
        job = db.scalar(select(TranslationJob).where(TranslationJob.entity_id == owner_id))
        assert job is not None and job.dispatched_at is not None and job.attempts == 1
        job_id = job.id
        unit = read_unit(db, field, owner_id, "sv")
        if outcome == "review_only":
            assert unit.target == "Sen översättning"
        else:
            assert unit.target == "Nationalpark"

        if outcome in {"ambiguous", "worker_loss"}:
            assert job.status == "superseded" and job.provider_outcome == "uncertain"
            assert not enqueue(db, field, owner_id, "sv", "test-model")
        else:
            assert job.provider_outcome == "succeeded" and job.usage == {"input_tokens": 3}

    if outcome in {"ambiguous", "worker_loss"}:
        from knut_vandrar_backend.database import dependencies

        monkeypatch.setattr(dependencies, "SessionLocal", migrated_postgres)
        assert request_model(editor_client) == 0
        path = f"/api/translations/processing/{job_id}/retry"
        request = {"model": "test-model", "confirm_paid": True}
        assert editor_client.post(path, json=request).status_code == 422
        retry = editor_client.post(path, json={**request, "confirm_additional_charge": True})
        assert retry.is_success and retry.json() == {"queued": 1, "skipped": 0}
