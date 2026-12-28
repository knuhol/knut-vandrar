"""Write authentication, public reads, and credential redaction."""

import json
import re
from collections.abc import Mapping
from dataclasses import replace

import pytest
from fastapi.routing import APIRoute, iter_route_contexts
from fastapi.testclient import TestClient

from knut_vandrar_backend.api import auth
from knut_vandrar_backend.main import app
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking import replay
from tests.conftest import seed_published_hike
from tests.helpers import (
    TEST_WRITE_TOKEN,
)

ADMIN_BEARER: dict[str, list[str]] = {"AdminBearer": []}

# Public reads can serve a filtered anonymous response or an editorial preview. All other
# operations are private. Review this public surface whenever adding a route.
PUBLIC_READS = {
    "/",
    "/api/health",
    "/health",
    "/api/hikes",
    "/api/hikes/collection",
    "/api/hikes/collection-map",
    "/api/hikes/ongoing",
    "/api/hikes/{hike_id}",
    "/api/hikes/fallback/cover-image",
    "/api/hikes/{hike_id}/cover-image",
    "/api/hikes/{locale}/{slug}",
    "/api/hikes/{hike_id}/neighbors/{locale}",
    "/api/hikes/{hike_id}/planned-map",
    "/api/hikes/{hike_id}/route.gpx",
    "/api/hikes/{hike_id}/tracking-progress",
    "/api/hikes/{hike_id}/overnight-stays",
    "/api/hikes/{hike_id}/photos",
    "/api/photos",
    "/api/photos/{photo_id}",
    "/api/photos/{photo_id}/images/{variant}/{digest}",
    "/api/discovery/hikes",
    "/api/locations",
    "/api/locations/{location_id}",
    "/api/locations/{location_id}/logo",
    "/api/locations/collection",
    "/api/locations/collection-geometry",
    "/api/locations/recommendations",
    "/api/locations/{location_id}/destination",
    "/api/locations/{location_id}/photos",
    "/api/locations/{location_id}/photos/{photo_id}/images/{variant}/{digest}",
    "/api/locations/{location_id}/cover-image",
    "/api/hike-geographic-labels/{entity_id}",
    "/api/achievements",
    "/api/achievements/{entity_id}",
    "/api/pages",
    "/api/pages/{page_key}",
}


@pytest.mark.parametrize(
    "authorization",
    [None, "", "Basic anything", "Bearer wrong-token", "Bearer", "Bearer wrong token"],
    ids=[
        "missing-header",
        "empty-header",
        "wrong-auth-scheme",
        "incorrect-token",
        "missing-bearer-token",
        "token-with-spaces",
    ],
)
def test_write_auth_rejects_missing_or_invalid_credentials(
    reader_client: TestClient, authorization: str | None
) -> None:
    if authorization is not None:
        headers = {"Authorization": authorization}
    else:
        headers = {}

    response = reader_client.post("/api/hike-imports", headers=headers, json={})
    assert response.status_code == 401, response.text
    assert response.headers["www-authenticate"] == "Bearer"
    assert TEST_WRITE_TOKEN not in response.text


