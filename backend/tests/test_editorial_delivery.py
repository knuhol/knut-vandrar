"""Check independent editorial operations through the same mounted API clients use."""

import secrets
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path
from time import time
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend.api import api_access
from knut_vandrar_backend.editorial import access, operations
from knut_vandrar_backend.hikes.editing import update_hike_source
from knut_vandrar_backend.models.editorial import EditorialCredential, EditorialEvent
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.photo import Photo, PhotoTranslation
from knut_vandrar_backend.models.translation import TranslationFieldPolicy
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.translations.fields import FIELDS
from knut_vandrar_backend.translations.lifecycle import Generation, read_unit, write_target
from tests.helpers import _planned_payload, _png_image
from tests.test_editorial_access import PrivateHeader

BASE = "https://testserver/api/editorial/v1"
MANAGE = "/api/admin/api-access/credentials"
READ = "read_hikes"
DRAFT = "write_draft_hikes"
PUBLISHED = "write_published_hikes"


@pytest.fixture(autouse=True)
def manual_delivery_fields(api_database: sessionmaker[Session]) -> None:
    with api_database.begin() as db:
        for name in ("hike.hiking_locality", "photo.caption", "photo.alt", "achievement.title"):
            db.get_one(TranslationFieldPolicy, name).configuration_id = None


def issue(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, grants: list[str], environment: str
) -> dict[str, str]:
    proxy = secrets.token_urlsafe(32)
    configured = replace(
        settings,
        deployment_environment=environment,
        editorial_binding_key=SecretStr(secrets.token_urlsafe(32)),
        api_access_proxy_secret=SecretStr(proxy),
    )
    for module in (access, api_access):
        monkeypatch.setattr(module, "settings", configured)
    result = client.post(
        MANAGE, json={"name": "Test", "permissions": grants}, headers={"X-API-Access-Proof": proxy}
    )
    assert result.status_code == 201

    return {"Authorization": PrivateHeader("Bearer " + result.json()["token"])}


def key() -> str:
    return f"{int(time())}.{uuid4().hex}"


def seed(editor: TestClient, db: sessionmaker[Session], published: bool) -> str:
    response = editor.post("/_test/published-hikes", json=_planned_payload())
    assert response.status_code == 201
    id = str(response.json()["id"])
    if not published:
        with db.begin() as session:
            row = session.get_one(Hike, UUID(id))
            row.published = False

    return id


@pytest.mark.parametrize("field", ["tagline", "hiking_locality"])
@pytest.mark.parametrize("environment", ["local", "dev", "prod"])
@pytest.mark.parametrize("published", [False, True])
@pytest.mark.parametrize(
    "grants", [[READ], [READ, DRAFT], [READ, PUBLISHED], [READ, DRAFT, PUBLISHED]]
)
def test_text_grants_and_replay(
    editor_client: TestClient,
    reader_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    api_database: sessionmaker[Session],
    environment: str,
    published: bool,
    grants: list[str],
    field: str,
) -> None:
    auth = issue(editor_client, monkeypatch, grants, environment)
    hike = seed(editor_client, api_database, published)
    detail_path = f"{BASE}/hikes/{hike}"
    path = f"{detail_path}/text/{field}"
    previous = reader_client.get(path, headers=auth)
    assert previous.status_code == 200
    headers = {**auth, "If-Match": previous.headers["etag"], "Idempotency-Key": key()}
    body = {"values": {"cs": "Fixture CS", "en": "Fixture EN", "sv": "Fixture SV"}}
    result = reader_client.patch(path, json=body, headers=headers)
    expected = DRAFT
    if published:
        expected = PUBLISHED
    if expected not in grants:
        assert result.status_code == 403
        assert reader_client.get(path, headers=auth).json() == previous.json()

        return
    assert result.status_code == 200, result.json()
    assert result.json()["outcome"] == "committed"
    readback = reader_client.get(path, headers=auth)
    assert readback.json()["values"] == body["values"]
    assert reader_client.get(detail_path, headers=auth).json()["fields"][field] == readback.json()
    assert reader_client.patch(path, json=body, headers=headers).json()["replayed"]
    receipt = reader_client.get(BASE + "/receipts/" + headers["Idempotency-Key"], headers=auth)
    assert receipt.json()["request_id"] == result.headers["x-request-id"]
    assert (
        reader_client.patch(path, json={"values": {"en": "different"}}, headers=headers).status_code
        == 409
    )
    assert (
        reader_client.patch(
            path, json=body, headers={**headers, "Idempotency-Key": key()}
        ).status_code
        == 412
    )


