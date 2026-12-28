"""Exercise Locations through deployment-bound credentials and the mounted v1 app."""

from concurrent.futures import Future, ThreadPoolExecutor
from threading import Event
from time import monotonic, sleep
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend.api.locations import require_location
from knut_vandrar_backend.editorial import operations
from knut_vandrar_backend.models.editorial import EditorialEvent
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import HikingLocation
from knut_vandrar_backend.models.location_photo import LocationPhoto, LocationPhotoTranslation
from knut_vandrar_backend.models.photo import Photo
from knut_vandrar_backend.models.translation import TranslationFieldPolicy
from tests.helpers import _png_image, _save_translation
from tests.test_editorial_delivery import BASE, DRAFT, PUBLISHED, READ, issue, key
from tests.test_kv55_domain import location, publishable_plan

LOC = "read_locations"
DRAFT_LOC = "write_draft_locations"
PUBLIC_LOC = "write_published_locations"


def headers(client: TestClient, path: str, auth: dict[str, str]) -> dict[str, str]:
    response = client.get(path, headers=auth)
    assert response.status_code == 200, response.text

    return {**auth, "If-Match": response.headers["etag"], "Idempotency-Key": key()}


@pytest.mark.parametrize("published", [False, True])
@pytest.mark.parametrize(
    "grants",
    [
        [READ, DRAFT, PUBLISHED],
        [LOC],
        [LOC, DRAFT_LOC],
        [LOC, PUBLIC_LOC],
        [LOC, DRAFT_LOC, PUBLIC_LOC],
    ],
)
def test_location_grants(
    editor_client: TestClient,
    reader_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    api_database: sessionmaker[Session],
    published: bool,
    grants: list[str],
) -> None:
    place = location(editor_client)
    if published:
        # The published fixture needs a complete name in all editions.
        for locale in ("en", "sv"):
            assert _save_translation(
                editor_client, "location", "name", place, locale, "Trail"
            ).is_success
    with api_database.begin() as db:
        db.get_one(HikingLocation, UUID(place)).published = published
    auth = issue(editor_client, monkeypatch, grants, "local")
    root = f"{BASE}/locations/{place}"
    client = reader_client
    if LOC not in grants:
        for path in [
            BASE + "/locations",
            root,
            root + "/photos",
            root + "/facts",
            root + "/logo",
            root + "/text/name",
        ]:
            assert client.get(path, headers=auth).status_code == 403
        return
    for path in ["/hikes", f"/hikes/{place}/context", f"/hikes/{place}/photos"]:
        assert client.get(BASE + path, headers=auth).status_code == 403
    assert client.get(BASE + "/locations?q=area", headers=auth).json()[0]["id"] == place
    assert client.get(root, headers=auth).json()["published"] == published
    assert client.get(f"/api/locations/{place}/publication", headers=auth).status_code == 401
    assert (
        client.post(
            f"/api/locations/{place}/publication", headers=auth, json={"published": not published}
        ).status_code
        == 401
    )
    path = root + "/text/description_markdown"
    request = headers(client, path, auth)
    body = {"values": {"cs": "**Stezka**"}}
    allowed = DRAFT_LOC
    if published:
        allowed = PUBLIC_LOC
    result = client.patch(path, headers=request, json=body)
    if allowed not in grants:
        assert result.status_code == 403
        assert (
            client.post(
                root + "/photos",
                headers={**request, "Content-Type": "application/octet-stream"},
                content=b"x",
            ).status_code
            == 403
        )

        return
    assert result.status_code == 200, result.text
    assert result.json()["location_id"] == place
    assert client.patch(path, headers=request, json=body).json()["replayed"]
    assert (
        client.patch(path, headers={**request, "Idempotency-Key": key()}, json=body).status_code
        == 412
    )
    with api_database() as db:
        log = db.scalars(
            select(EditorialEvent).where(EditorialEvent.operation_id == request["Idempotency-Key"])
        ).one()
        assert (log.hike_id, log.location_id, log.location_kind, log.location_name) == (
            None,
            UUID(place),
            "area",
            "Test area",
        )


