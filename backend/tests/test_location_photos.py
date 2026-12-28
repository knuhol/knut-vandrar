import hashlib
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from knut_vandrar_backend.media.inventory import check_references, media_references
from knut_vandrar_backend.media.storage import file_key, media_path
from knut_vandrar_backend.models.location_photo import LocationCover, LocationPhoto
from knut_vandrar_backend.models.translation import FieldTranslation
from tests.helpers import _db_session, _png_image, _save_translation
from tests.test_kv55_domain import location, publishable_plan


def test_direct_upload_retry_and_inventory(
    postgres_editor_client: TestClient, postgres_reader_client: TestClient, tmp_path: Path
) -> None:
    editor, reader = postgres_editor_client, postgres_reader_client
    place = location(editor)
    path = f"/api/locations/{place}/photos"
    content = _png_image((68, 44))
    key = str(uuid4())
    params = {"request_id": key}
    result = editor.post(path, params=params, content=content)
    assert result.status_code == 201, result.text
    assert reader.get(path).status_code == 404
    assert reader.get(result.json()["thumbnail_url"]).status_code == 404
    assert editor.get(path + "/" + key + "/original").content == content
    assert reader.get(path + "/" + key + "/original").status_code == 401
    assert editor.post(path, params=params, content=_png_image((16, 16))).status_code == 409
    assert editor.put(
        path + "/selection", json={"cover": {"photo_id": key, "expected": None}}
    ).is_success
    with _db_session(editor) as db:
        _, refs = media_references(db.connection())
        original = file_key(hashlib.sha256(content).hexdigest())
        assert original in refs
        assert check_references(tmp_path / "media", refs)[1:] == ([], [])
        media_path(tmp_path / "media", original).unlink()
    assert editor.post(path, params=params, content=content).is_success
    assert editor.get(path).json()["total"] == 1
    assert editor.get(path + "/" + key + "/original").content == content
    assert editor.delete(path + "/" + key + "?was_cover=true").is_success
    with _db_session(editor) as db:
        assert original not in media_references(db.connection())[1]


def test_admin_order_rejects_a_photo_hidden_after_read(editor_client: TestClient) -> None:
    editor = editor_client
    path = f"/api/locations/{location(editor)}/photos"
    ids = [editor.post(path, content=_png_image((width, 60))).json()["id"] for width in (80, 90)]
    pending = {"expected": ids, "expected_visible": ids, "ids": ids[::-1]}
    hide = {"id": ids[0], "visible": False, "was_cover": False, "was_featured": False}
    editor.put(path + "/selection", json={"visibility": [hide]}).raise_for_status()
    assert editor.put(path + "/order", json=pending).status_code == 412
    rows = editor.get(path).json()["items"]
    assert [row["id"] for row in rows] == ids
    assert [row["visible"] for row in rows] == [False, True]