@pytest.mark.parametrize("name", ["tagline", "hiking_locality"])
def test_source_removal_requires_explicit_translation_clears(
    editor_client: TestClient,
    reader_client: TestClient,
    api_database: sessionmaker[Session],
    monkeypatch: pytest.MonkeyPatch,
    name: str,
) -> None:
    auth = issue(editor_client, monkeypatch, [READ, PUBLISHED], "local")
    hike = seed(editor_client, api_database, True)
    field = FIELDS[f"hike.{name}"]
    with api_database.begin() as db:
        owner = db.get_one(Hike, UUID(hike))
        update_hike_source(db, owner, {name: "Český text"}, None)
        db.flush()
        generation = Generation("openai", "test-model", "fixture", datetime.now(UTC))
        english = read_unit(db, field, UUID(hike), "en")
        write_target(db, english, "English text", action="generated", generation=generation)
        swedish = read_unit(db, field, UUID(hike), "sv")
        write_target(db, swedish, "Swedish text", action="manual")
    path = f"{BASE}/hikes/{hike}/text/{name}"
    previous = reader_client.get(path, headers=auth)
    assert previous.status_code == 200
    headers = {**auth, "If-Match": previous.headers["etag"]}
    confirmation = {"sv": previous.json()["targets"]["sv"]["revision"]}
    omitted = reader_client.patch(
        path,
        headers={**headers, "Idempotency-Key": key()},
        json={"values": {"cs": None, "sv": None}, "confirm_removal": confirmation},
    )
    assert omitted.status_code == 422, omitted.json()
    assert reader_client.get(path, headers=auth).json() == previous.json()

    values = {"cs": None, "en": None, "sv": None}
    unconfirmed = reader_client.patch(
        path, headers={**headers, "Idempotency-Key": key()}, json={"values": values}
    )
    assert unconfirmed.status_code == 409, unconfirmed.json()
    assert reader_client.get(path, headers=auth).json() == previous.json()

    exact = reader_client.patch(
        path,
        headers={**headers, "Idempotency-Key": key()},
        json={"values": values, "confirm_removal": confirmation},
    )
    assert exact.status_code == 200, exact.json()
    assert reader_client.get(path, headers=auth).json()["values"] == values


def legacy_photo(db_factory: sessionmaker[Session], hike: str, caption: str | None = None) -> UUID:
    photo = uuid4()
    with db_factory.begin() as db:
        db.add(
            Photo(
                id=photo,
                hike_id=UUID(hike),
                width=160,
                height=120,
                digest="a" * 64,
                original_type="image/png",
            )
        )
        db.flush()
        db.add(PhotoTranslation(photo_id=photo, locale_code="en", alt="", caption=caption))

    return photo