def test_facts_and_translations(
    editor_client: TestClient,
    reader_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    api_database: sessionmaker[Session],
) -> None:
    place = location(editor_client)
    auth = issue(editor_client, monkeypatch, [LOC, DRAFT_LOC], "dev")
    root = f"{BASE}/locations/{place}"
    client = reader_client
    facts = root + "/facts"
    before = client.get(facts, headers=auth).json()
    from tests.test_tags import create_tag

    tag = create_tag(editor_client, "Woodland")
    assert tag in {row["id"] for row in client.get(root + "/tags", headers=auth).json()}
    updates: dict[str, Any] = {
        "tag_ids": [tag],
        "official_url": "https://example.org/trail",
        "hiking_months": [4, 5],
        "water_sources_status": "known",
        "water_sources": ["tap"],
        "overnight_options_status": "known",
        "overnight_options": ["tent"],
        "overnight_restrictions_status": "known",
        "overnight_restrictions": ["fees_apply"],
        "country_codes": ["SE", "NO"],
        "information_checked_at": "2026-10-10",
        "ratings": {
            "difficulty": 0,
            "facilities": -1,
            "maintenance": None,
            "resupplies": 2,
            "public_transport": 10,
            "assessed_at": "2026-03-09",
        },
    }

    def change(field: str, value: Any) -> dict[str, Any]:
        return {"path": [field], "before": before.get(field), "value": value}

    for field in (
        "published",
        "kind",
        "main_template_id",
        "polygon",
        "hikes",
        "source",
        "translation_changes",
        "configuration_id",
    ):
        assert (
            client.patch(
                facts, headers=headers(client, facts, auth), json={"changes": [change(field, True)]}
            ).status_code
            == 422
        )
    for field, value in (
        ("water_sources", ["tap"]),
        ("hiking_months", [13]),
        ("ratings", {"difficulty": 11}),
        ("tag_ids", [str(uuid4())]),
    ):
        assert (
            client.patch(
                facts,
                headers=headers(client, facts, auth),
                json={"changes": [change(field, value)]},
            ).status_code
            == 422
        )
    result = client.patch(
        facts,
        headers=headers(client, facts, auth),
        json={"changes": [change(k, v) for k, v in updates.items()]},
    )
    assert result.status_code == 200, result.text
    after = client.get(facts, headers=auth).json()
    assert after == {**before, **updates, "country_codes": ["NO", "SE"]}
    assert client.get(root, headers=auth).json()["tags"][0]["id"] == tag
    before = after
    clear: dict[str, Any] = {
        "hiking_months": None,
        "ratings": None,
        "water_sources_status": "unknown",
        "water_sources": [],
        "overnight_options": [],
    }
    assert client.patch(
        facts,
        headers=headers(client, facts, auth),
        json={"changes": [change(k, v) for k, v in clear.items()]},
    ).is_success
    assert client.get(facts, headers=auth).json() == {**after, **clear}
    path = root + "/text/name"
    assert client.get(path, headers=auth).json()["configuration"] == "automatic"
    for body in [
        {"values": {"en": "Test"}},
        {"values": {"cs": "Les", "sv": "Skog"}},
        {"values": {"en": None}},
    ]:
        assert client.patch(path, headers=headers(client, path, auth), json=body).status_code == 403
    assert (
        client.patch(
            path,
            headers=headers(client, path, auth),
            json={"values": {"cs": "Les"}, "configuration": "manual"},
        ).status_code
        == 422
    )
    assert client.patch(
        path, headers=headers(client, path, auth), json={"values": {"cs": "Les"}}
    ).is_success
    with api_database.begin() as db:
        for field in ("name", "description_markdown", "season_note", "overnight_restrictions_note"):
            db.get_one(TranslationFieldPolicy, "location." + field).configuration_id = None
    for field in ("name", "description_markdown", "season_note", "overnight_restrictions_note"):
        path = root + "/text/" + field
        values = {"cs": "Les", "sv": "Skog", "en": "Forest"}
        assert client.patch(
            path, headers=headers(client, path, auth), json={"values": values}
        ).is_success
        assert client.get(path, headers=auth).json()["values"] == values