def test_inherited_independence_and_ordinary_deletion(
    postgres_editor_client: TestClient, postgres_reader_client: TestClient
) -> None:
    editor, reader = postgres_editor_client, postgres_reader_client
    hike, _, _ = publishable_plan(editor, publish=False)
    place = editor.get("/api/hikes/" + hike).json()["location"]["id"]
    path = f"/api/locations/{place}/photos"
    content = _png_image((128, 80))
    original = editor.post(f"/api/hikes/{hike}/photos", content=content).json()["id"]
    source = f"/api/photos/{original}"
    assert editor.put(source, json={"source": {"alt": "Les", "caption": "Potok"}}).is_success
    for language in ("sv", "en"):
        for field in ("alt", "caption"):
            assert _save_translation(
                editor, "photo", field, original, language, language + field
            ).is_success
    draft = next(row for row in editor.get(path).json()["items"] if row["source_id"])
    assert draft["available"] and draft["pending_publication"]
    assert editor.post(f"/api/hike-imports/{hike}/publish").is_success
    gallery = editor.get(path + "?locale=cs").json()
    item = next(row for row in gallery["items"] if row["source_id"])
    assert item["candidate"] and not item["visible"] and item["hike_id"] == hike
    assert reader.get(path).json()["total"] == 1
    key = item["id"]
    with _db_session(editor) as db:
        assert db.get(LocationPhoto, UUID(key)) is None
    show = {"id": key, "source_id": original, "visible": True}
    response = editor.put(
        path + "/selection",
        json={
            "visibility": [show],
            "cover": {"photo_id": key, "expected": gallery["cover_id"]},
            "featured": {"ids": [key], "expected": []},
        },
    )
    assert response.is_success, response.text
    public = reader.get(path + "?locale=sv").json()
    assert public["featured_ids"] == [key] and public["cover_id"] == key
    photo = next(row for row in public["items"] if row["id"] == key)
    assert (
        photo["alt"] == "svalt" and photo["caption"] == "svcaption" and photo["source_id"] is None
    )
    destination = reader.get(f"/api/locations/{place}/destination?locale=sv").json()
    assert destination["featured"] == [photo]
    assert destination["gallery_count"] == 2
    assert reader.get(photo["thumbnail_url"]).is_success
    assert reader.get(f"/api/locations/{place}/cover-image?variant=wide").is_success
    assert editor.get(path + "/" + key + "/original").content == content
    assert _save_translation(editor, "location_photo", "caption", key, "sv", "Egen").is_success
    assert editor.get(source + "?locale=sv").json()["caption"] == "svcaption"
    assert _save_translation(editor, "photo", "caption", original, "en", "Changed").is_success
    assert (
        next(row for row in reader.get(path).json()["items"] if row["id"] == key)["caption"]
        == "encaption"
    )
    with _db_session(editor) as db:
        stored = db.get_one(LocationPhoto, UUID(key))
        assert not stored.derivatives and stored.digest is None
        assert file_key(hashlib.sha256(content).hexdigest()) in media_references(db.connection())[1]
    assert editor.delete(source).status_code == 204
    assert reader.get(photo["thumbnail_url"]).status_code == 404
    assert reader.get(f"/api/locations/{place}").json()["published"]
    assert reader.get(path).json()["featured_ids"] == []
    with _db_session(editor) as db:
        assert db.get(LocationCover, UUID(place)) is None
        assert (
            db.scalar(select(FieldTranslation).where(FieldTranslation.owner_id == UUID(key)))
            is None
        )
    assert editor.patch(path + "/" + key, json={"changes": []}).status_code == 412


def test_first_edit_then_withdrawal(editor_client: TestClient, reader_client: TestClient) -> None:
    editor = editor_client
    hike, _, _ = publishable_plan(editor)
    place = editor.get("/api/hikes/" + hike).json()["location"]["id"]
    path = f"/api/locations/{place}/photos"
    source = editor.post(f"/api/hikes/{hike}/photos", content=_png_image((25, 31))).json()["id"]
    candidate = next(row for row in editor.get(path).json()["items"] if row["source_id"])
    key = candidate["id"]
    field = f"/api/translations/fields/location_photo/alt/{key}?source_id={source}"
    assert editor.get(field).json()[0]["field_type"] == "location_photo.alt"
    patch = {"changes": [{"path": ["source", "alt"], "value": "Les", "before": ""}]}
    edited = editor.patch(path + f"/{key}?source_id={source}", json=patch)
    assert edited.is_success, edited.text
    assert not edited.json()["visible"]
    assert editor.get("/api/photos/" + source).json()["alt"] == ""
    show = {"id": key, "source_id": source, "visible": True}
    assert editor.put(
        path + "/selection", json={"visibility": [show], "featured": {"ids": [key], "expected": []}}
    ).is_success
    assert reader_client.get(path).json()["total"] == 2
    assert editor.post(f"/api/hike-imports/{hike}/unpublish").is_success
    assert reader_client.get(path).json()["total"] == 1
    assert editor.get(path).json()["featured_ids"] == []
    assert editor.patch(path + "/" + key, json=patch).status_code == 412
    assert next(row for row in editor.get(path).json()["items"] if row["source_id"])["candidate"]


