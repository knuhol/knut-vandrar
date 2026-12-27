"""Hike and location API behavior, ordering, and validation."""

import re
import xml.etree.ElementTree as ET
from datetime import UTC, datetime, timedelta
from io import BytesIO
from typing import cast
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from PIL import Image
from sqlalchemy import event
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend.api.hikes import _duration_days
from knut_vandrar_backend.main import app
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike, HikeCover, HikeTranslation
from knut_vandrar_backend.models.location import LocationLogo
from knut_vandrar_backend.models.reference import InfoCardType, Language
from tests.helpers import (
    _complete_location,
    _db_session,
    _get_jobs,
    _localized_changes,
    _planned_payload,
    _png_image,
    _save_translation,
    _select_uploaded_cover,
)


@pytest.mark.parametrize("terrain", [None, "mountain"])
@pytest.mark.parametrize(
    ("variant", "media_type", "size"),
    [
        (None, "image/webp", (3840, 1600)),
        ("wide", "image/avif", (3840, 1600)),
        ("desktop", "image/webp", (2560, 1067)),
        ("mobile", "image/webp", (1600, 667)),
        ("card", "image/webp", (960, 400)),
        ("thumbnail", "image/webp", (640, 267)),
    ],
)
def test_fallback_cover_uses_versioned_transparent_variants(
    reader_client: TestClient,
    terrain: str | None,
    variant: str | None,
    media_type: str,
    size: tuple[int, int],
) -> None:
    params = {"v": "old"}
    if terrain:
        params["terrain"] = terrain
    if variant:
        params["variant"] = variant
    redirected = reader_client.get(
        "/api/hikes/fallback/cover-image", params=params, follow_redirects=False
    )
    assert redirected.status_code == 307
    assert redirected.headers["cache-control"] == "no-store"

    url = redirected.headers["location"]
    if terrain:
        assert "terrain=mountain" in url
    response = reader_client.get(url)
    assert response.status_code == 200
    assert response.headers["content-type"] == media_type
    assert response.headers["cache-control"] == "private, no-cache, must-revalidate"
    with Image.open(BytesIO(response.content)) as image:
        assert image.size == size
        alpha = image.getchannel("A")
        assert alpha.getextrema()[0] == 0
        assert sum(count > 0 for count in alpha.histogram()) > 200

    cached = reader_client.get(url, headers={"If-None-Match": response.headers["etag"]})
    assert cached.status_code == 304
    assert cached.headers["cache-control"] == response.headers["cache-control"]


def test_mountain_cover_classification_uses_the_linked_location_assignment(
    editor_client: TestClient, reader_client: TestClient
) -> None:
    from knut_vandrar_backend.models.tag import LocationTag, Tag

    mountain_tag = UUID("2c51b94f-d337-5d32-b4d7-a7db2f3a2042")
    area = editor_client.post(
        "/api/locations", json={"kind": "area", "source": {"name": "Area"}, "country_codes": ["SE"]}
    ).json()
    location_id = UUID(area["id"])
    path = f"/api/locations/{location_id}"
    _complete_location(editor_client, path)
    assert editor_client.post(path + "/publication", json={"published": True}).is_success

    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    hike_id = UUID(hike["id"])
    route = f"/api/hikes/{hike_id}"
    assert reader_client.get(route).json()["location_is_mountain"] is False

    with _db_session(editor_client) as db:
        stored_hike = db.get_one(Hike, hike_id)
        stored_hike.location_id = location_id
        db.commit()

    assert reader_client.get(route).json()["location_is_mountain"] is False

    with _db_session(editor_client) as db:
        from knut_vandrar_backend.locations.classification import LOWLAND_LOCATION_TAG_ID

        db.delete(db.get_one(LocationTag, (location_id, LOWLAND_LOCATION_TAG_ID)))
        # The selection works even when no translated tag is available to the reader.
        db.add(Tag(id=mountain_tag, name_key="hory", icon="mountain", position=100))
        db.flush()
        db.add(LocationTag(location_id=location_id, tag_id=mountain_tag))
        db.commit()

    response = reader_client.get(route)
    assert response.is_success
    assert response.json()["location"]["tags"] == []
    assert response.json()["location_is_mountain"] is True
    collection = reader_client.get("/api/hikes/collection").json()
    item = next(item for item in collection if item["id"] == str(hike_id))
    assert item["location_is_mountain"] is True


@pytest.mark.parametrize("locale", ["en", "sv", "cs"])
def test_hikes_are_ordered_by_start_date_before_pagination(
    editor_client: TestClient, locale: str
) -> None:
    earlier = datetime(2026, 5, 1, tzinfo=UTC)
    later = datetime(2026, 6, 1, tzinfo=UTC)
    db = _db_session(editor_client)
    for index, (planned, actual) in enumerate(
        [(later, earlier), (earlier, later), (later, None), (earlier, None), (None, None)],
        start=1,
    ):
        hike = Hike(id=UUID(int=index), planned_start_at=planned, actual_start_at=actual)
        db.add(hike)
        db.flush()
        db.add(
            HikeTranslation(
                hike_id=hike.id,
                locale_code=locale,
                title=f"Hike {index}",
                summary_markdown="Summary",
                slug=f"hike-{index}",
                created_at=earlier + timedelta(days=index),
            )
        )

    db.commit()
    db.close()

    response = editor_client.get("/api/hikes", params={"locale": locale})
    assert response.status_code == 200
    assert [item["id"] for item in response.json()["items"]] == [
        str(UUID(int=index)) for index in [2, 3, 1, 4, 5]
    ]

    page = editor_client.get("/api/hikes", params={"locale": locale, "limit": 2, "offset": 1})
    assert page.status_code == 200
    assert page.json()["total"] == 5
    assert [item["id"] for item in page.json()["items"]] == [
        str(UUID(int=index)) for index in [3, 1]
    ]


def test_admin_can_list_and_open_hikes_without_a_translation(
    editor_client: TestClient, reader_client: TestClient
) -> None:
    with _db_session(editor_client) as db, db.begin():
        db.add_all(
            [
                Hike(id=UUID(int=1), published=False),
                Hike(id=UUID(int=2), published=True),
                Hike(id=UUID(int=3), published=True, provisional=True),
            ]
        )

    for locale in ("cs", "en", "sv"):
        path = f"/api/hikes?locale={locale}"
        page = editor_client.get(path).json()
        assert page["total"] == 3
        assert [row["id"] for row in page["items"]] == [str(UUID(int=i)) for i in (1, 2, 3)]
        assert reader_client.get(path).json()["total"] == 0
        for row in page["items"]:
            assert row["translation"]["title"] == ""
            detail = editor_client.get(f"/api/hikes/{row['id']}?locale={locale}").json()
            assert detail["translation"] == row["translation"]
            assert detail["translation_blockers"]