@pytest.mark.parametrize(("method", "resource"), [("POST", "photos"), ("PUT", "logo")])
def test_location_upload_requires_metered_content_type(
    editor_client: TestClient,
    reader_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    method: str,
    resource: str,
) -> None:
    path = f"{BASE}/locations/{location(editor_client)}/{resource}"
    auth = issue(editor_client, monkeypatch, [LOC, DRAFT_LOC], "local")
    request = headers(reader_client, path, auth)
    result = reader_client.request(
        method, path, headers={**request, "Content-Type": "image/png"}, content=_png_image((80, 60))
    )
    assert result.status_code == 415
    assert headers(reader_client, path, auth)["If-Match"] == request["If-Match"]


def test_location_media(
    editor_client: TestClient,
    reader_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    api_database: sessionmaker[Session],
) -> None:
    place = location(editor_client)
    auth = issue(editor_client, monkeypatch, [LOC, DRAFT_LOC], "local")
    root = f"{BASE}/locations/{place}"
    client = reader_client

    def upload(path: str, size: int) -> str:
        method = "POST"
        if path.endswith("logo"):
            method = "PUT"
        result = client.request(
            method,
            path,
            headers={**headers(client, path, auth), "Content-Type": "application/octet-stream"},
            content=_png_image((size, 60)),
        )
        assert result.status_code == 200, result.text

        return str(result.json()["item_id"])

    logo = root + "/logo"
    for size in (96, 128):
        upload(logo, size)
        image = client.get(logo + "/image", headers=auth)
        assert image.is_success and "no-store" in image.headers["cache-control"]
    assert client.delete(logo, headers=headers(client, logo, auth)).is_success
    assert client.get(logo + "/image", headers=auth).status_code == 404
    gallery = root + "/photos"
    ids = [upload(gallery, i) for i in (84, 92)]
    order = client.put(
        gallery + "/order",
        headers=headers(client, gallery, auth),
        json={"ids": ids[::-1], "expected": ids},
    )
    assert order.is_success, order.text
    assert [row["id"] for row in client.get(gallery, headers=auth).json()["items"]] == ids[::-1]
    item = gallery + "/" + ids[0]
    assert client.get(item + "/images/thumbnail", headers=auth).is_success
    assert (
        client.patch(
            item + "/alt", headers=headers(client, item, auth), json={"values": {"en": "Test"}}
        ).status_code
        == 403
    )
    with api_database.begin() as db:
        db.get_one(TranslationFieldPolicy, "location_photo.alt").configuration_id = None
    assert client.patch(
        item + "/alt",
        headers=headers(client, item, auth),
        json={"values": {"cs": "Les", "en": "Forest"}},
    ).is_success
    assert (
        client.put(
            gallery + "/selection",
            headers=headers(client, gallery, auth),
            json={"featured": {"ids": [*ids, str(uuid4()), str(uuid4())], "expected": []}},
        ).status_code
        == 422
    )
    selection = {
        "cover": {"photo_id": ids[0], "expected": None},
        "featured": {"ids": ids, "expected": []},
    }
    assert client.put(
        gallery + "/selection", headers=headers(client, gallery, auth), json=selection
    ).is_success
    assert client.delete(item, headers=headers(client, item, auth)).status_code == 412
    hide = {
        "visibility": [{"id": ids[0], "visible": False, "was_cover": True, "was_featured": True}]
    }
    assert client.put(
        gallery + "/selection", headers=headers(client, gallery, auth), json=hide
    ).is_success
    page = client.get(gallery, headers=auth).json()
    assert page["featured_ids"] == ids[1:] and page["cover_id"] is None
    assert client.delete(item, headers=headers(client, item, auth)).is_success
    assert client.get(item, headers=auth).status_code == 404