def test_caption_creates_missing_czech_photo_translation(
    editor_client: TestClient,
    reader_client: TestClient,
    api_database: sessionmaker[Session],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    auth = issue(editor_client, monkeypatch, [READ, PUBLISHED], "local")
    hike = seed(editor_client, api_database, True)
    photo = legacy_photo(api_database, hike)
    item = f"{BASE}/hikes/{hike}/photos/{photo}"
    previous = reader_client.get(item + "/caption", headers=auth)
    assert previous.status_code == 200
    values = {"cs": "Na hřebeni", "en": "On the ridge", "sv": "På åsen"}
    result = reader_client.patch(
        item + "/caption",
        json={"values": values},
        headers={**auth, "If-Match": previous.headers["etag"], "Idempotency-Key": key()},
    )
    assert result.status_code == 200, result.json()
    assert reader_client.get(item + "/caption", headers=auth).json()["values"] == values
    assert reader_client.get(item + "/alt", headers=auth).json()["values"]["cs"] == ""


def test_clear_legacy_caption_without_czech_source(
    editor_client: TestClient,
    reader_client: TestClient,
    api_database: sessionmaker[Session],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    auth = issue(editor_client, monkeypatch, [READ, DRAFT], "local")
    hike = seed(editor_client, api_database, False)
    photo = legacy_photo(api_database, hike, "Legacy English caption")
    path = f"{BASE}/hikes/{hike}/photos/{photo}/caption"
    previous = reader_client.get(path, headers=auth)
    assert previous.status_code == 200
    assert previous.json()["values"] == {"cs": None, "en": "Legacy English caption", "sv": None}
    headers = {**auth, "If-Match": previous.headers["etag"]}
    values = {"cs": None, "en": None}
    result = reader_client.patch(
        path, json={"values": values}, headers={**headers, "Idempotency-Key": key()}
    )
    assert result.status_code == 200, result.json()
    readback = reader_client.get(path, headers=auth)
    assert readback.json()["values"] == {"cs": None, "en": None, "sv": None}
    assert readback.headers["etag"] == result.json()["revision"]


def test_reorder_same_featured_photos(
    editor_client: TestClient,
    reader_client: TestClient,
    api_database: sessionmaker[Session],
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    from knut_vandrar_backend.api import photos
    from knut_vandrar_backend.editorial import gallery

    for module in (operations, photos, gallery):
        monkeypatch.setattr(module, "settings", replace(settings, media_root=tmp_path))
    auth = issue(editor_client, monkeypatch, [READ, DRAFT], "local")
    hike = seed(editor_client, api_database, False)
    path = f"{BASE}/hikes/{hike}/photos"
    ids = []
    for size in ((160, 120), (240, 160)):
        state = reader_client.get(path, headers=auth)
        result = reader_client.post(
            path,
            content=_png_image(size),
            headers={
                **auth,
                "If-Match": state.headers["etag"],
                "Idempotency-Key": key(),
                "Content-Type": "application/octet-stream",
            },
        )
        assert result.status_code == 201, result.json()
        ids.append(result.json()["item_id"])

    featured = path + "/featured"
    for selection in (ids, ids[::-1]):
        state = reader_client.get(featured, headers=auth)
        result = reader_client.put(
            featured,
            json={"ids": selection},
            headers={**auth, "If-Match": state.headers["etag"], "Idempotency-Key": key()},
        )
        assert result.status_code == 200, result.json()
        readback = reader_client.get(featured, headers=auth)
        assert readback.json()["featured"] == selection
        assert readback.headers["etag"] == result.json()["revision"]


@pytest.mark.parametrize("environment", ["local", "dev", "prod"])
@pytest.mark.parametrize("published,permission", [(False, DRAFT), (True, PUBLISHED)])
def test_photo_delivery_and_ownership(
    environment: str,
    published: bool,
    permission: str,
    editor_client: TestClient,
    reader_client: TestClient,
    api_database: sessionmaker[Session],
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    from knut_vandrar_backend.api import photos
    from knut_vandrar_backend.editorial import gallery

    for module in (operations, photos, gallery):
        monkeypatch.setattr(module, "settings", replace(settings, media_root=tmp_path))
    auth = issue(editor_client, monkeypatch, [READ, permission], environment)
    hike = seed(editor_client, api_database, published)
    other = seed(editor_client, api_database, published)
    path = f"{BASE}/hikes/{hike}/photos"

    def conditional(target: str) -> dict[str, str]:
        result = reader_client.get(target, headers=auth)
        assert result.status_code == 200

        return {**auth, "If-Match": result.headers["etag"], "Idempotency-Key": key()}

    data = _png_image((160, 120))
    upload = {**conditional(path), "Content-Type": "application/octet-stream"}
    saved = reader_client.post(path, content=data, headers=upload)
    assert saved.status_code == 201, saved.json()
    photo = saved.json()["item_id"]
    assert reader_client.post(path, content=data, headers=upload).json()["item_id"] == photo
    assert (
        reader_client.post(
            path,
            content=data,
            headers={**conditional(path), "Content-Type": "application/octet-stream"},
        ).status_code
        == 409
    )
    item = path + "/" + photo
    assert (
        reader_client.get(f"{BASE}/hikes/{other}/photos/{photo}", headers=auth).status_code == 404
    )
    assert reader_client.get(item + "/images/thumbnail", headers=auth).status_code == 200
    for field in ("alt", "caption"):
        result = reader_client.patch(
            item + "/" + field,
            json={"values": {"cs": "Fixture", "en": "English", "sv": "Svenska"}},
            headers=conditional(item + "/" + field),
        )
        assert result.status_code == 200, result.json()
    cover = f"{BASE}/hikes/{hike}/cover"
    for target, body in (
        (cover, {"photo_id": photo}),
        (path + "/featured", {"ids": [photo]}),
        (path + "/order", {"ids": [photo]}),
    ):
        assert reader_client.put(target, json=body, headers=conditional(target)).status_code == 200
    replace_headers = {**conditional(item), "Content-Type": "application/octet-stream"}
    replaced = reader_client.put(item, content=_png_image((240, 160)), headers=replace_headers)
    assert replaced.status_code == 200, replaced.json()
    assert reader_client.delete(item, headers=conditional(item)).status_code == 409
    removal = conditional(item)
    target = item + "?remove_cover=true&remove_featured=true"
    assert reader_client.delete(target, headers=removal).status_code == 200
    assert reader_client.delete(target, headers=removal).json()["replayed"]
    assert reader_client.get(item, headers=auth).status_code == 404


@pytest.mark.parametrize("environment", ["local", "dev", "prod"])
@pytest.mark.parametrize("published,permission", [(False, DRAFT), (True, PUBLISHED)])
def test_achievement_delivery(
    environment: str,
    published: bool,
    permission: str,
    editor_client: TestClient,
    reader_client: TestClient,
    api_database: sessionmaker[Session],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    auth = issue(editor_client, monkeypatch, [READ, permission], environment)
    hike = seed(editor_client, api_database, published)
    other = seed(editor_client, api_database, published)
    collection = f"{BASE}/hikes/{hike}/achievements"

    def headers(path: str) -> dict[str, str]:
        observed = reader_client.get(path, headers=auth)
        assert observed.status_code == 200

        return {**auth, "If-Match": observed.headers["etag"], "Idempotency-Key": key()}

    empty = reader_client.get(collection, headers=auth).json()
    assert empty["items"] == []
    assert empty["configuration"] == {"title": "manual", "description": "automatic"}
    if published:
        incomplete = {"icon": "award", "title": {"values": {"cs": "Vrchol"}}}
        assert (
            reader_client.post(collection, headers=headers(collection), json=incomplete).status_code
            == 422
        )
        assert reader_client.get(collection, headers=auth).json() == empty

    titles = {"cs": "Vrchol", "en": "Summit", "sv": "Topp"}
    body = {"icon": "award", "title": {"values": titles}}
    create = reader_client.post(collection, headers=headers(collection), json=body)
    assert create.status_code == 201, create.json()
    item = collection + "/" + create.json()["item_id"]
    assert reader_client.get(item, headers=auth).json()["title"]["values"] == titles
    foreign = item.replace(hike, other)
    assert (
        reader_client.patch(foreign, headers=headers(item), json={"sort_order": 5}).status_code
        == 404
    )
    edit = reader_client.patch(item, headers=headers(item), json={"sort_order": 5})
    assert edit.status_code == 200, edit.json()
    assert reader_client.get(item, headers=auth).json()["sort_order"] == 5
    assert reader_client.delete(item, headers=headers(item)).status_code == 200
    assert reader_client.get(item, headers=auth).status_code == 404


def test_reconcile_lost_commit_acknowledgement(
    editor_client: TestClient,
    reader_client: TestClient,
    api_database: sessionmaker[Session],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    auth = issue(editor_client, monkeypatch, [READ, DRAFT], "local")
    hike = seed(editor_client, api_database, False)
    path = f"{BASE}/hikes/{hike}/text/tagline"
    baseline = reader_client.get(path, headers=auth)
    operation_id = key()
    commit = Session.commit
    interrupted = False

    def lose_acknowledgement(db: Session) -> None:
        nonlocal interrupted
        saving = any(
            isinstance(row, EditorialEvent) and row.operation_id == operation_id
            for row in db.identity_map.values()
        )
        commit(db)
        if saving and not interrupted:
            interrupted = True
            raise OperationalError("COMMIT", None, OSError("Fixture connection interrupted"))

    monkeypatch.setattr(Session, "commit", lose_acknowledgement)
    response = reader_client.patch(
        path,
        headers={**auth, "If-Match": baseline.headers["etag"], "Idempotency-Key": operation_id},
        json={"values": {"cs": "Ověření"}},
    )
    assert interrupted
    assert response.status_code == 200 and response.json()["outcome"] == "committed"
    receipt = reader_client.get(BASE + "/receipts/" + operation_id, headers=auth)
    assert receipt.json() == response.json()
    observed = reader_client.get(path, headers=auth)
    assert observed.json()["values"]["cs"] == "Ověření"
    second = reader_client.patch(
        path,
        headers={**auth, "If-Match": observed.headers["etag"], "Idempotency-Key": key()},
        json={"values": {"cs": "Další úprava"}},
    )
    assert second.status_code == 200
    proxy = access.settings.api_access_proxy_secret
    assert proxy is not None
    human = {"X-API-Access-Proof": PrivateHeader(proxy.get_secret_value())}
    credential = reader_client.get(BASE + "/context", headers=auth).json()["credential_id"]
    assert editor_client.post(f"{MANAGE}/{credential}/revoke", headers=human).status_code == 200
    denied = reader_client.get(BASE + "/receipts/" + operation_id, headers=auth)
    assert denied.status_code == 401
    log = editor_client.get(
        "/api/admin/api-access/events",
        params={"credential_id": credential, "outcome": "successful"},
        headers=human,
    )
    changes = {row["operation_id"]: row["id"] for row in log.json()["items"] if row["operation_id"]}
    assert changes == {
        operation_id: response.json()["request_id"],
        second.json()["operation_id"]: second.json()["request_id"],
    }


def test_successful_draft_reads_are_summarized_by_last_use(
    editor_client: TestClient,
    reader_client: TestClient,
    api_database: sessionmaker[Session],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    auth = issue(editor_client, monkeypatch, [READ], "local")
    hike = seed(editor_client, api_database, False)
    with api_database() as db:
        assert db.scalars(select(EditorialCredential)).one().last_used_at is None
    for suffix in ("", "/context", "/text/title"):
        response = reader_client.get(f"{BASE}/hikes/{hike}{suffix}", headers=auth)
        assert response.status_code == 200
        assert "no-store" in response.headers["cache-control"]
    with api_database() as db:
        assert db.scalars(select(EditorialCredential)).one().last_used_at is not None
        assert list(db.scalars(select(EditorialEvent.operation))) == ["create_credential"]