def test_competing_location_covers(postgres_editor_client: TestClient) -> None:
    from concurrent.futures import ThreadPoolExecutor

    editor = postgres_editor_client
    place = location(editor)
    path = f"/api/locations/{place}/photos"
    ids = [editor.post(path, content=_png_image((x, 40))).json()["id"] for x in range(40, 44)]

    def select_cover(key: str) -> int:
        return editor.put(
            path + "/selection", json={"cover": {"photo_id": key, "expected": None}}
        ).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(select_cover, ids[:2])) == [204, 412]
    assert (
        editor.put(path + "/selection", json={"featured": {"ids": ids, "expected": []}}).status_code
        == 422
    )
    assert editor.put(
        path + "/selection", json={"featured": {"ids": ids[:3], "expected": []}}
    ).is_success
    current = editor.get(path).json()["cover_id"]
    assert editor.put(
        path + "/selection",
        json={
            "visibility": [
                {
                    "id": current,
                    "visible": False,
                    "was_cover": True,
                    "was_featured": current in ids[:3],
                }
            ]
        },
    ).is_success
    saved = editor.get(path).json()
    assert saved["cover_id"] is None and current not in saved["featured_ids"]


@pytest.mark.parametrize("identical", [True, False])
def test_replacement_and_reassignment_start_hidden(
    editor_client: TestClient, tmp_path: Path, identical: bool
) -> None:
    from knut_vandrar_backend.api.photos import store_gallery_photo
    from knut_vandrar_backend.media.photos import process_photo
    from knut_vandrar_backend.media.transactions import protect_transaction
    from knut_vandrar_backend.models.photo import Photo

    editor = editor_client
    place = location(editor)
    next_place = location(editor)
    hike = editor.post(
        "/api/hike-imports", json={"location_id": place, "request_id": str(uuid4())}
    ).json()["id"]
    path = f"/api/locations/{place}/photos"
    original = editor.post(f"/api/hikes/{hike}/photos", content=_png_image((65, 44))).json()["id"]

    def edit() -> str:
        key = editor.get(path).json()["items"][0]["id"]
        response = editor.patch(
            path + f"/{key}?source_id={original}",
            json={"changes": [{"path": ["source", "alt"], "before": "", "value": "Old"}]},
        )
        assert response.is_success, response.text

        return str(key)

    old = edit()
    with _db_session(editor) as db:
        protect_transaction(db, tmp_path / "media")
        content = _png_image((43, 27))
        if identical:
            content = _png_image((65, 44))
        variants, mime, size = process_photo(content)
        store_gallery_photo(
            db,
            UUID(hike),
            content,
            variants,
            mime,
            size,
            hashlib.sha256(content).hexdigest(),
            existing=db.get_one(Photo, UUID(original)),
        )
        db.commit()
    assert (
        editor.patch(path + f"/{old}?source_id={original}", json={"changes": []}).status_code == 412
    )
    new = edit()
    assert old != new
    response = editor.patch(
        "/api/hikes/" + hike,
        json={
            "context": {"published": False, "status": "planned"},
            "changes": [{"path": ["location_id"], "before": place, "value": next_place}],
        },
    )
    assert response.is_success, response.text
    assert editor.get(path).json()["total"] == 0
    candidate = editor.get(f"/api/locations/{next_place}/photos").json()["items"][0]
    assert candidate["candidate"] and not candidate["visible"] and not candidate["alt"]
    assert editor.patch(path + "/" + new, json={"changes": []}).status_code == 412