def test_inherited_access_and_isolation(
    editor_client: TestClient,
    reader_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    api_database: sessionmaker[Session],
) -> None:
    editor = editor_client
    client = reader_client
    hike, _, _ = publishable_plan(editor, publish=False)
    place = editor.get("/api/hikes/" + hike).json()["location"]["id"]
    source = editor.post(f"/api/hikes/{hike}/photos", content=_png_image((80, 70))).json()["id"]
    auth = issue(editor, monkeypatch, [LOC, PUBLIC_LOC], "local")
    gallery = f"{BASE}/locations/{place}/photos"
    candidate = next(
        row
        for row in editor.get(f"/api/locations/{place}/photos").json()["items"]
        if row["source_id"]
    )
    assert all(not row["hike_id"] for row in client.get(gallery, headers=auth).json()["items"])

    def path(row: dict[str, Any]) -> str:
        return f"{gallery}/{row['id']}?source_id={source}"

    assert client.get(path(candidate), headers=auth).status_code == 404
    assert editor.post(f"/api/hike-imports/{hike}/publish").is_success
    row = next(row for row in client.get(gallery, headers=auth).json()["items"] if row["source_id"])
    assert row["candidate"] and row["source_id"] == source
    item = gallery + "/" + row["id"]
    request = headers(client, path(row), auth)
    assert (
        client.patch(
            item + "/caption?source_id=" + source, headers=request, json={"values": {"sv": "Skog"}}
        ).status_code
        == 403
    )
    with api_database.begin() as db:
        assert db.get(LocationPhoto, UUID(row["id"])) is None
        db.get_one(TranslationFieldPolicy, "location_photo.caption").configuration_id = None
    assert client.patch(
        item + "/caption?source_id=" + source,
        headers=headers(client, path(row), auth),
        json={"values": {"cs": "Les", "sv": "Skog"}},
    ).is_success
    assert client.get(item, headers=auth).json()["caption"]["values"]["sv"] == "Skog"
    assert editor.get("/api/photos/" + source + "?locale=cs").json()["caption"] is None
    assert client.delete(item, headers=headers(client, item, auth)).status_code == 422
    assert editor.post(f"/api/hike-imports/{hike}/unpublish").is_success
    assert client.get(item, headers=auth).status_code == 404


def test_automatic_hike_targets_are_read_only(
    editor_client: TestClient,
    reader_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    api_database: sessionmaker[Session],
) -> None:
    from tests.test_editorial_delivery import seed

    hike = seed(editor_client, api_database, False)
    photo = editor_client.post(f"/api/hikes/{hike}/photos", content=_png_image((82, 61))).json()[
        "id"
    ]
    root = f"{BASE}/hikes/{hike}"
    auth = issue(editor_client, monkeypatch, [READ, DRAFT], "local")
    client = reader_client
    for path in [
        root + "/text/hiking_locality",
        root + f"/photos/{photo}/caption",
        root + f"/photos/{photo}/alt",
    ]:
        assert client.get(path, headers=auth).json()["configuration"] == "automatic"
        request = headers(client, path, auth)
        assert (
            client.patch(
                path, headers=request, json={"values": {"cs": "Les", "en": "Forest"}}
            ).status_code
            == 403
        )
        assert client.patch(path, headers=request, json={"values": {"cs": "Les"}}).is_success
        assert (
            client.patch(
                path, headers=headers(client, path, auth), json={"values": {"cs": None, "en": None}}
            ).status_code
            == 403
        )
    achievements = root + "/achievements"
    body = {"icon": "award", "title": {"values": {"cs": "Les", "sv": "Skog"}}}
    assert (
        client.post(
            achievements, headers=headers(client, achievements, auth), json=body
        ).status_code
        == 403
    )
    empty = client.get(achievements, headers=auth).json()
    assert empty["total"] == 0 and empty["configuration"]["title"] == "automatic"
    previous = headers(client, achievements, auth)
    with api_database.begin() as db:
        db.get_one(TranslationFieldPolicy, "achievement.title").configuration_id = None
    assert client.post(achievements, headers=previous, json=body).status_code == 412


