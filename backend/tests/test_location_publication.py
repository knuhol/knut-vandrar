from pathlib import Path
from uuid import UUID, uuid4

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
    assert {problem["loc"][0] for problem in response.json()["detail"]} == {"tag_ids"}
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
    assert editor_client.post(publish, json={"published": True}).is_success
    public = reader_client.get(path + "/destination").json()
    assert public["cover_id"] is None and public["cover_url"].endswith("terrain=lowland")


@pytest.mark.parametrize("variant", ["image", "wide", "thumbnail"])
def test_missing_cover_uses_fallback_without_blocking_publication(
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
    assert editor.post(publication, json={"published": True}).is_success
    asset.write_bytes(content)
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


def two_published_hikes(client: TestClient) -> tuple[str, str, str]:

    from tests.test_kv55_domain import publishable_plan

    first, template, tag = publishable_plan(client)
    place = client.get("/api/hikes/" + first).json()["location"]["id"]
    second = client.post(
        "/api/hike-imports",
        json={
            "location_id": place,
            "request_id": str(uuid4()),
            "template": {"mode": "existing", "template_id": template, "direction": "forward"},
        },
    ).json()["id"]
    for locale in ("en", "sv"):
        assert _save_translation(client, "hike", "title", second, locale, "Trail two").is_success
    saved = client.get("/api/hikes/" + second).json()
    assert client.patch(
        "/api/hikes/" + second,
        json={
            "context": {"published": False, "status": "planned"},
            "changes": [
                {"path": ["planned_start_at"], "before": None, "value": "2026-06-05T08:00:00Z"},
                {"path": ["planned_end_at"], "before": None, "value": "2026-06-06T09:00:00Z"},
                {"path": ["tag_ids"], "before": [t["id"] for t in saved["tags"]], "value": [tag]},
            ],
        },
    ).is_success
    assert client.post(f"/api/hike-imports/{second}/publish").is_success

    return place, first, second


def test_ongoing_hike_rolls_back_joint_withdrawal(postgres_editor_client: TestClient) -> None:
    from sqlalchemy import select

    from knut_vandrar_backend.models.enums import HikeStatus
    from knut_vandrar_backend.models.hike import Hike, HikeSlugAlias, HikeTranslation
    from tests.helpers import _db_session

    client = postgres_editor_client
    place, first, second = two_published_hikes(client)
    path = f"/api/locations/{place}"
    # Block the second withdrawal in the endpoint's set iteration, after the first has begun.
    ordinary, ongoing = {UUID(first), UUID(second)}
    with _db_session(client) as db:
        db.get_one(Hike, ongoing).status = HikeStatus.ONGOING
        db.commit()

    def slugs() -> set[tuple[UUID, str, str]]:
        with _db_session(client) as db:
            return {(t.hike_id, t.locale_code, t.slug) for t in db.scalars(select(HikeTranslation))}

    before = slugs()
    publication = path + "/publication"
    options = client.get(publication).json()
    gallery = client.get(path + "/photos").json()
    assert gallery["cover_id"]
    assert options["published"] and {h["id"] for h in options["hikes"]} == {first, second}
    change = {"published": False, "revision": options["revision"], "hike_ids": [first, second]}
    assert client.post(publication, json=change).status_code == 409
    assert client.get(publication).json() == options
    assert client.get(path + "/photos").json() == gallery
    assert slugs() == before
    with _db_session(client) as db:
        assert db.get_one(Hike, ordinary).published and db.get_one(Hike, ongoing).published
        assert db.scalar(select(HikeSlugAlias.id).where(HikeSlugAlias.hike_id == ordinary)) is None


@pytest.mark.parametrize("count", [0, 1, 2])
def test_location_and_selected_hikes(
    editor_client: TestClient, reader_client: TestClient, count: int
) -> None:
    client = editor_client
    place, first, second = two_published_hikes(client)
    path = f"/api/locations/{place}/publication"

    blocked = client.post(
        "/api/hike-imports", json={"location_id": place, "request_id": str(uuid4())}
    ).json()["id"]
    assert reader_client.get(path).status_code == 401
    options = client.get(path).json()
    assert {row["id"] for row in options["hikes"]} == {first, second}
    assert all(row["name"] for row in options["hikes"])
    change = {"published": False, "revision": options["revision"], "hike_ids": [first, second]}
    assert client.post(path, json={**change, "hike_ids": [first]}).status_code == 412
    assert client.get(path).json() == options
    assert client.post(path, json=change).is_success
    assert client.post(path, json=change).status_code == 412
    drafts = client.get(path).json()
    assert not drafts["published"]
    assert {row["id"] for row in drafts["hikes"]} == {first, second}
    selected = [first, second][:count]
    publish = {"published": True, "revision": drafts["revision"], "hike_ids": selected}
    assert client.post(path, json={**publish, "hike_ids": [first, blocked]}).status_code == 412
    assert client.get(path).json() == drafts
    assert client.post(path, json=publish).is_success
    for hike_id in (first, second, blocked):
        hike = client.get("/api/hikes/" + hike_id).json()
        assert hike["published"] == (hike_id in selected)
        assert hike["location"]["id"] == place


def test_stale_location_confirmation_preserves_all_records(editor_client: TestClient) -> None:
    from tests.test_kv55_domain import publishable_plan

    client = editor_client
    hike, _, _ = publishable_plan(client)
    place = client.get("/api/hikes/" + hike).json()["location"]["id"]
    path = f"/api/locations/{place}/publication"
    options = client.get(path).json()
    assert client.post(f"/api/hike-imports/{hike}/unpublish").is_success
    result = client.post(
        path, json={"published": False, "revision": options["revision"], "hike_ids": [hike]}
    )
    assert result.status_code == 412
    assert client.get(path).json()["published"]