def test_delete_source_during_location_selection(postgres_editor_client: TestClient) -> None:
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    editor = postgres_editor_client
    hike, _, _ = publishable_plan(editor)
    place = editor.get("/api/hikes/" + hike).json()["location"]["id"]
    path = f"/api/locations/{place}/photos"
    original = editor.post(f"/api/hikes/{hike}/photos", content=_png_image((81, 43))).json()["id"]
    gallery = editor.get(path).json()
    key = next(row for row in gallery["items"] if row["source_id"])["id"]
    assert editor.put(
        path + "/selection",
        json={"visibility": [{"id": key, "source_id": original, "visible": True}]},
    ).is_success
    gate = Barrier(2, timeout=10)

    def choose() -> int:
        gate.wait()
        return editor.put(
            path + "/selection",
            json={
                "cover": {"photo_id": key, "expected": gallery["cover_id"]},
                "featured": {"ids": [key], "expected": []},
            },
        ).status_code

    def remove() -> int:
        gate.wait()
        return editor.delete("/api/photos/" + original).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        selected = pool.submit(choose)
        deleted = pool.submit(remove)
        assert deleted.result() == 204
        assert selected.result() in (204, 412, 422)
    result = editor.get(path).json()
    assert result["cover_id"] != key and key not in result["featured_ids"]
    assert editor.get(f"/api/locations/{place}").json()["published"]


def test_first_location_edit_can_be_translation_only(editor_client: TestClient) -> None:
    editor = editor_client
    place = location(editor)
    hike = editor.post(
        "/api/hike-imports", json={"location_id": place, "request_id": str(uuid4())}
    ).json()["id"]
    path = f"/api/locations/{place}/photos"
    source = editor.post(f"/api/hikes/{hike}/photos", content=_png_image((51, 35))).json()["id"]
    original = f"/api/photos/{source}"
    assert editor.put(original, json={"source": {"alt": "Les"}}).is_success
    assert _save_translation(editor, "photo", "alt", source, "sv", "Skog").is_success
    key = editor.get(path).json()["items"][0]["id"]
    field = f"/api/translations/fields/location_photo/alt/{key}?source_id={source}"
    unit = next(item for item in editor.get(field).json() if item["locale"] == "sv")
    change = {
        name: unit[name]
        for name in (
            "field_type",
            "locale",
            "source_revision",
            "source_fingerprint",
            "target_revision",
        )
    }
    patch = {"changes": [], "translation_changes": [{**change, "text": "Bokskog"}]}
    url = f"{path}/{key}?source_id={source}&draft_owner={place}"
    response = editor.patch(url, json=patch)
    assert response.is_success, response.text
    assert response.json()["section_translations"][0]["target"] == "Bokskog"
    saved = editor.get(path + "?locale=sv").json()["items"][0]
    assert not saved["candidate"] and not saved["visible"] and saved["alt"] == "Bokskog"
    assert editor.get(original + "?locale=sv").json()["alt"] == "Skog"


@pytest.mark.parametrize("role", ["cover", "featured"])
def test_stale_hide_cannot_clear_a_new_selection(
    postgres_editor_client: TestClient, role: str
) -> None:
    client = postgres_editor_client
    path = f"/api/locations/{location(client)}/photos"
    key = client.post(path, content=_png_image((59, 33))).json()["id"]
    stale = {
        "visibility": [{"id": key, "visible": False, "was_cover": False, "was_featured": False}]
    }
    selection = {
        "cover": {"photo_id": key, "expected": None},
        "featured": {"ids": [key], "expected": []},
    }
    assert client.put(path + "/selection", json={role: selection[role]}).is_success
    assert client.put(path + "/selection", json=stale).status_code == 412
    saved = client.get(path).json()
    assert saved["items"][0]["visible"]
    if role == "cover":
        assert saved["cover_id"] == key
    else:
        assert saved["featured_ids"] == [key]
    stale["visibility"][0]["was_" + role] = True
    assert client.put(path + "/selection", json=stale).is_success
    saved = client.get(path).json()
    assert saved["cover_id"] is None and not saved["featured_ids"]