def test_reads_and_cors_preflight_are_public(reader_client: TestClient) -> None:
    for path in [
        "/health",
        "/api/hikes",
        "/api/locations",
        "/api/achievements",
        "/openapi.json",
    ]:
        assert reader_client.get(path).status_code == 200

    for path in [
        "/api/admin/tags",
        "/api/admin-search?q=fixture",
        "/api/hike-imports/00000000-0000-0000-0000-000000000001/datasets",
        "/api/hike-imports/00000000-0000-0000-0000-000000000001/recording-template-preview",
    ]:
        assert reader_client.get(path).status_code == 401

    response = reader_client.options(
        "/api/hikes",
        headers={
            "Origin": settings.cors_origins[0],
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,content-type",
        },
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == settings.cors_origins[0]
    assert (
        reader_client.get("/health", headers={"Authorization": "Bearer wrong"}).status_code == 200
    )


def test_writes_fail_closed_without_configuration(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(auth, "settings", replace(settings, api_write_token=None))
    assert editor_client.post("/api/translations/models/submit").status_code == 503
    assert editor_client.get("/api/hikes").status_code == 200


def test_new_write_routes_inherit_authentication(editor_client: TestClient) -> None:
    def future_write() -> dict[str, bool]:
        return {"ok": True}

    app.add_api_route("/_test/future-write", future_write, methods=["PATCH"])
    route = app.router.routes[-1]
    try:
        assert (
            editor_client.patch(
                "/_test/future-write", headers={"Authorization": "Bearer wrong"}
            ).status_code
            == 401
        )
        assert editor_client.patch("/_test/future-write").json() == {"ok": True}
    finally:
        app.router.routes.remove(route)


def documents_access(
    schema: Mapping[str, object], operation: Mapping[str, object], *, private: bool
) -> bool:
    # Each entry in a security array is an alternative. An operation-level array
    # replaces the schema default, including an explicit empty array on a public read.
    effective = operation.get("security", schema.get("security", []))

    if private:
        expected = [ADMIN_BEARER]
    else:
        expected = []

    return effective == expected


def test_openapi_security_inheritance_and_anonymous_alternatives() -> None:
    defaults = {"security": [ADMIN_BEARER]}
    assert documents_access(defaults, {}, private=True)
    assert not documents_access(defaults, {}, private=False)
    assert documents_access(defaults, {"security": []}, private=False)
    assert not documents_access(defaults, {"security": []}, private=True)
    optional = {"security": [ADMIN_BEARER, {}]}
    assert not documents_access(defaults, optional, private=True)
    assert not documents_access(optional, {}, private=True)
    assert not documents_access({}, {"security": [ADMIN_BEARER, {"OtherScheme": []}]}, private=True)


def test_openapi_documents_the_runtime_and_intended_access_policy(
    reader_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Exercise the replay authorization dependency while its local-only feature is available.
    monkeypatch.setattr(replay, "settings", replace(settings, deployment_environment="local"))
    schema = reader_client.get("/openapi.json").json()
    assert schema["components"]["securitySchemes"]["AdminBearer"]["scheme"] == "bearer"
    seen_public = set()
    for route in iter_route_contexts(app.routes):
        if not isinstance(route.route, APIRoute):
            continue

        pending = [route.dependant]
        guards = set()
        while pending:
            dependency = pending.pop()
            guards.add(dependency.call)
            pending.extend(dependency.dependencies)

        for method in route.methods or ():
            assert route.path_format
            write = method not in auth.READ_METHODS
            if write:
                assert auth.require_write_auth in guards, (method, route.path_format)

            private = write or route.path_format not in PUBLIC_READS
            if not write:
                assert (auth.require_admin_auth in guards) == private, route.path_format
                if private:
                    # Authorization runs before resource lookup or parameter validation.
                    path = re.sub(
                        r"\{[^}]+\}", "00000000-0000-0000-0000-000000000001", route.path_format
                    )
                    assert reader_client.get(path).status_code == 401, route.path_format
                else:
                    seen_public.add(route.path_format)
            if not route.include_in_schema:
                assert (method, route.path_format, route.route.endpoint) == (
                    "POST",
                    "/_test/published-hikes",
                    seed_published_hike,
                ), "Production API routes require a reviewed schema declaration"
                continue

            operation = schema["paths"][route.path_format][method.lower()]
            assert documents_access(schema, operation, private=private), (method, route.path_format)
            if private:
                assert {"401", "503"} <= operation["responses"].keys()

    assert seen_public == PUBLIC_READS
    assert TEST_WRITE_TOKEN not in json.dumps(schema)


def test_token_configuration_validation_and_redaction(monkeypatch: pytest.MonkeyPatch) -> None:
    from knut_vandrar_backend.settings import _write_token

    monkeypatch.delenv("API_WRITE_TOKEN", raising=False)
    assert _write_token() is None
    for value in ["", "   "]:
        monkeypatch.setenv("API_WRITE_TOKEN", value)
        assert _write_token() is None

    for value in ["short", "a" * 129, "x " * 32]:
        monkeypatch.setenv("API_WRITE_TOKEN", value)
        with pytest.raises(RuntimeError, match="API_WRITE_TOKEN"):
            _write_token()

    monkeypatch.setenv("API_WRITE_TOKEN", TEST_WRITE_TOKEN)
    token = _write_token()
    assert token is not None and token.get_secret_value() == TEST_WRITE_TOKEN
    assert TEST_WRITE_TOKEN not in repr(token)
    assert TEST_WRITE_TOKEN not in repr(replace(settings, api_write_token=token))