def test_private_hike_stays_private_without_replay_metadata(
    editor_client: TestClient, reader_client: TestClient
) -> None:
    hike_id = UUID(int=1)
    with _db_session(editor_client) as db, db.begin():
        hike = Hike(id=hike_id, status=HikeStatus.PLANNED, published=True, private=True)
        hike.translations = [
            HikeTranslation(locale_code=code, title="Walk", slug="walk", summary_markdown="")
            for code in ("cs", "en", "sv")
        ]
        db.add(hike)

    path = f"/api/hikes/{hike_id}"
    assert editor_client.get(path).is_success
    response = editor_client.patch(
        path,
        json={
            "context": {"published": True, "status": "planned"},
            "changes": [{"path": ["private"], "before": True, "value": False}],
        },
    )
    assert response.status_code == 422, response.text
    assert reader_client.get(path).status_code == 404
    assert reader_client.get("/api/hikes/en/walk").status_code == 404
    assert reader_client.get("/api/hikes").json()["total"] == 0
    for client in (reader_client, editor_client):
        assert client.get("/api/discovery/hikes").json()["total"] == 0
        assert client.get("/api/hikes/collection").json() == []


def test_changing_a_title_keeps_the_old_localized_slug_as_redirect(
    editor_client: TestClient,
) -> None:
    from tests.test_kv55_domain import publishable_plan

    hike_id, _, _ = publishable_plan(editor_client)
    path = f"/api/hikes/{hike_id}"
    existing = editor_client.get(path + "?locale=cs").json()
    previous_slug = existing["translation"]["slug"]
    updated = editor_client.patch(
        path,
        json={
            "context": {"published": True, "status": "planned"},
            "changes": [
                {
                    "path": ["source", "title"],
                    "before": existing["translation"]["title"],
                    "value": "A new title for the hike",
                }
            ],
        },
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["translation"]["slug"] == "a-new-title-for-the-hike"

    redirect = editor_client.get(f"/api/hikes/cs/{previous_slug}", follow_redirects=False)
    assert redirect.status_code == 308
    assert redirect.headers["location"] == "/api/hikes/cs/a-new-title-for-the-hike"


def test_trail_supports_multiple_countries_and_enum_type(editor_client: TestClient) -> None:
    response = editor_client.post(
        "/api/locations",
        json={
            "source": {"name": "The Border Trail"},
            "country_codes": ["se", "no"],
            "official_url": "https://example.com/trail",
        },
    )
    assert response.status_code == 201
    assert response.json()["country_codes"] == ["NO", "SE"]


def test_trail_logo_is_stored_and_served_from_backend(editor_client: TestClient) -> None:
    trail = editor_client.post(
        "/api/locations",
        json={"source": {"name": "Test Trail"}, "country_codes": ["se"]},
    ).json()
    assert trail["logo_url"] is None

    logo_bytes = _png_image((1024, 512))
    uploaded = editor_client.put(
        f"/api/locations/{trail['id']}/logo",
        content=logo_bytes,
        headers={"Content-Type": "application/octet-stream"},
    )
    assert uploaded.status_code == 200
    assert uploaded.json()["logo_url"].endswith(f"/api/locations/{trail['id']}/logo")

    served = editor_client.get(uploaded.json()["logo_url"])
    assert served.status_code == 200
    with Image.open(BytesIO(served.content)) as image:
        assert image.size == (512, 256)
        assert image.getpixel((0, 0)) == (20, 100, 180)

    assert served.headers["content-type"] == "image/webp"
    assert served.headers["x-content-type-options"] == "nosniff"
    cached = editor_client.get(
        uploaded.json()["logo_url"], headers={"If-None-Match": served.headers["etag"]}
    )
    assert cached.status_code == 304

    deleted = editor_client.delete(f"/api/locations/{trail['id']}/logo")
    assert deleted.status_code == 204
    assert editor_client.get(f"/api/locations/{trail['id']}/logo").status_code == 404


def test_trail_logo_upload_rejects_unsupported_content(editor_client: TestClient) -> None:
    trail = editor_client.post(
        "/api/locations",
        json={"source": {"name": "Test Trail"}, "country_codes": ["se"]},
    ).json()
    response = editor_client.put(
        f"/api/locations/{trail['id']}/logo",
        content=b"not an image",
        headers={"Content-Type": "application/octet-stream"},
    )
    assert response.status_code == 415


def test_svg_logo_persists_as_vector_and_supports_public_delivery_and_replacement(
    editor_client: TestClient,
    reader_client: TestClient,
) -> None:
    location = editor_client.post(
        "/api/locations", json={"source": {"name": "Vector Trail"}, "country_codes": ["SE"]}
    ).json()
    path = f"/api/locations/{location['id']}"
    svg = b"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
      <metadata><editor>private export settings</editor></metadata>
      <style>.mark { fill: #12a447; fill-opacity: .6; }</style>
      <defs><path id="mark" d="M2 2H22V22H2Z"/></defs>
      <use class="mark" href="#mark"/>
    </svg>"""
    saved = editor_client.put(path + "/logo", params={"expected": "none"}, content=svg)
    assert saved.status_code == 200, saved.text
    revision = saved.json()["image_revision"]
    assert editor_client.get(path).json()["image_revision"] == revision
    url = saved.json()["logo_url"]
    assert reader_client.get(url).status_code == 404
    _complete_location(editor_client, path)
    assert editor_client.post(path + "/publication", json={"published": True}).is_success
    response = reader_client.get(url)
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/svg+xml"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert "sandbox" in response.headers["content-security-policy"]
    root = ET.fromstring(response.content)
    assert root.get("viewBox") == "0 0 24 24"
    assert root.findtext("{*}style") == ".mark { fill: #12a447; fill-opacity: .6; }"
    use = root.find("{*}use")
    assert use is not None and use.get("href") == "#mark"
    assert root.find("{*}metadata") is None
    with _db_session(editor_client) as db:
        row = db.get(LocationLogo, UUID(location["id"]))
        assert row is not None and (row.content, row.content_type) == (
            response.content,
            "image/svg+xml",
        )

    replaced = editor_client.put(
        path + "/logo", params={"expected": revision}, content=svg.replace(b"#12a447", b"#4331dd")
    )
    assert replaced.status_code == 200
    next_revision = replaced.json()["image_revision"]
    assert next_revision != revision
    assert b"#4331dd" in editor_client.get(url).content
    assert (
        editor_client.delete(path + "/logo", params={"expected": next_revision}).status_code == 204
    )
    assert editor_client.get(path).json()["logo_url"] is None
    assert editor_client.get(url).status_code == 404


@pytest.mark.parametrize(
    "svg",
    [
        b'<svg xmlns="http://www.w3.org/2000/svg"><script>void 0</script></svg>',
        b'<svg onload="void 0"/>',
        b'<svg><use href="https://example.com/image.svg#mark"/></svg>',
        b'<svg><style>@import "https://example.com/style.css";</style></svg>',
        b'<svg><rect style="fill: url(https://example.com/palette.svg)"/></svg>',
        '<!DOCTYPE svg [<!ENTITY alias "logo">]><svg><title>&alias;</title></svg>'.encode("utf-16"),
    ],
)
def test_unsafe_svg_logo_is_rejected_without_replacing_saved_image(
    editor_client: TestClient, svg: bytes
) -> None:
    location = editor_client.post(
        "/api/locations", json={"source": {"name": "Safe Trail"}, "country_codes": ["SE"]}
    ).json()
    path = f"/api/locations/{location['id']}/logo"
    safe = b'<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h8v8z"/></svg>'
    assert editor_client.put(path, content=safe).status_code == 200
    before = editor_client.get(path)
    rejected = editor_client.put(path, content=svg)
    assert rejected.status_code == 415
    assert "SVG" in rejected.json()["detail"]
    assert editor_client.get(path).content == before.content


def test_trail_logo_upload_rejects_oversized_body(editor_client: TestClient) -> None:
    trail = editor_client.post(
        "/api/locations",
        json={"source": {"name": "Test Trail"}, "country_codes": ["se"]},
    ).json()
    response = editor_client.put(
        f"/api/locations/{trail['id']}/logo",
        content=b"x" * (5 * 1024 * 1024 + 1),
        headers={"Content-Type": "application/octet-stream"},
    )
    assert response.status_code == 413


def test_hike_endpoints_video_and_cover_image_round_trip(editor_client: TestClient) -> None:
    payload = _planned_payload(
        start_point="Stenkälle gården",
        end_point="Kloten",
        cards=[{"type": "youtube_video", "url": "https://youtu.be/dQw4w9WgXcQ"}],
    )
    response = editor_client.post("/_test/published-hikes", json=payload)
    assert response.status_code == 201, response.text
    hike = response.json()
    assert hike["start_point"] == "Stenkälle gården"
    assert hike["end_point"] == "Kloten"
    assert hike["cover_image_url"] is None
    assert hike["cards"] == [{"type": "youtube_video", "url": "https://youtu.be/dQw4w9WgXcQ"}]

    image_bytes = _png_image((4200, 2100))
    uploaded = _select_uploaded_cover(editor_client, hike["id"], image_bytes)
    image_url = uploaded["cover_image_url"]
    sources = uploaded["cover_sources"]
    assert image_url.endswith(f"/api/hikes/{hike['id']}/cover-image")
    served = editor_client.get(image_url)
    assert served.status_code == 200
    with Image.open(BytesIO(served.content)) as image:
        assert image.size == (3840, 1920)
        assert image.format == "WEBP"

    assert served.headers["content-type"] == "image/webp"
    assert served.headers["cache-control"] == "private, no-store"
    versioned = editor_client.get(sources["full"])
    assert versioned.content == served.content
    assert versioned.headers["cache-control"] == "private, no-store"
    stale = editor_client.get(image_url, params={"v": "old"}, follow_redirects=False)
    assert stale.status_code == 307
    assert stale.headers["cache-control"] == "no-store"
    assert editor_client.get(stale.headers["location"]).content == served.content
    for variant, size in [("desktop", (2560, 1280)), ("mobile", (1600, 800)), ("card", (960, 480))]:
        derivative = editor_client.get(image_url, params={"variant": variant})
        assert derivative.status_code == 200
        assert derivative.headers["etag"] != served.headers["etag"]
        cached = editor_client.get(sources[variant])
        assert cached.content == derivative.content
        assert cached.headers["cache-control"] == "private, no-store"
        with Image.open(BytesIO(derivative.content)) as image:
            assert image.size == size

    wide = editor_client.get(sources["wide"])
    assert wide.headers["content-type"] == "image/avif"
    assert wide.headers["cache-control"] == "private, no-store"
    with Image.open(BytesIO(wide.content)) as image:
        assert image.size == (3840, 1920)

    assert editor_client.get(image_url, params={"variant": "original"}).status_code == 422
    photo_id = uploaded["cover_photo_id"]
    assert editor_client.get(f"/api/photos/{photo_id}/original").content == image_bytes

    listed = editor_client.get("/api/hikes?locale=en")
    assert listed.json()["items"][0]["cover_image_url"] == image_url
    assert listed.json()["items"][0]["cover_sources"] == sources

    cleared = editor_client.put(
        f"/api/hikes/{hike['id']}/photos/cover",
        json={"photo_id": None, "expected": photo_id},
    )
    assert cleared.status_code == 200
    assert editor_client.get(image_url).status_code == 404
    assert editor_client.get(f"/api/photos/{photo_id}/original").content == image_bytes


@pytest.mark.parametrize("variant", [None, "card", "mobile", "desktop"])
def test_cover_revalidation_does_not_load_image_bytes(
    editor_client: TestClient, variant: str | None
) -> None:
    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    url = f"/api/hikes/{hike['id']}/cover-image"
    _select_uploaded_cover(editor_client, hike["id"], _png_image((40, 20)))

    if variant:
        params = {"variant": variant}
    else:
        params = {}

    served = editor_client.get(url, params=params)
    statements: list[str] = []
    with _db_session(editor_client) as db:
        engine = db.get_bind()

    def record_sql(*args: object) -> None:
        statements.append(str(args[2]))

    event.listen(engine, "before_cursor_execute", record_sql)
    try:
        response = editor_client.get(
            url, params=params, headers={"If-None-Match": served.headers["etag"]}
        )
    finally:
        event.remove(engine, "before_cursor_execute", record_sql)

    assert response.status_code == 304
    assert response.content == b""
    assert statements
    assert not any(re.search(r"\.content\b", statement) for statement in statements)


def test_missing_optional_cover_variant_falls_back_to_full_file(editor_client: TestClient) -> None:
    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    detail = _select_uploaded_cover(editor_client, hike["id"], _png_image((80, 40)))
    with _db_session(editor_client) as db:
        cover = db.get(HikeCover, UUID(hike["id"]))
        assert cover is not None
        del cover.assets["card"]
        db.commit()

    url = detail["cover_image_url"]
    assert (
        editor_client.get(url, params={"variant": "card"}).content == editor_client.get(url).content
    )


def test_youtube_card_rejects_non_youtube_url(editor_client: TestClient) -> None:
    payload = _planned_payload(
        cards=[{"type": "youtube_video", "url": "https://example.com/video"}]
    )
    assert editor_client.post("/_test/published-hikes", json=payload).status_code == 422


def test_card_schema_rejects_unknown_or_extra_config(editor_client: TestClient) -> None:
    payload = _planned_payload(
        cards=[{"type": "route", "url": "https://example.com", "secret": "x"}]
    )
    assert editor_client.post("/_test/published-hikes", json=payload).status_code == 422


def test_duration_uses_actual_timestamps_and_rounds_up() -> None:
    hike = Hike(
        status=HikeStatus.COMPLETED,
        actual_start_at=datetime(2026, 1, 1, tzinfo=UTC),
        actual_end_at=datetime(2026, 1, 15, 1, tzinfo=UTC),
    )
    assert _duration_days(hike) == 15


def test_location_details_tags_ratings_and_validation(editor_client: TestClient) -> None:
    region = editor_client.post(
        "/api/admin/tags", json={"source": {"name": "Lapland"}, "icon": "map-pin"}
    )
    assert region.status_code == 201, region.text
    payload = {
        "kind": "area",
        "source": {"name": "Sarek", "season_note": "First note\nSecond note"},
        "country_codes": ["se"],
        "tag_ids": [region.json()["id"]],
        "hiking_months": [7, 8, 9],
        "water_sources_status": "known",
        "water_sources": ["natural"],
        "overnight_options_status": "known",
        "overnight_options": ["tent"],
        "overnight_restrictions_status": "known",
        "overnight_restrictions": [],
        "ratings": {"facilities": 0, "maintenance": -1, "difficulty": 7},
    }
    response = editor_client.post("/api/locations", json=payload)
    assert response.status_code == 201, response.text
    location = response.json()
    assert location["tags"][0]["name"] == "Lapland"
    assert location["ratings"]["difficulty"] == 7
    assert location["ratings"]["maintenance"] == -1
    assert location["ratings"]["resupplies"] is None
    assert location["season_note"] == "First note\nSecond note"
    assert location["translation"]["locale"] == "cs"
    location_url = f"/api/locations/{location['id']}?locale=sv"
    assert editor_client.get(location_url).json()["name"] == ""
    assert _save_translation(
        editor_client, "location", "name", location["id"], "sv", "Sarek"
    ).is_success
    assert editor_client.get(location_url).json()["tags"] == []
    assert _save_translation(
        editor_client, "tag", "name", region.json()["id"], "sv", "Lappland"
    ).is_success
    assert editor_client.get(location_url).json()["name"] == "Sarek"
    assert editor_client.get(location_url).json()["tags"][0]["name"] == "Lappland"
    tag_path = f"/api/admin/tags/{region.json()['id']}"
    signature = editor_client.get(tag_path + "/deletion").json()["signature"]
    assert (
        editor_client.request("DELETE", tag_path, json={"signature": signature}).status_code == 204
    )
    assert editor_client.get(location_url).json()["tags"] == []
    payload["tag_ids"] = []
    changes_to_check: list[dict[str, object]] = [
        {"hiking_months": [0]},
        {"hiking_months": []},
        {"water_sources_status": "unknown"},
        {"country_codes": ["SE", "se"]},
        {"ratings": {"difficulty": 11}},
        {"ratings": {"maintenance": -2}},
    ]
    for changes in changes_to_check:
        assert editor_client.post("/api/locations", json={**payload, **changes}).status_code == 422


def test_location_draft_writes_stop_after_publication(editor_client: TestClient) -> None:
    created = editor_client.post(
        "/api/locations", json={"source": {"name": "Trail"}, "country_codes": ["SE"]}
    )
    assert created.status_code == 201
    path = f"/api/locations/{created.json()['id']}"
    first_url = "https://example.com/first"
    second_url = "https://example.com/second"

    def update(before: str | None, value: str, *, published: bool) -> Response:
        change = {"path": ["official_url"], "before": before, "value": value}

        return editor_client.patch(
            path, json={"changes": [change], "context": {"published": published}}
        )

    assert update(None, first_url, published=False).is_success
    draft_logo = path + "/logo?draft_only=true"
    svg = b'<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h5v5z"/></svg>'
    assert editor_client.put(draft_logo, content=svg).is_success
    _complete_location(editor_client, path)
    assert editor_client.post(path + "/publication", json={"published": True}).is_success
    assert update(first_url, second_url, published=False).status_code == 412
    assert editor_client.delete(draft_logo).status_code == 412
    assert editor_client.put(draft_logo, content=_png_image((20, 20))).status_code == 412
    assert editor_client.get(path).json()["official_url"] == first_url
    assert editor_client.get(path + "/logo").headers["content-type"] == "image/svg+xml"
    assert update(first_url, second_url, published=True).json()["official_url"] == second_url


def test_hike_journey_ratings_overnights_and_manual_achievement(editor_client: TestClient) -> None:
    payload = _planned_payload(
        distance_km=105.25,
        start_latitude=68.358,
        start_longitude=18.783,
    )
    response = editor_client.post("/_test/published-hikes", json=payload)
    assert response.status_code == 201, response.text
    hike = response.json()
    assert hike["distance_km"] == 105.25
    assert hike["start_latitude"] == 68.358
    assert hike["start_stage"] is None
    assert hike["overnights"] == []
    changes_to_check: list[dict[str, object]] = [
        {"end_latitude": 1},
        {"start_stage": 0},
        {"start_stage": 17, "end_stage": 1},
        {"end_longitude": 181},
    ]
    for changes in changes_to_check:
        assert (
            editor_client.post("/_test/published-hikes", json={**payload, **changes}).status_code
            == 422
        )

    achievement = editor_client.post(
        "/api/achievements",
        json={
            "hike_id": hike["id"],
            "icon": "trophy",
            "sort_order": 2,
            "source": {"title": "My own milestone", "description": "Entirely manual"},
            "translation_changes": _localized_changes(
                "achievement", title="My own milestone", description="Entirely manual"
            ),
        },
    )
    assert achievement.status_code == 201, achievement.text
    detail = editor_client.get(f"/api/hikes/{hike['id']}").json()
    assert detail["achievements"][0]["title"] == "My own milestone"
    assert "thruHike" not in detail


def test_card_display_order_follows_card_type_order(editor_client: TestClient) -> None:
    route = {"type": "route", "url": "https://example.com/route"}
    gpx = {"type": "gpx_collection", "url": "https://www.plotaroute.com/routecollection/18991"}
    video = {"type": "youtube_video", "url": "https://youtu.be/abcdefghijk"}
    response = editor_client.post(
        "/_test/published-hikes", json=_planned_payload(cards=[gpx, route, video])
    )
    assert response.status_code == 201, response.text
    hike = response.json()
    assert hike["cards"] == [route, video, gpx]

    factory = cast(sessionmaker[Session], app.state.testing_session_local)
    with factory.begin() as db:
        card_type = db.get(InfoCardType, "gpx_collection")
        assert card_type is not None
        card_type.sort_order_active = 0

    fetched = editor_client.get(f"/api/hikes/{hike['id']}")
    assert fetched.status_code == 200, fetched.text
    assert fetched.json()["cards"] == [gpx, route, video]

    # Saving the same array must preserve the configured card-type priority.
    assert editor_client.post(f"/api/hike-imports/{hike['id']}/unpublish").is_success
    saved = editor_client.put(
        f"/api/hikes/{hike['id']}", json=_planned_payload(cards=[route, video, gpx])
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["cards"] == [gpx, route, video]


@pytest.mark.parametrize(
    ("hike_status", "expected_types"),
    [
        ("planned", ["gpx_collection", "route", "youtube_video"]),
        ("ongoing", ["gpx_collection", "route", "youtube_video"]),
        ("completed", ["route", "youtube_video", "gpx_collection"]),
        ("aborted", ["route", "youtube_video", "gpx_collection"]),
    ],
    ids=[
        "planned-active-order",
        "ongoing-active-order",
        "completed-finished-order",
        "aborted-finished-order",
    ],
)
@pytest.mark.usefixtures("mapshare_ready")
def test_card_order_uses_hike_status_for_every_detail_response(
    editor_client: TestClient, hike_status: str, expected_types: list[str]
) -> None:
    route = {"type": "route", "url": "https://example.com/route"}
    video = {"type": "youtube_video", "url": "https://youtu.be/abcdefghijk"}
    gpx = {"type": "gpx_collection", "url": "https://www.plotaroute.com/routecollection/18991"}
    factory = cast(sessionmaker[Session], app.state.testing_session_local)
    with factory.begin() as db:
        route_type = db.get(InfoCardType, "route")
        gpx_type = db.get(InfoCardType, "gpx_collection")
        assert route_type is not None and gpx_type is not None
        route_type.sort_order_active = 10
        route_type.sort_order_finished = 0
        gpx_type.sort_order_active = 0
        gpx_type.sort_order_finished = 10
        video_type = db.get(InfoCardType, "youtube_video")
        assert video_type is not None
        video_type.sort_order_active = 20
        video_type.sort_order_finished = 5

    actual_start = None
    actual_end = None
    if hike_status != "planned":
        actual_start = "2026-05-01T09:00:00Z"
    if hike_status in {"completed", "aborted"}:
        actual_end = "2026-05-05T09:00:00Z"

    payload = _planned_payload(
        status=hike_status,
        actual_start_at=actual_start,
        actual_end_at=actual_end,
        cards=[route, gpx, video],
    )
    created = editor_client.post("/_test/published-hikes", json=payload)
    assert created.status_code == 201, created.text
    hike = created.json()

    if expected_types[0] == "gpx_collection":
        expected = [gpx, route, video]
    else:
        expected = [route, video, gpx]

    assert hike["cards"] == expected
    assert editor_client.get(f"/api/hikes/{hike['id']}").json()["cards"] == expected
    assert (
        editor_client.get(f"/api/hikes/en/{hike['translation']['slug']}").json()["cards"]
        == expected
    )

    # A terminal hike keeps the finished display order across either terminal lifecycle.
    if hike_status in {"completed", "aborted"}:
        assert editor_client.post(f"/api/hike-imports/{hike['id']}/unpublish").is_success

        if hike_status == "completed":
            payload["status"] = "aborted"
        else:
            payload["status"] = "completed"

        saved = editor_client.put(f"/api/hikes/{hike['id']}", json=payload)
        assert saved.is_success, saved.text
        assert saved.json()["cards"] == expected


def test_hike_geographic_label_is_optional_and_localized(editor_client: TestClient) -> None:
    from tests.test_kv55_domain import publishable_plan

    owner, _, _ = publishable_plan(editor_client)
    hike_url = f"/api/hikes/{owner}"
    assert editor_client.get(hike_url).json()["translation"]["geographic_label"] is None
    context = {"published": True, "status": "planned"}
    label = "Sörmland · Southeastern Sweden"
    updated = editor_client.patch(
        hike_url,
        json={
            "context": context,
            "translation_changes": _localized_changes(
                "hike_geographic_label", geographic_label=label
            ),
            "changes": [
                {"path": ["source", "geographic_label"], "before": None, "value": f"  {label}  "}
            ],
        },
    )
    assert updated.is_success, updated.text
    assert updated.json()["translation"]["geographic_label"] == label
    assert editor_client.get(hike_url).json()["translation"]["geographic_label"] == label
    assert _save_translation(
        editor_client, "hike", "title", owner, "sv", "Vandring i Sörmland"
    ).is_success
    assert _save_translation(
        editor_client,
        "hike_geographic_label",
        "geographic_label",
        owner,
        "sv",
        "Sörmland · Sydöstra Sverige",
    ).is_success
    public_url = "/api/hikes/sv/vandring-i-sormland"
    assert (
        editor_client.get(public_url).json()["translation"]["geographic_label"]
        == "Sörmland · Sydöstra Sverige"
    )
    assert (
        _save_translation(
            editor_client, "hike_geographic_label", "geographic_label", owner, "sv", None
        ).status_code
        == 409
    )
    assert (
        _save_translation(
            editor_client,
            "hike_geographic_label",
            "geographic_label",
            owner,
            "sv",
            None,
            confirm=True,
        ).status_code
        == 422
    )
    assert (
        editor_client.get(public_url).json()["translation"]["geographic_label"]
        == "Sörmland · Sydöstra Sverige"
    )
    assert _get_jobs(editor_client) == []


def test_hike_selects_only_its_own_or_current_location_template(editor_client: TestClient) -> None:
    from uuid import uuid4

    from tests.test_kv55_domain import file, location

    place, other = location(editor_client), location(editor_client)
    other_route = editor_client.post(
        "/api/track-collections",
        json={"location_id": other, "orientation": "preserve", "file": file()},
    ).json()
    custom = editor_client.post(
        "/api/hike-imports",
        json={
            "request_id": str(uuid4()),
            "location_id": place,
            "template": {
                "mode": "custom",
                "orientation": "preserve",
                "direction": "forward",
                "planning": file(),
                "template_name": "Owned fixture",
            },
        },
    ).json()
    own = custom["template_id"]
    for unavailable in (other_route["id"], own, str(uuid4())):
        response = editor_client.post(
            "/api/hike-imports",
            json={
                "request_id": str(uuid4()),
                "location_id": place,
                "template": {
                    "mode": "existing",
                    "template_id": unavailable,
                    "direction": "forward",
                },
            },
        )
        assert response.status_code == 422, response.text

    path = f"/api/hikes/{custom['id']}"
    missing = editor_client.patch(
        path,
        json={
            "context": {"published": False, "status": "planned"},
            "changes": [{"path": ["track_collection_id"], "before": own, "value": None}],
        },
    )
    assert missing.status_code == 422
    assert editor_client.get(path).json()["track_collection_id"] == own


def test_collection_choices_are_scoped_paginated_and_private(editor_client: TestClient) -> None:
    from knut_vandrar_backend.models.location import HikingLocation, LocationTranslation
    from knut_vandrar_backend.models.track import TrackCollection

    trail = UUID(int=8201)
    factory = cast(sessionmaker[Session], app.state.testing_session_local)
    with factory.begin() as db:
        db.add(HikingLocation(id=trail))
        db.flush()
        db.add(LocationTranslation(location_id=trail, locale_code="en", name="Trail"))

    first = editor_client.post(
        "/_test/published-hikes", json=_planned_payload(location_id=str(trail))
    ).json()
    second = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    with factory.begin() as db:
        db.add_all(
            [
                TrackCollection(
                    id=UUID(int=8301),
                    location_id=trail,
                    source_id="1",
                    name="Trail",
                ),
                TrackCollection(
                    id=UUID(int=8302),
                    hike_id=UUID(first["id"]),
                    source_id="1",
                    name="Custom",
                ),
                TrackCollection(
                    id=UUID(int=8303),
                    hike_id=UUID(second["id"]),
                    source_id="1",
                    name="Other",
                ),
            ]
        )

    query = {"location_id": str(trail), "hike_id": first["id"], "limit": 1}
    response = editor_client.get("/api/track-collections", params=query)
    assert response.status_code == 200, response.text
    assert response.json()["total"] == 2 and len(response.json()["items"]) == 1
    other = editor_client.get("/api/track-collections", params={**query, "offset": 1}).json()
    assert {response.json()["items"][0]["name"], other["items"][0]["name"]} == {"Custom", "Trail"}
    assert editor_client.get("/api/track-collections").json()["total"] == 3
    local = editor_client.get("/api/track-collections", params={"location_id": str(trail)}).json()
    assert local["total"] == 1 and local["items"][0]["name"] == "Trail"
    assert (
        editor_client.get("/api/track-collections", params={"hike_id": first["id"]}).json()["total"]
        == 1
    )
    editor_client.headers.pop("Authorization")
    assert editor_client.get("/api/track-collections", params=query).status_code == 401


def test_stopping_point_round_trip_clear_and_validation(editor_client: TestClient) -> None:
    from uuid import uuid4

    from tests.test_kv55_domain import file, location

    place = location(editor_client)
    selected = editor_client.post(
        "/api/track-collections",
        json={"location_id": place, "orientation": "preserve", "file": file()},
    ).json()
    stage = selected["stages"][0]["id"]
    created = editor_client.post(
        "/api/hike-imports",
        json={
            "request_id": str(uuid4()),
            "location_id": place,
            "status": "aborted",
            "template": {"mode": "existing", "template_id": selected["id"], "direction": "forward"},
        },
    )
    assert created.is_success, created.text
    path = f"/api/hikes/{created.json()['id']}"
    context = {"published": False, "status": "aborted"}
    assert editor_client.get(path).json()["stop_stage"] == stage
    stop = {"stop_latitude": 59.005, "stop_longitude": 15, "stop_stage": stage}
    saved = editor_client.patch(
        path,
        json={
            "context": context,
            "changes": [
                {"path": [key], "before": None, "value": stop[key]}
                for key in ("stop_latitude", "stop_longitude")
            ],
        },
    )
    assert saved.is_success, saved.text
    assert editor_client.get(path).json()["stop_stage"] == stage
    for field, invalid in (
        ("stop_latitude", 91),
        ("stop_longitude", None),
        ("stop_stage", str(uuid4())),
    ):
        response = editor_client.patch(
            path,
            json={
                "context": context,
                "changes": [{"path": [field], "before": stop[field], "value": invalid}],
            },
        )
        assert response.status_code == 422, response.text

    cleared = editor_client.patch(
        path,
        json={
            "context": context,
            "changes": [
                {"path": [key], "before": value, "value": None} for key, value in stop.items()
            ],
        },
    )
    assert cleared.is_success, cleared.text
    assert all(cleared.json()[key] is None for key in stop)


def test_named_route_details_round_trip(editor_client: TestClient) -> None:
    payload = _planned_payload(
        named_route_name="Treparksmötet",
        named_route_url="https://example.com/treparksmotet",
    )
    response = editor_client.post("/_test/published-hikes", json=payload)
    assert response.status_code == 201, response.text
    hike_id = response.json()["id"]
    assert editor_client.post(f"/api/hike-imports/{hike_id}/unpublish").is_success
    saved = editor_client.get(f"/api/hikes/{hike_id}").json()
    assert saved["named_route_name"] == "Treparksmötet"
    assert saved["named_route_url"] == "https://example.com/treparksmotet"
    for invalid in ["javascript:alert(1)", "not-a-url", "ftp://example.com/route"]:
        rejected = editor_client.put(
            f"/api/hikes/{hike_id}", json={**payload, "named_route_url": invalid}
        )
        assert rejected.status_code == 422

    updated = editor_client.put(
        f"/api/hikes/{hike_id}",
        json={**payload, "named_route_name": "Another route", "named_route_url": None},
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["named_route_name"] == "Another route"
    assert updated.json()["named_route_url"] is None


def test_trail_disables_named_route_writes_and_retains_existing_values(
    postgres_editor_client: TestClient,
) -> None:
    client = postgres_editor_client

    def location(kind: str) -> str:
        response = client.post(
            "/api/locations",
            json={"kind": kind, "source": {"name": kind}, "country_codes": ["SE"]},
        )
        assert response.is_success, response.text

        return str(response.json()["id"])

    trail, area = location("trail"), location("area")
    hike = client.post(
        "/_test/published-hikes",
        json=_planned_payload(
            named_route_name="Loop",
            named_route_url="https://example.com/loop",
            location_id=area,
        ),
    )
    assert hike.is_success, hike.text
    assert client.post(f"/api/hike-imports/{hike.json()['id']}/unpublish").is_success
    endpoint = f"/api/hikes/{hike.json()['id']}"

    def patch(*edits: tuple[str, str | None, str | None]) -> Response:
        return client.patch(
            endpoint,
            json={
                "context": {"published": False, "status": "planned"},
                "changes": [
                    {"path": [key], "before": old, "value": new} for key, old, new in edits
                ],
            },
        )

    assert (
        patch(("location_id", area, trail), ("named_route_name", "Loop", "New")).status_code == 422
    )
    assert client.get(endpoint).json()["location"]["id"] == area
    linked = patch(("location_id", area, trail))
    assert linked.is_success, linked.text
    assert linked.json()["named_route_name"] == "Loop"
    assert linked.json()["named_route_url"] == "https://example.com/loop"
    assert patch(("named_route_url", "https://example.com/loop", None)).status_code == 422
    retained = client.put(endpoint, json=_planned_payload(location_id=trail))
    assert retained.is_success, retained.text
    assert retained.json()["named_route_name"] == "Loop"
    restored = patch(("location_id", trail, None), ("named_route_name", "Loop", "New"))
    assert restored.is_success, restored.text
    assert restored.json()["named_route_name"] == "New"


def test_shelter_location_options_and_hike_overnights(editor_client: TestClient) -> None:
    kinds = ["shelter", "wilderness_hut", "rental_wilderness_hut"]
    overnights = [
        {"accommodation_type": kind, "night_count": count}
        for count, kind in enumerate(kinds, start=1)
    ]
    location = editor_client.post(
        "/api/locations",
        json={
            "kind": "area",
            "source": {"name": "Shelters and huts"},
            "country_codes": ["SE"],
            "overnight_options_status": "known",
            "overnight_options": kinds,
        },
    )
    assert location.status_code == 201, location.text
    assert sorted(location.json()["overnight_options"]) == sorted(kinds)
    hike = editor_client.post(
        "/_test/published-hikes", json=_planned_payload(location_id=location.json()["id"])
    )
    assert hike.status_code == 201, hike.text
    path = f"/api/hikes/{hike.json()['id']}"
    day = 20
    for night in overnights:
        count = night["night_count"]
        assert isinstance(count, int)
        result = editor_client.post(
            f"{path}/overnight-stays",
            json={
                "accommodation_type": night["accommodation_type"],
                "latitude": 59,
                "longitude": 15,
                "overnight_dates": [f"2026-11-{value}" for value in range(day, day + count)],
            },
        )
        assert result.status_code == 201, result.text
        day += count

    saved = editor_client.get(path).json()
    assert sorted(saved["overnights"], key=lambda item: item["night_count"]) == overnights
    assert sorted(saved["location"]["overnight_options"]) == sorted(kinds)


def test_achievement_listing_uses_hike_order_before_pagination(editor_client: TestClient) -> None:
    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    created = []
    for order in [9, 1]:
        response = editor_client.post(
            "/api/achievements",
            json={
                "hike_id": hike["id"],
                "icon": "tent",
                "sort_order": order,
                "source": {"title": f"Order {order}"},
                "translation_changes": _localized_changes("achievement", title=f"Order {order}"),
            },
        )
        assert response.status_code == 201, response.text
        created.append(response.json())

    first = editor_client.get(
        "/api/achievements", params={"hike_id": hike["id"], "limit": 1}
    ).json()
    second = editor_client.get(
        "/api/achievements", params={"hike_id": hike["id"], "limit": 1, "offset": 1}
    ).json()
    assert first["total"] == second["total"] == 2
    assert first["items"][0]["id"] == created[1]["id"]
    assert second["items"][0]["id"] == created[0]["id"]


def test_optional_achievement_translation_readiness_checks_all_records(
    editor_client: TestClient,
) -> None:
    hike_id = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()["id"]
    with _db_session(editor_client) as db, db.begin():
        record = db.get_one(Hike, UUID(hike_id))
        record.published = False
    readiness = f"/api/hikes/{hike_id}/achievements/translations-missing"
    assert editor_client.get(readiness).json() is False
    for order, description in enumerate((None, "Reached the summit")):
        response = editor_client.post(
            "/api/achievements",
            json={
                "hike_id": hike_id,
                "icon": "tent",
                "sort_order": order,
                "source": {"title": f"Milestone {order}", "description": description},
                "translation_changes": _localized_changes(
                    "achievement", title=f"Milestone {order}"
                ),
            },
        )
        assert response.status_code == 201, response.text
        if description is None:
            assert editor_client.get(readiness).json() is False

    assert editor_client.get(readiness).json() is True
    achievement = response.json()["id"]
    assert _save_translation(
        editor_client, "achievement", "description", achievement, "sv", "Nådde toppen"
    ).is_success
    assert editor_client.get(readiness).json() is True
    with app.state.testing_session_local.begin() as db:
        db.get_one(Language, "en").enabled = False

    assert editor_client.get(readiness).json() is True
    units = editor_client.get(
        f"/api/translations/fields/achievement/description/{achievement}"
    ).json()
    assert {unit["locale"]: unit["locale_enabled"] for unit in units} == {"en": False, "sv": True}
    with app.state.testing_session_local.begin() as db:
        db.get_one(Language, "en").enabled = True

    assert _save_translation(
        editor_client, "achievement", "description", achievement, "en", "Reached the summit"
    ).is_success
    assert editor_client.get(readiness).json() is False
    editor_client.headers.pop("Authorization")
    assert editor_client.get(readiness).status_code == 401


def test_hike_create_does_not_queue_translations_and_returns_typed_cards(
    editor_client: TestClient,
) -> None:
    response = editor_client.post("/_test/published-hikes", json=_planned_payload())
    assert response.status_code == 201
    hike = response.json()
    assert hike["duration_days"] == 14
    assert hike["translation"]["slug"] == "hike-through-the-highlands"
    assert hike["cards"] == [{"type": "route", "url": "https://example.com/route.gpx"}]
    assert _get_jobs(editor_client) == []


def test_discovery_is_public_bounded_and_uses_only_existing_translations(
    editor_client: TestClient,
) -> None:
    first = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    second = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    assert _save_translation(
        editor_client, "hike", "title", first["id"], "sv", "Min första vandring"
    ).is_success
    editor_client.headers.pop("Authorization")

    response = editor_client.get("/api/discovery/hikes", params={"limit": 1})
    assert response.status_code == 200
    assert response.headers["x-robots-tag"] == "noindex"
    page = response.json()
    assert page["total"] == 2
    assert len(page["items"]) == 1
    following = editor_client.get("/api/discovery/hikes", params={"limit": 1, "offset": 1}).json()
    items = {item["id"]: item for item in page["items"] + following["items"]}
    assert set(items) == {first["id"], second["id"]}
    assert {item["locale"] for item in items[first["id"]]["translations"]} == {"cs", "en", "sv"}
    assert {item["locale"] for item in items[second["id"]]["translations"]} == {"cs", "en", "sv"}
    assert set(items[first["id"]]) == {"id", "translations"}
    detail = editor_client.get(f"/api/hikes/{first['id']}").json()
    assert detail["available_translations"] == items[first["id"]]["translations"]
    assert editor_client.get("/api/discovery/hikes", params={"offset": 2}).json()["items"] == []
    for query in [{"limit": 0}, {"limit": 101}, {"offset": -1}]:
        assert editor_client.get("/api/discovery/hikes", params=query).status_code == 422


def test_published_area_and_tag_edits_keep_public_discoveries_available(
    editor_client: TestClient, reader_client: TestClient
) -> None:
    from knut_vandrar_backend.models.tag import LocationTag, Tag, TagTranslation

    created = editor_client.post(
        "/api/locations", json={"kind": "area", "source": {"name": "Les"}, "country_codes": ["SE"]}
    )
    assert created.is_success, created.text
    area_id = created.json()["id"]
    area = f"/api/locations/{area_id}"
    _complete_location(editor_client, area)
    assert editor_client.post(area + "/publication", json={"published": True}).is_success
    with _db_session(editor_client) as db:
        hike = Hike(
            location_id=UUID(area_id),
            status=HikeStatus.ONGOING,
            published=True,
            provisional=True,
            actual_start_at=datetime(2026, 9, 1, tzinfo=UTC),
        )
        tag = Tag(name_key="wooded", icon="tag", position=100)
        db.add_all([hike, tag])
        db.flush()
        hike_id, tag_id = hike.id, tag.id
        for locale in ("cs", "en", "sv"):
            db.add(
                HikeTranslation(
                    hike_id=hike_id,
                    locale_code=locale,
                    title="Hike",
                    slug="hike",
                    summary_markdown="Discovered hike",
                )
            )
            db.add(TagTranslation(tag_id=tag_id, locale_code=locale, name="Wooded"))
        db.add(LocationTag(location_id=UUID(area_id), tag_id=tag_id))
        db.commit()

    route = f"/api/hikes/{hike_id}"
    assert reader_client.get(route).is_success
    incomplete = editor_client.patch(
        area,
        json={"changes": [{"path": ["source", "season_note"], "before": None, "value": "Léto"}]},
    )
    assert incomplete.status_code == 422, incomplete.text
    assert {issue["loc"][-1] for issue in incomplete.json()["detail"]} == {"location.season_note"}
    for kind, field, owner in (("tag", "name", str(tag_id)), ("location", "name", area_id)):
        cleared = _save_translation(editor_client, kind, field, owner, "sv", None, confirm=True)
        assert cleared.status_code == 422, cleared.text
        assert cleared.json()["detail"][0]["loc"] == [
            "translation_blockers",
            "sv",
            f"{kind}.{field}",
        ]
    assert reader_client.get(route).is_success
    assert editor_client.get(area, params={"locale": "cs"}).json()["season_note"] is None

    unit = next(
        item
        for item in editor_client.get(f"/api/translations/fields/tag/name/{tag_id}").json()
        if item["locale"] == "sv"
    )
    change = {
        key: unit[key]
        for key in ("locale", "source_revision", "source_fingerprint", "target_revision")
    }
    change.update(field_type="tag.name", text=None, confirm_protected_removal=True)
    inline = editor_client.patch(
        f"/api/admin/tags/{tag_id}", json={"changes": [], "translation_changes": [change]}
    )
    assert inline.status_code == 422, inline.text
    grouped = editor_client.post(
        "/api/admin/tags/groups",
        json={"name": "Terrain", "members": [{"id": str(tag_id), "translation_changes": [change]}]},
    )
    assert grouped.status_code == 422, grouped.text
    assert grouped.json()["detail"][0]["loc"] == ["translation_blockers", "sv", "tag.name"]
    assert reader_client.get(route).is_success

    assert editor_client.post(area + "/publication", json={"published": False}).status_code == 409
    draft = editor_client.post(
        "/api/locations",
        json={"kind": "trail", "source": {"name": "Trail"}, "country_codes": ["SE"]},
    ).json()
    rejected = editor_client.patch(
        route,
        json={
            "context": {"published": True, "status": "ongoing"},
            "changes": [{"path": ["location_id"], "before": area_id, "value": draft["id"]}],
        },
    )
    assert rejected.status_code == 422, rejected.text
    assert reader_client.get(route).json()["location"]["id"] == area_id
    incomplete_hike = editor_client.patch(
        route,
        json={
            "context": {"published": True, "status": "ongoing"},
            "changes": [{"path": ["source", "tagline"], "before": None, "value": "Jen česky"}],
        },
    )
    assert incomplete_hike.status_code == 422, incomplete_hike.text
    assert reader_client.get(route).json()["translation"]["tagline"] is None


@pytest.mark.parametrize("locale", ["en", "sv"])
def test_hike_neighbors_follow_localized_listing_order_without_wrapping(
    editor_client: TestClient, locale: str
) -> None:
    earlier = datetime(2026, 5, 1, tzinfo=UTC)
    later = datetime(2026, 6, 1, tzinfo=UTC)
    with _db_session(editor_client) as db:
        for index, (planned, actual) in enumerate(
            [
                (later, earlier),
                (earlier, later),
                (later, None),
                (earlier, None),
                (None, None),
                (None, None),
            ],
            start=1,
        ):
            hike = Hike(id=UUID(int=index), planned_start_at=planned, actual_start_at=actual)
            db.add(hike)
            db.flush()
            for language in ["en", "sv"]:
                if language == "sv" and index == 3:
                    continue

                db.add(
                    HikeTranslation(
                        hike_id=hike.id,
                        locale_code=language,
                        title=f"{language} hike {index}",
                        summary_markdown="Summary",
                        slug=f"{language}-hike-{index}",
                    )
                )

        db.commit()

    if locale == "en":
        ordered = [2, 3, 1, 4, 5, 6]
    else:
        ordered = [2, 1, 4, 5, 6]

    for position, index in enumerate(ordered):
        response = editor_client.get(f"/api/hikes/{UUID(int=index)}/neighbors/{locale}")
        assert response.status_code == 200
        data = response.json()
        for name, offset in [("previous", -1), ("next", 1)]:
            neighbor_position = position + offset
            if 0 <= neighbor_position < len(ordered):
                neighbor_id = ordered[neighbor_position]
                assert data[name] == {
                    "id": str(UUID(int=neighbor_id)),
                    "title": f"{locale} hike {neighbor_id}",
                    "slug": f"{locale}-hike-{neighbor_id}",
                }
            else:
                assert data[name] is None

    assert editor_client.get(f"/api/hikes/{UUID(int=999)}/neighbors/{locale}").status_code == 404
    if locale == "sv":
        assert editor_client.get(f"/api/hikes/{UUID(int=3)}/neighbors/sv").status_code == 404


@pytest.mark.parametrize("card_type", ["route", "youtube_video", "gpx_collection"])
def test_duplicate_card_types_are_rejected_without_changing_saved_cards(
    editor_client: TestClient, card_type: str
) -> None:
    urls = {
        "route": "https://example.com/route",
        "youtube_video": "https://youtu.be/abcdefghijk",
        "gpx_collection": "https://www.plotaroute.com/routecollection/18991",
    }
    card: dict[str, str] = {"type": card_type, "url": urls[card_type]}
    duplicate = {**card, "url": urls[card_type] + "?second=true"}
    invalid = _planned_payload(cards=[card, duplicate])
    created = editor_client.post("/_test/published-hikes", json=invalid)
    assert created.status_code == 422
    assert any(
        error["loc"] == ["body", "cards"] and card_type in error["msg"]
        for error in created.json()["detail"]
    )
    assert editor_client.get("/api/hikes").json()["total"] == 0

    valid = editor_client.post("/_test/published-hikes", json=_planned_payload(cards=[card]))
    assert valid.status_code == 201, valid.text
    hike = valid.json()
    updated = editor_client.put(f"/api/hikes/{hike['id']}", json=invalid)
    assert updated.status_code == 422
    assert editor_client.get(f"/api/hikes/{hike['id']}").json()["cards"] == hike["cards"]


def test_database_rejects_duplicate_types_only_within_the_same_hike(
    editor_client: TestClient,
) -> None:
    from sqlalchemy.exc import IntegrityError

    from knut_vandrar_backend.models.hike import HikeInfoCard

    first = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    second = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    assert first["id"] != second["id"]
    factory = cast(sessionmaker[Session], app.state.testing_session_local)
    with factory() as db, pytest.raises(IntegrityError), db.begin():
        db.add(
            HikeInfoCard(
                hike_id=UUID(first["id"]),
                type="route",
                data={"type": "route", "url": "https://example.com/another-route"},
            )
        )
        db.flush()


@pytest.mark.usefixtures("mapshare_ready")
@pytest.mark.parametrize("status", ["planned", "ongoing", "completed"])
def test_public_hike_omits_mapshare_credentials_and_live_card(
    reader_client: TestClient, editor_client: TestClient, status: str
) -> None:
    fake_password = "synthetic-hike-privacy-value"
    assert editor_client.put("/api/settings/mapshare", json={"password": fake_password}).is_success
    actual_start = None
    actual_end = None
    if status != "planned":
        actual_start = "2026-09-17T08:00:00Z"
    if status == "completed":
        actual_end = "2026-09-18T08:00:00Z"

    created = editor_client.post(
        "/_test/published-hikes",
        json=_planned_payload(
            status=status,
            actual_start_at=actual_start,
            actual_end_at=actual_end,
        ),
    )
    assert created.status_code == 201, created.text
    slug = created.json()["translation"]["slug"]
    response = reader_client.get(f"/api/hikes/en/{slug}")
    assert response.status_code == 200, response.text
    assert not {"live_tracking", "mapshare_password", "mapshare_url"} & response.json().keys()
    assert all(card["type"] != "live_position" for card in response.json()["cards"])
    assert fake_password not in response.text and "share.garmin.com" not in response.text


@pytest.mark.usefixtures("mapshare_ready")
def test_ongoing_hike_link_requires_exactly_one_ongoing_hike(
    reader_client: TestClient, editor_client: TestClient
) -> None:
    path = "/api/hikes/ongoing?locale=en"
    assert editor_client.get(path).json() is None
    first = editor_client.post(
        "/_test/published-hikes",
        json=_planned_payload(status="ongoing", actual_start_at="2026-09-17T08:00:00Z"),
    )
    assert first.status_code == 201, first.text
    assert editor_client.get(path).json() == {
        "id": first.json()["id"],
        "locale": "en",
        "slug": first.json()["translation"]["slug"],
        "awaiting_departure": True,
    }
    public = reader_client.get(f"{path}&include_announcement=true")
    assert public.json()["announcement"] == {
        "title": first.json()["translation"]["title"],
        "geographic_label": first.json()["translation"]["geographic_label"],
        "cover_sources": None,
        "private_cover": False,
    }
    second = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()["id"]
    blocked = editor_client.post(f"/api/admin/field/{second}/start")
    assert blocked.status_code == 409, blocked.text
    assert editor_client.get(path).json()["id"] == first.json()["id"]


def test_public_detail_preserves_empty_editor_fields_after_an_editor_read(
    reader_client: TestClient, editor_client: TestClient
) -> None:
    created = editor_client.post("/_test/published-hikes", json=_planned_payload())
    assert created.is_success, created.text
    hike = created.json()
    path = f"/api/hikes/{hike['id']}"

    editorial = editor_client.get(path).json()
    assert editorial["initial_status"] is not None
    assert editorial["automation"]

    expected: dict[str, object] = {
        "initial_status": None,
        "automation": {},
        "automation_conflicts": [],
        "tracking_start_at": None,
        "tracking_end_at": None,
        "overnights_applicable": None,
        "publication_blockers": [],
    }
    for url in (path, f"/api/hikes/en/{hike['translation']['slug']}?include_page_content=true"):
        response = reader_client.get(url)
        assert response.is_success, response.text
        public = response.json()

        assert {field: public[field] for field in expected} == expected
        assert public["publication_revision"] == editorial["publication_revision"]
        assert public["translation"] == editorial["translation"]
