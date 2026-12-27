from pathlib import Path
from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from knut_vandrar_backend.main import app
from knut_vandrar_backend.models.location_photo import LocationCover
from tests.helpers import _save_translation, prepare_location


def test_transition_only_requirements(editor_client: TestClient, reader_client: TestClient) -> None:
    from tests.test_kv55_domain import location

    place = location(editor_client)
    path = f"/api/locations/{place}"
    publish = path + "/publication"
    response = editor_client.post(publish, json={"published": True})
    assert response.status_code == 422
    assert {problem["loc"][0] for problem in response.json()["detail"]} == {"cover", "tag_ids"}
    for locale in ("en", "sv"):
        assert _save_translation(
            editor_client, "location", "name", place, locale, "Test"
        ).is_success
    assert editor_client.patch(
        path,
        json={
            "changes": [
                {"path": ["source", "description_markdown"], "before": None, "value": "**Les**"}
            ]
        },
    ).is_success
    prepare_location(editor_client, UUID(place))
    assert editor_client.post(publish, json={"published": True}).is_success
    with app.state.testing_session_local.begin() as db:
        db.delete(db.get_one(LocationCover, UUID(place)))
    assert editor_client.post(publish, json={"published": True}).is_success
    assert reader_client.get(path + "?locale=cs").json()["description_markdown"] == "**Les**"
    assert reader_client.get(path + "?locale=en").json()["description_markdown"] is None
    assert editor_client.post(publish, json={"published": False}).is_success
    assert editor_client.post(publish, json={"published": True}).status_code == 422


@pytest.mark.parametrize("variant", ["image", "wide", "thumbnail"])
def test_missing_cover_blocks_publication_and_falls_back_afterwards(
    postgres_editor_client: TestClient,
    postgres_reader_client: TestClient,
    tmp_path: Path,
    variant: str,
    caplog: pytest.LogCaptureFixture,
) -> None:
    from knut_vandrar_backend.media.inventory import check_references, media_references
    from knut_vandrar_backend.media.storage import file_key, media_path
    from knut_vandrar_backend.models.location_photo import LocationPhoto
    from tests.helpers import _db_session
    from tests.test_kv55_domain import location

    editor, reader = postgres_editor_client, postgres_reader_client
    place = location(editor)
    path = f"/api/locations/{place}"
    for locale in ("en", "sv"):
        assert _save_translation(editor, "location", "name", place, locale, "Trail").is_success
    prepare_location(editor, UUID(place))
    with _db_session(editor) as db:
        cover = db.get_one(LocationCover, UUID(place))
        photo = db.get_one(LocationPhoto, cover.photo_id)
        digest = cover.sha256
        if variant == "thumbnail":
            digest = photo.derivatives["thumbnail"].sha256
        elif variant != "image":
            digest = cover.assets[variant].sha256
    key = file_key(digest)
    root = tmp_path / "media"
    asset = media_path(root, key)
    content = asset.read_bytes()
    asset.unlink()
    publication = path + "/publication"
    assert editor.post(publication, json={"published": True}).status_code == 422
    asset.write_bytes(b"corrupt")
    assert editor.post(publication, json={"published": True}).status_code == 422
    asset.write_bytes(content)
    assert editor.post(publication, json={"published": True}).is_success
    destination = reader.get(path + "/destination").json()
    asset.unlink()
    caplog.clear()
    public = reader.get(path + "/destination").json()
    assert public["location"]["published"] and public["cover_id"] is None
    assert public["cover_url"].endswith("terrain=lowland")
    assert reader.get("/api/locations/collection").json() == [public]
    assert reader.get(path + "/photos").json()["cover_id"] is None
    params = {}
    if variant != "image":
        params["variant"] = variant
    fallback = reader.get("/api/hikes/fallback/cover-image", params=params)

    def check_fallback() -> None:
        response = reader.get(destination["cover_url"], params={"locale": "en", **params})
        assert response.is_success and response.content == fallback.content

    check_fallback()
    assert place in caplog.text
    with _db_session(editor) as db:
        _, refs = media_references(db.connection())
        assert key in refs and key in check_references(root, refs)[1]
    asset.write_bytes(b"corrupt")
    check_fallback()
    asset.write_bytes(content)
    assert reader.get(path + "/destination").json() == destination
