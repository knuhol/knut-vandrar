"""Access decisions on nested resources and in concurrent PostgreSQL transactions."""

from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from threading import Event
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend.editorial import operations
from knut_vandrar_backend.editorial.access import purge_expired_events
from knut_vandrar_backend.models.editorial import EditorialCredential, EditorialEvent
from knut_vandrar_backend.models.hike import Hike
from tests.test_editorial_delivery import BASE, DRAFT, PUBLISHED, READ, issue, key, seed


@pytest.mark.parametrize("environment", ["local", "dev", "prod"])
@pytest.mark.parametrize(
    "published,grants",
    [(False, [READ]), (True, [READ]), (False, [READ, PUBLISHED]), (True, [READ, DRAFT])],
)
def test_nested_writes_require_current_grant(
    editor_client: TestClient,
    reader_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    api_database: sessionmaker[Session],
    environment: str,
    published: bool,
    grants: list[str],
) -> None:
    auth = issue(editor_client, monkeypatch, grants, environment)
    hike = seed(editor_client, api_database, published)
    prefix = f"{BASE}/hikes/{hike}"
    item = str(uuid4())
    headers = {**auth, "If-Match": '"' + "0" * 64 + '"', "Idempotency-Key": key()}
    for method, suffix, body in [
        ("PATCH", "/text/title", {"values": {"cs": "Fixture"}}),
        ("PATCH", "/photos/" + item + "/alt", {"values": {"en": "Fixture"}}),
        ("PATCH", "/photos/" + item + "/caption", {"values": {"cs": "Fixture"}}),
        ("DELETE", "/photos/" + item, None),
        ("PUT", "/photos/order", {"ids": [item]}),
        ("PUT", "/photos/featured", {"ids": [item]}),
        ("PUT", "/cover", {"photo_id": item}),
        ("POST", "/achievements", {"icon": "award", "title": {"values": {"cs": "Fixture"}}}),
        ("PATCH", "/achievements/" + item, {"sort_order": 1}),
        ("DELETE", "/achievements/" + item, None),
    ]:
        response = reader_client.request(method, prefix + suffix, json=body, headers=headers)
        assert response.status_code == 403, (suffix, response.json())
    for method, suffix in [("POST", "/photos"), ("PUT", "/photos/" + item)]:
        response = reader_client.request(
            method,
            prefix + suffix,
            content=b"fixture",
            headers={**headers, "Content-Type": "application/octet-stream"},
        )
        assert response.status_code == 403


def test_history_expiry_and_immutable_grants(
    editor_client: TestClient,
    reader_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    api_database: sessionmaker[Session],
) -> None:
    auth = issue(editor_client, monkeypatch, [READ, DRAFT], "local")
    with api_database.begin() as db:
        row = db.scalars(select(EditorialCredential)).one()
        row.created_at = datetime.now(UTC) - timedelta(days=2)
        row.expires_at = datetime.now(UTC) - timedelta(hours=1)
        creation = db.scalars(select(EditorialEvent)).one()
        creation.occurred_at = datetime.now(UTC) - timedelta(days=91)
    assert reader_client.get(BASE + "/context", headers=auth).status_code == 401
    with api_database() as db:
        purge_expired_events(db)
        remaining = db.scalars(select(EditorialEvent)).one()
        assert remaining.outcome == "denied"
        assert remaining.credential_id is not None
        assert db.get(EditorialCredential, remaining.credential_id) is not None


def test_waiting_writer_uses_committed_publication(
    postgres_editor_client: TestClient,
    postgres_reader_client: TestClient,
    postgres_api: sessionmaker[Session],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    auth = issue(postgres_editor_client, monkeypatch, [READ, DRAFT], "local")
    hike = seed(postgres_editor_client, postgres_api, False)
    path = f"{BASE}/hikes/{hike}/text/tagline"
    baseline = postgres_reader_client.get(path, headers=auth)
    assert baseline.status_code == 200
    waiting = Event()
    from knut_vandrar_backend.hikes.editing import lock_editor

    lock = lock_editor

    def observed_lock(db: Session, hike_id: UUID) -> Hike:
        waiting.set()
        return lock(db, hike_id)

    monkeypatch.setattr(operations, "lock_editor", observed_lock)
    with ThreadPoolExecutor(max_workers=1) as pool, postgres_api() as human:
        row = human.get_one(Hike, UUID(hike), with_for_update=True)
        writing = pool.submit(
            postgres_reader_client.patch,
            path,
            json={"values": {"cs": "Never committed"}},
            headers={**auth, "If-Match": baseline.headers["etag"], "Idempotency-Key": key()},
        )
        try:
            assert waiting.wait(10)
            row.published = True
            human.commit()
        finally:
            human.rollback()
        assert writing.result(timeout=15).status_code == 403
    assert (
        postgres_reader_client.get(path, headers=auth).json()["values"] == baseline.json()["values"]
    )


def test_editorial_content_limits_even_with_all_grants(
    editor_client: TestClient,
    reader_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    api_database: sessionmaker[Session],
) -> None:
    auth = issue(editor_client, monkeypatch, [READ, DRAFT, PUBLISHED], "local")
    hike = seed(editor_client, api_database, False)
    resource = f"{BASE}/hikes/{hike}"
    baseline = reader_client.get(resource, headers=auth).json()
    path = resource + "/text/title"
    headers = {
        **auth,
        "If-Match": reader_client.get(path, headers=auth).headers["etag"],
        "Idempotency-Key": key(),
    }
    credential = reader_client.get(BASE + "/context", headers=auth).json()["credential_id"]
    for field in ("published", "status", "distance_km", "location_id", "tracking_start_at"):
        result = reader_client.patch(
            path, json={"values": {"cs": "Fixture"}, field: True}, headers=headers
        )
        assert result.status_code == 422
    for method, target, payload in (
        ("PATCH", "/api/hikes/" + hike, {"published": True}),
        ("DELETE", "/api/hikes/" + hike, None),
        ("PATCH", "/api/settings/mapshare", {}),
        (
            "POST",
            "/api/admin/api-access/credentials",
            {"permissions": [READ, PUBLISHED], "name": "Fixture"},
        ),
    ):
        result = reader_client.request(method, target, json=payload, headers=auth)
        assert result.status_code == 401
    assert (
        reader_client.patch(
            f"/api/admin/api-access/credentials/{credential}",
            json={"permissions": [PUBLISHED]},
            headers=auth,
        ).status_code
        == 404
    )
    assert reader_client.get(resource, headers=auth).json() == baseline
