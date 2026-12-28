"""Exercise the actual mounted editorial API and its separate management identity."""

import secrets
from dataclasses import replace
from itertools import combinations

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import select, text
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend.api import api_access
from knut_vandrar_backend.editorial import access
from knut_vandrar_backend.editorial.credentials import Permission, validate_grants
from knut_vandrar_backend.models.editorial import EditorialCredential
from knut_vandrar_backend.settings import settings

MANAGE = "/api/admin/api-access"
API = "https://testserver/api/editorial/v1"
READ = "read_hikes"
DRAFT = "write_draft_hikes"
PUBLISHED = "write_published_hikes"


def test_every_credential_scope_combination() -> None:
    valid_groups = [
        [],
        [READ],
        [READ, DRAFT],
        [READ, PUBLISHED],
        [READ, DRAFT, PUBLISHED],
    ]
    allowed = {
        tuple(hikes + [grant.replace("hikes", "locations") for grant in locations])
        for hikes in valid_groups
        for locations in valid_groups
        if hikes or locations
    }
    for size in range(len(Permission) + 1):
        for grants in combinations(Permission, size):
            if grants in allowed:
                validate_grants(list(grants))
            else:
                with pytest.raises(ValueError):
                    validate_grants(list(grants))


class PrivateHeader(str):
    """Keep disposable credential values out of pytest assertion explanations."""

    def __repr__(self) -> str:
        return "<redacted>"


@pytest.fixture
def proof(monkeypatch: pytest.MonkeyPatch) -> dict[str, str]:
    proxy = secrets.token_urlsafe(32)
    configured = replace(
        settings,
        deployment_environment="local",
        api_access_proxy_secret=SecretStr(proxy),
        editorial_binding_key=SecretStr(secrets.token_urlsafe(32)),
    )
    monkeypatch.setattr(access, "settings", configured)
    monkeypatch.setattr(api_access, "settings", configured)

    return {"X-API-Access-Proof": PrivateHeader(proxy)}


@pytest.mark.parametrize(
    "grants",
    [
        [DRAFT],
        [PUBLISHED],
        [DRAFT, PUBLISHED],
        [],
        [READ, READ],
        [READ, "write_draft_locations"],
        ["read_locations", PUBLISHED],
        ["read_locations", DRAFT],
        [READ, "write_published_locations"],
    ],
)
def test_require_explicit_read(
    editor_client: TestClient, proof: dict[str, str], grants: list[str]
) -> None:
    response = editor_client.post(
        MANAGE + "/credentials", headers=proof, json={"name": "Test", "permissions": grants}
    )
    assert response.status_code == 422


@pytest.mark.parametrize(
    "grants",
    [
        [READ],
        [READ, DRAFT],
        [READ, PUBLISHED],
        [READ, DRAFT, PUBLISHED],
        ["read_locations"],
        ["read_locations", "write_draft_locations"],
        ["read_locations", "write_published_locations"],
        [
            READ,
            DRAFT,
            PUBLISHED,
            "read_locations",
            "write_draft_locations",
            "write_published_locations",
        ],
    ],
)
def test_credential_lifecycle(
    editor_client: TestClient,
    reader_client: TestClient,
    api_database: sessionmaker[Session],
    proof: dict[str, str],
    grants: list[str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    identity = reader_client.get(API + "/identity")
    assert identity.json() == {"environment": "local", "issuer": access.deployment().issuer}
    assert reader_client.get(API + "/context").status_code == 401
    assert editor_client.get(MANAGE + "/credentials").status_code == 403
    assert reader_client.get(MANAGE + "/credentials", headers=proof).status_code == 401
    created = editor_client.post(
        MANAGE + "/credentials", headers=proof, json={"name": "Delivery", "permissions": grants}
    )
    assert created.status_code == 201
    token = created.json()["token"]
    credential_id = created.json()["credential"]["id"]
    headers = {"Authorization": PrivateHeader("Bearer " + token)}
    assert reader_client.get(API + "/context", headers=headers).json()["permissions"] == grants
    protected = reader_client.get(MANAGE + "/credentials", headers=headers)
    assert protected.status_code == 401
    assert protected.headers["x-request-id"]
    with monkeypatch.context() as patch:
        patch.setattr(
            access,
            "settings",
            replace(access.settings, editorial_binding_key=SecretStr(secrets.token_urlsafe(32))),
        )
        assert reader_client.get(API + "/context", headers=headers).status_code == 401
    listed = editor_client.get(MANAGE + "/credentials", headers=proof)
    assert "issuer" not in created.json()
    assert "issuer" not in listed.json()[0]
    assert listed.json()[0]["last_used_at"] and token not in listed.text
    result = editor_client.post(f"{MANAGE}/credentials/{credential_id}/revoke", headers=proof)
    assert result.status_code == 200 and result.json()["revoked_at"]
    assert reader_client.get(API + "/context", headers=headers).status_code == 401
    events = editor_client.get(
        MANAGE + "/events", params={"credential_id": credential_id}, headers=proof
    )
    assert [row["operation"] for row in events.json()["items"]] == [
        "editorial_request",
        "revoke_credential",
        "list_credentials",
        "create_credential",
    ]
    assert token not in events.text


def test_access_log_pages_keep_the_filtered_count(
    editor_client: TestClient, proof: dict[str, str]
) -> None:
    for name in ("First", "Second", "Third"):
        created = editor_client.post(
            MANAGE + "/credentials", headers=proof, json={"name": name, "permissions": [READ]}
        )
        assert created.status_code == 201
    params = {"outcome": "successful", "page_size": "2"}
    first = editor_client.get(MANAGE + "/events", params=params, headers=proof).json()
    second = editor_client.get(
        MANAGE + "/events", params={**params, "page": "2"}, headers=proof
    ).json()
    assert first["total"] == second["total"] == 3
    assert [row["credential_name"] for row in first["items"]] == ["Third", "Second"]
    assert [row["credential_name"] for row in second["items"]] == ["First"]
    for size in (0, 51):
        response = editor_client.get(MANAGE + "/events", params={"page_size": size}, headers=proof)
        assert response.status_code == 422


def test_reject_legacy_malformed_write_only_row(
    reader_client: TestClient,
    editor_client: TestClient,
    api_database: sessionmaker[Session],
    proof: dict[str, str],
) -> None:
    created = editor_client.post(
        MANAGE + "/credentials",
        headers=proof,
        json={"name": "Fixture", "permissions": [READ, DRAFT]},
    )
    assert created.status_code == 201
    with api_database.begin() as db:
        # Simulate previously imported malformed data in this disposable SQLite fixture.
        db.execute(text("PRAGMA ignore_check_constraints = ON"))
        try:
            row = db.scalars(select(EditorialCredential)).one()
            row.can_read = False
            db.flush()
        finally:
            db.execute(text("PRAGMA ignore_check_constraints = OFF"))
    headers = {"Authorization": PrivateHeader("Bearer " + created.json()["token"])}
    assert reader_client.get(API + "/context", headers=headers).status_code == 401
    assert reader_client.post(API + "/hikes", headers=headers).status_code == 401