@pytest.mark.parametrize("joint", [False, True])
def test_prepare_cover_before_publication(
    editor_client: TestClient, reader_client: TestClient, joint: bool
) -> None:
    editor = editor_client
    hike, _, _ = publishable_plan(editor, publish=False)
    place = editor.get("/api/hikes/" + hike).json()["location"]["id"]
    root = f"/api/locations/{place}"
    publish = root + "/publication"
    path = root + "/photos"
    assert editor.post(publish, json={"published": False}).is_success
    source = editor.post(f"/api/hikes/{hike}/photos", content=_png_image((81, 43))).json()["id"]
    gallery = editor.get(path).json()
    item = next(row for row in gallery["items"] if row["source_id"])
    key = item["id"]
    assert item["available"] and not item["visible"]
    assert editor.put(
        path + "/selection?draft_owner=" + place,
        json={"visibility": [{"id": key, "source_id": source, "visible": True}]},
    ).is_success
    assert editor.put(
        path + "/selection?draft_owner=" + place,
        json={
            "cover": {"photo_id": key, "expected": gallery["cover_id"]},
            "featured": {"ids": [key], "expected": []},
        },
    ).is_success
    assert editor.get(root + "?locale=cs").json()["publication_gaps"] == []
    assert editor.get(root + "/preview").json()["cover_id"] == key
    cover = editor.get(root + "/cover-image?variant=wide")
    assert cover.is_success
    assert reader_client.get(root + "/cover-image").status_code == 404
    assert reader_client.get(path).status_code == 404
    options = editor.get(publish).json()
    change = {"published": True, "revision": options["revision"], "hike_ids": [hike]}
    if joint:
        assert editor.post(publish, json=change).is_success
    else:
        assert editor.post(publish, json={**change, "hike_ids": []}).is_success
        destination = reader_client.get(root + "/destination").json()
        assert destination["cover_id"] is None and destination["cover_url"].endswith(
            "terrain=lowland"
        )
        assert destination["featured"] == [] and destination["gallery_count"] == 1
        assert reader_client.get(path).json()["featured_ids"] == []
        assert reader_client.get(path).json()["cover_id"] is None
        thumbnail = next(row for row in editor.get(path).json()["items"] if row["source_id"])[
            "thumbnail_url"
        ]
        assert reader_client.get(thumbnail).status_code == 404
        assert reader_client.get(root + "/cover-image?variant=wide").content != cover.content
        assert editor.get(path).json()["cover_id"] == key
        assert editor.post(f"/api/hike-imports/{hike}/publish").is_success
    assert reader_client.get(root + "/cover-image?variant=wide").content == cover.content
    assert reader_client.get(path).json()["featured_ids"] == [key]
    assert editor.post(
        publish,
        json={
            "published": False,
            "revision": editor.get(publish).json()["revision"],
            "hike_ids": [hike],
        },
    ).is_success
    saved = editor.get(path).json()
    assert saved["cover_id"] == key and saved["featured_ids"] == [key]
    assert reader_client.get(root + "/cover-image").status_code == 404
    assert editor.post(
        publish, json={**change, "revision": editor.get(publish).json()["revision"]}
    ).is_success
    assert reader_client.get(path).json()["cover_id"] == key


def test_private_hike_photo_cannot_be_staged(editor_client: TestClient) -> None:
    from knut_vandrar_backend.models.hike import Hike

    editor = editor_client
    hike, _, _ = publishable_plan(editor, publish=False)
    place = editor.get("/api/hikes/" + hike).json()["location"]["id"]
    path = f"/api/locations/{place}/photos"
    source = editor.post(f"/api/hikes/{hike}/photos", content=_png_image((81, 43))).json()["id"]
    with _db_session(editor) as db:
        db.get_one(Hike, UUID(hike)).private = True
        db.commit()
    item = next(row for row in editor.get(path).json()["items"] if row["source_id"])
    assert not item["available"] and not item["pending_publication"]
    show = {"id": item["id"], "source_id": source, "visible": True}
    assert editor.put(path + "/selection", json={"visibility": [show]}).status_code == 422
    assert next(row for row in editor.get(path).json()["items"] if row["source_id"])["candidate"]