def wait_for_writer(worker: Session, request: Future[Any]) -> None:
    pid = worker.scalar(text("select pg_backend_pid()"))
    deadline = monotonic() + 10
    blocked = text(
        "select exists (select 1 from pg_stat_activity where :pid = any(pg_blocking_pids(pid)))"
    )
    while not worker.scalar(blocked, {"pid": pid}):
        assert monotonic() < deadline and not request.done()
        sleep(0.01)
        worker.execute(text("select pg_stat_clear_snapshot()"))


def test_inherited_edit_waits_for_hike_before_locking_source(
    postgres_editor_client: TestClient,
    postgres_reader_client: TestClient,
    postgres_api: sessionmaker[Session],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    editor, client = postgres_editor_client, postgres_reader_client
    hike, _, _ = publishable_plan(editor, publish=False)
    place = editor.get("/api/hikes/" + hike).json()["location"]["id"]
    source = editor.post(f"/api/hikes/{hike}/photos", content=_png_image((80, 70))).json()["id"]
    gallery = f"{BASE}/locations/{place}/photos"
    auth = issue(editor, monkeypatch, [READ, LOC, PUBLIC_LOC], "local")
    item = next(
        row for row in client.get(gallery, headers=auth).json()["items"] if row["source_id"]
    )["id"]
    request = headers(client, f"{gallery}/{item}?source_id={source}", auth)
    with ThreadPoolExecutor(max_workers=1) as pool, postgres_api() as admin:
        admin.get_one(Hike, UUID(hike), with_for_update=True)
        edit = pool.submit(
            client.patch,
            f"{gallery}/{item}/alt?source_id={source}",
            headers=request,
            json={"values": {"cs": "Les"}},
        )
        try:
            wait_for_writer(admin, edit)
            photo = admin.get_one(Photo, UUID(source), with_for_update={"nowait": True})
            admin.delete(photo)
            admin.commit()
        finally:
            admin.rollback()
        assert edit.result(timeout=15).status_code in (404, 412)
        assert admin.get(LocationPhoto, UUID(item)) is None


def test_delete_rechecks_location_photo_after_translation(
    postgres_editor_client: TestClient,
    postgres_reader_client: TestClient,
    postgres_api: sessionmaker[Session],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = postgres_reader_client
    gallery = f"{BASE}/locations/{location(postgres_editor_client)}/photos"
    auth = issue(postgres_editor_client, monkeypatch, [LOC, DRAFT_LOC], "local")
    uploaded = client.post(
        gallery,
        headers={**headers(client, gallery, auth), "Content-Type": "application/octet-stream"},
        content=_png_image((80, 60)),
    )
    photo = UUID(uploaded.json()["item_id"])
    path = f"{gallery}/{photo}"
    request = headers(client, path, auth)
    with ThreadPoolExecutor(max_workers=1) as pool, postgres_api() as worker:
        worker.get_one(LocationPhoto, photo, with_for_update=True)
        deletion = pool.submit(client.delete, path, headers=request)
        try:
            wait_for_writer(worker, deletion)
            worker.merge(
                LocationPhotoTranslation(photo_id=photo, locale_code="en", alt="New translation")
            )
            worker.commit()
        finally:
            worker.rollback()
        assert deletion.result(timeout=15).status_code == 412
    assert client.get(path, headers=auth).json()["alt"]["values"]["en"] == "New translation"


def test_waiting_location_writer_rechecks_publication(
    postgres_editor_client: TestClient,
    postgres_reader_client: TestClient,
    postgres_api: sessionmaker[Session],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    place = location(postgres_editor_client)
    auth = issue(postgres_editor_client, monkeypatch, [LOC, DRAFT_LOC], "local")
    path = f"{BASE}/locations/{place}/text/name"
    request = headers(postgres_reader_client, path, auth)
    waiting = Event()

    def observed(db: Session, location_id: UUID, *, for_update: bool) -> HikingLocation:
        waiting.set()

        return require_location(db, location_id, for_update=for_update)

    monkeypatch.setattr(operations, "require_location", observed)
    with ThreadPoolExecutor(max_workers=1) as pool, postgres_api() as human:
        row = human.get_one(HikingLocation, UUID(place), with_for_update=True)
        writing = pool.submit(
            postgres_reader_client.patch,
            path,
            json={"values": {"cs": "Never committed"}},
            headers=request,
        )
        try:
            assert waiting.wait(10)
            row.published = True
            human.commit()
        finally:
            human.rollback()
        assert writing.result(timeout=15).status_code == 403
    assert (
        postgres_reader_client.get(path, headers=auth).json()["values"]["cs"] != "Never committed"
    )


def test_hidden_gallery_edits_preserve_locations_only_revision(
    editor_client: TestClient, reader_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    editor, client = editor_client, reader_client
    hike, _, _ = publishable_plan(editor, publish=False)
    place = editor.get("/api/hikes/" + hike).json()["location"]["id"]
    editor.post(f"/api/hikes/{hike}/photos", content=_png_image((90, 50))).raise_for_status()
    path = f"/api/locations/{place}/photos"
    candidate = next(row for row in editor.get(path).json()["items"] if row["source_id"])
    gallery = f"{BASE}/locations/{place}/photos"
    auth = issue(editor, monkeypatch, [LOC, PUBLIC_LOC], "local")
    before = headers(client, gallery, auth)
    public = client.get(gallery, headers=auth).json()
    item = candidate["id"]
    payload = {
        "visibility": [{"id": item, "source_id": candidate["source_id"], "visible": True}],
        "featured": {"ids": [item], "expected": []},
    }
    assert editor.put(path + "/selection", json=payload).is_success
    assert client.get(gallery, headers=auth).json() == public
    assert headers(client, gallery, auth)["If-Match"] == before["If-Match"]
    for identity in (item, str(uuid4())):
        assert (
            client.get(f"{gallery}/{identity}?source_id={uuid4()}", headers=auth).status_code == 404
        )
    uploaded = client.post(
        gallery,
        headers={**before, "Content-Type": "application/octet-stream"},
        content=_png_image((81, 60)),
    )
    assert uploaded.is_success
    assert uploaded.json()["revision"] == headers(client, gallery, auth)["If-Match"]
    assert editor.get(path).json()["featured_ids"] == [item]


def test_prepared_selections_require_hike_read_while_source_is_draft(
    editor_client: TestClient, reader_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    hike, _, _ = publishable_plan(editor_client, publish=False)
    place = editor_client.get("/api/hikes/" + hike).json()["location"]["id"]
    source = editor_client.post(f"/api/hikes/{hike}/photos", content=_png_image((90, 50))).json()[
        "id"
    ]
    gallery = f"{BASE}/locations/{place}/photos"
    client = reader_client
    both = issue(editor_client, monkeypatch, [READ, LOC, PUBLIC_LOC], "local")
    page = client.get(gallery, headers=both).json()
    candidate = next(row for row in page["items"] if row["source_id"])
    assert candidate["pending_publication"]
    item = candidate["id"]
    payload = {
        "visibility": [{"id": item, "source_id": source, "visible": True}],
        "cover": {"photo_id": item, "expected": page["cover_id"]},
        "featured": {"ids": [item], "expected": []},
    }
    assert client.put(
        gallery + "/selection", headers=headers(client, gallery, both), json=payload
    ).is_success
    scoped = issue(editor_client, monkeypatch, [LOC, PUBLIC_LOC], "local")
    limited = client.get(gallery, headers=scoped).json()
    assert limited["cover_id"] is None and limited["featured_ids"] == []
    assert all(row["id"] != item for row in limited["items"])
    for change in (
        {"cover": {"photo_id": None, "expected": item}},
        {"featured": {"ids": [], "expected": [item]}},
    ):
        assert (
            client.put(
                gallery + "/selection", headers=headers(client, gallery, scoped), json=change
            ).status_code
            == 404
        )
    with monkeypatch.context() as temporary:
        both = issue(editor_client, temporary, [READ, LOC, PUBLIC_LOC], "local")
        path = f"{gallery}/{item}"
        assert client.get(path, headers=both).json()["pending_publication"]
        pending_photo = headers(client, path, both)
        pending_gallery = headers(client, gallery, both)
        assert editor_client.post(f"/api/hike-imports/{hike}/publish").is_success
        assert not client.get(path, headers=both).json()["pending_publication"]
        assert (
            client.patch(
                path + "/alt", headers=pending_photo, json={"values": {"cs": "Draft only"}}
            ).status_code
            == 412
        )
        clear = {"cover": {"photo_id": None, "expected": item}}
        assert (
            client.put(gallery + "/selection", headers=pending_gallery, json=clear).status_code
            == 412
        )
    assert client.get(gallery, headers=scoped).json()["cover_id"] == item


def test_mixed_location_order(
    editor_client: TestClient, reader_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    editor, client = editor_client, reader_client
    hike, _, _ = publishable_plan(editor)
    place = editor.get("/api/hikes/" + hike).json()["location"]["id"]
    path = f"/api/locations/{place}/photos"
    gallery = f"{BASE}/locations/{place}/photos"
    source = f"/api/hikes/{hike}/photos"
    for size in (90, 100):
        editor.post(source, content=_png_image((size, 50))).raise_for_status()
    original = editor.get(source).json()
    editor.post(path, content=_png_image((80, 60))).raise_for_status()
    cover, linked, candidate, upload = editor.get(path).json()["items"]
    selected = {
        "visibility": [
            {"id": linked["id"], "source_id": linked["source_id"], "visible": True},
            {"id": upload["id"], "visible": False},
        ],
        "featured": {"ids": [linked["id"]], "expected": []},
    }
    editor.put(path + "/selection", json=selected).raise_for_status()
    readonly = issue(editor, monkeypatch, [LOC], "local")
    before = client.get(gallery, headers=readonly).json()
    expected = [cover["id"], linked["id"], candidate["id"], upload["id"]]
    assert [row["id"] for row in before["items"]] == expected
    ids = [candidate["id"], upload["id"], linked["id"], cover["id"]]
    body = {"ids": ids, "expected": expected}
    order = gallery + "/order"
    assert (
        client.put(order, headers=headers(client, gallery, readonly), json=body).status_code == 403
    )
    auth = issue(editor, monkeypatch, [LOC, PUBLIC_LOC], "local")
    for invalid in [ids[:-1], [ids[0], *ids[:-1]], [str(uuid4()), *ids[1:]]]:
        assert (
            client.put(
                order, headers=headers(client, gallery, auth), json={**body, "ids": invalid}
            ).status_code
            == 422
        )
    stale = headers(client, gallery, auth)
    request = headers(client, gallery, auth)
    result = client.put(order, headers=request, json=body)
    assert result.is_success, result.text
    assert client.put(order, headers=request, json=body).json()["replayed"]
    assert client.put(order, headers=stale, json=body).status_code == 412
    after = client.get(gallery, headers=auth)
    assert result.json()["revision"] == after.headers["etag"]
    assert after.json()["cover_id"] == cover["id"]
    assert after.json()["featured_ids"] == [linked["id"]]
    by_id = {row["id"]: row for row in before["items"]}
    assert after.json()["items"] == [{**by_id[key], "sort_order": i} for i, key in enumerate(ids)]
    assert [row["id"] for row in editor.get(path).json()["items"]] == ids
    for offset, photo_id in enumerate(ids[2:]):
        assert (
            client.get(path, params={"limit": 1, "offset": offset}).json()["items"][0]["id"]
            == photo_id
        )
    admin = {"expected": expected, "expected_visible": [cover["id"], linked["id"]], "ids": expected}
    assert editor.put(path + "/order", json=admin).status_code == 412
    moved = [ids[3], *ids[1:3], ids[0]]
    admin = {"expected": ids, "expected_visible": ids[2:], "ids": moved}
    editor.put(path + "/order", json=admin).raise_for_status()
    assert [row["id"] for row in client.get(gallery, headers=auth).json()["items"]] == moved
    assert editor.get(source).json() == original
    editor.delete("/api/photos/" + candidate["source_id"]).raise_for_status()
    new = editor.post(source, content=_png_image((120, 80))).json()["id"]
    rows = editor.get(path).json()["items"]
    assert [row["id"] for row in rows[:-1]] == moved[:-1]
    assert rows[-1]["source_id"] == new and rows[-1]["candidate"]


def test_location_order_preserves_inaccessible_slots(
    editor_client: TestClient, reader_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    editor, client = editor_client, reader_client
    hike, _, _ = publishable_plan(editor, publish=False)
    place = editor.get("/api/hikes/" + hike).json()["location"]["id"]
    path = f"/api/locations/{place}/photos"
    gallery = f"{BASE}/locations/{place}/photos"
    editor.post(f"/api/hikes/{hike}/photos", content=_png_image((100, 50))).raise_for_status()
    editor.post(path, content=_png_image((81, 50))).raise_for_status()
    first, draft, last = [row["id"] for row in editor.get(path).json()["items"]]
    auth = issue(editor, monkeypatch, [LOC, PUBLIC_LOC], "local")
    items = client.get(gallery, headers=auth).json()["items"]
    assert [(row["id"], row["sort_order"]) for row in items] == [(first, 0), (last, 1)]
    for ids, status in [([draft, first], 422), ([last, first], 200)]:
        result = client.put(
            gallery + "/order",
            headers=headers(client, gallery, auth),
            json={"expected": [first, last], "ids": ids},
        )
        assert result.status_code == status, result.text
    assert [row["id"] for row in editor.get(path).json()["items"]] == [last, draft, first]


def test_concurrent_admin_and_editorial_order(
    postgres_editor_client: TestClient,
    postgres_reader_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    editor, client = postgres_editor_client, postgres_reader_client
    hike, _, _ = publishable_plan(editor)
    place = editor.get("/api/hikes/" + hike).json()["location"]["id"]
    path = f"/api/locations/{place}/photos"
    gallery = f"{BASE}/locations/{place}/photos"
    editor.post(f"/api/hikes/{hike}/photos", content=_png_image((90, 50))).raise_for_status()
    editor.post(path, content=_png_image((81, 50))).raise_for_status()
    auth = issue(editor, monkeypatch, [LOC, PUBLIC_LOC], "local")
    request = headers(client, gallery, auth)
    expected = [row["id"] for row in editor.get(path).json()["items"]]
    first, linked, last = expected
    admin_order = [first, last, linked]
    editorial_order = [linked, first, last]

    with ThreadPoolExecutor(max_workers=2) as pool:
        admin = pool.submit(
            editor.put,
            path + "/order",
            json={"expected": expected, "expected_visible": [first, last], "ids": admin_order},
        )
        editorial = pool.submit(
            client.put,
            gallery + "/order",
            headers=request,
            json={"expected": expected, "ids": editorial_order},
        )
        statuses = (admin.result().status_code, editorial.result().status_code)
    saved = [row["id"] for row in editor.get(path).json()["items"]]
    assert (statuses, saved) in [((204, 412), admin_order), ((412, 200), editorial_order)]
