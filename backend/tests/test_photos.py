"""Photo delivery, upload limits, metadata, and image normalization."""

import hashlib
import json
from dataclasses import replace
from io import BytesIO
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from PIL import Image, ImageOps
from sqlalchemy import select

from knut_vandrar_backend.api import photos as photos_api
from knut_vandrar_backend.api.hike_visibility import PUBLIC_MEDIA_CACHE
from knut_vandrar_backend.main import app
from knut_vandrar_backend.media import backfill_gallery, endpoint
from knut_vandrar_backend.media.encoding import MAX_PHOTO_EDGE, MAX_PHOTO_PIXELS, ImageEncodingError
from knut_vandrar_backend.media.storage import file_key, media_path
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.photo import PhotoDerivative
from knut_vandrar_backend.models.translation import TranslationJob
from knut_vandrar_backend.settings import settings
from tests.helpers import (
    _db_session,
    _planned_payload,
    _png_image,
    _save_translation,
    _select_uploaded_cover,
)


def test_gallery_upload_delivery_order_and_private_original(editor_client: TestClient) -> None:
    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    content = _png_image((3000, 1500))
    uploaded = editor_client.post(f"/api/hikes/{hike['id']}/photos", content=content)
    assert uploaded.status_code == 201, uploaded.text
    photo = uploaded.json()
    assert (photo["width"], photo["height"]) == (2560, 1280)
    assert [source["width"] for source in photo["sources"]] == [640, 960, 1600, 2560]
    for source in photo["sources"]:
        with Image.open(BytesIO(editor_client.get(source["url"]).content)) as image:
            assert image.size == (source["width"], source["width"] // 2)
    for key, size in (("thumbnail_url", (640, 320)), ("image_url", (2560, 1280))):
        response = editor_client.get(photo[key])
        assert response.headers["content-type"] == "image/webp"
        assert response.headers["cache-control"] == "private, no-store"
        with Image.open(BytesIO(response.content)) as image:
            assert image.size == size
            assert not image.getexif()
    original = f"/api/photos/{photo['id']}/original"
    assert editor_client.get(original).content == content
    token = editor_client.headers.pop("Authorization")
    assert editor_client.get(original).status_code == 401
    public = editor_client.get(photo["thumbnail_url"])
    assert public.status_code == 200
    assert public.headers["cache-control"] == PUBLIC_MEDIA_CACHE
    assert editor_client.post(f"/api/hikes/{hike['id']}/photos", content=content).status_code == 401
    editor_client.headers["Authorization"] = token
    other = editor_client.post(f"/api/hikes/{hike['id']}/photos", content=content).json()
    order_url = f"/api/hikes/{hike['id']}/photos/order"
    assert editor_client.put(order_url, json={"ids": [other["id"], photo["id"]]}).status_code == 204
    assert editor_client.put(order_url, json={"ids": [photo["id"], photo["id"]]}).status_code == 422
    assert (
        editor_client.put(
            order_url,
            json={"expected": [photo["id"], other["id"]], "ids": [photo["id"], other["id"]]},
        ).status_code
        == 412
    )
    page = editor_client.get(f"/api/hikes/{hike['id']}/photos?limit=1").json()
    assert page["total"] == 2 and page["items"][0]["id"] == other["id"]
    assert (
        editor_client.get(f"/api/hikes/{hike['id']}/photos?limit=1&offset=1").json()["items"][0][
            "id"
        ]
        == photo["id"]
    )
    detail = f"/api/hikes/en/{hike['translation']['slug']}"
    token = editor_client.headers.pop("Authorization")
    assert editor_client.get(detail).json()["page_content"] is None
    page_content = editor_client.get(detail, params={"include_page_content": True}).json()[
        "page_content"
    ]
    assert page_content == {
        "gallery": editor_client.get(f"/api/hikes/{hike['id']}/photos").json(),
        "neighbors": editor_client.get(f"/api/hikes/{hike['id']}/neighbors/en").json(),
    }
    editor_client.headers["Authorization"] = token
    assert editor_client.delete(f"/api/photos/{photo['id']}").status_code == 204
    assert editor_client.get(photo["image_url"]).status_code == 404
    assert editor_client.delete(f"/api/hikes/{hike['id']}").status_code == 204


def test_featured_selection_is_metadata_only_and_independent_of_cover(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    path = f"/api/hikes/{hike['id']}/photos"
    content = _png_image((80, 60))
    ids = [editor_client.post(path, content=content).json()["id"] for _ in range(4)]
    another = editor_client.post(
        "/_test/published-hikes",
        json=_planned_payload(english={"title": "Another hike", "summary_markdown": "Summary"}),
    ).json()
    foreign_id = editor_client.post(f"/api/hikes/{another['id']}/photos", content=content).json()[
        "id"
    ]
    assert (
        editor_client.put(f"{path}/cover", json={"photo_id": ids[1], "expected": None}).status_code
        == 200
    )
    before = editor_client.get(path).json()
    assert before["featured_ids"] == []

    def reject_encoding(*_args: object, **_kwargs: object) -> None:
        pytest.fail("Featuring must not encode or publish image files")

    monkeypatch.setattr(photos_api, "process_photo", reject_encoding)
    monkeypatch.setattr(photos_api, "publish_bytes", reject_encoding)
    monkeypatch.setattr(photos_api, "optimize_cover_images", reject_encoding)

    def select_featured(selection: list[str], expected: list[str]) -> Response:
        return editor_client.put(f"{path}/featured", json={"ids": selection, "expected": expected})

    assert select_featured(ids, []).status_code == 422
    assert select_featured([ids[0], ids[0]], []).status_code == 422
    assert select_featured([foreign_id], []).status_code == 422
    assert select_featured(ids[:3], []).status_code == 200
    assert select_featured(ids[:3], []).status_code == 200  # Retry after a lost response.
    assert select_featured([ids[3]], []).status_code == 412
    featured = editor_client.get(f"{path}?limit=1&offset=1").json()
    assert featured["featured_ids"] == ids[:3]
    assert featured["items"][0] == {**before["items"][1], "featured": True}
    assert select_featured(ids[1:3], ids[:3]).status_code == 200
    assert editor_client.delete(f"/api/photos/{ids[2]}").status_code == 204
    saved = editor_client.get(path).json()
    assert saved["featured_ids"] == [ids[1]]
    assert [photo["id"] for photo in saved["items"]] == [ids[0], ids[1], ids[3]]
    assert select_featured([], [ids[1]]).status_code == 200
    assert editor_client.get(path).json()["featured_ids"] == []
    assert editor_client.delete(f"/api/photos/{ids[1]}").status_code == 412  # Still the cover.


def test_gallery_rejects_invalid_oversized_and_cross_hike_order(editor_client: TestClient) -> None:
    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    path = f"/api/hikes/{hike['id']}/photos"
    invalid = editor_client.post(path, content=b"not an image")
    assert invalid.status_code == 415
    assert invalid.json()["detail"] == "Invalid or corrupt image"
    assert (
        editor_client.post(path, content=b'<svg xmlns="http://www.w3.org/2000/svg"/>').status_code
        == 415
    )
    assert (
        editor_client.post(path, content=b"x", headers={"Content-Length": "25000001"}).status_code
        == 413
    )
    photo = editor_client.post(path, content=_png_image((20, 20))).json()
    other = editor_client.post(
        "/_test/published-hikes",
        json=_planned_payload(english={"title": "Another hike", "summary_markdown": "Summary"}),
    ).json()
    assert (
        editor_client.put(
            f"/api/hikes/{other['id']}/photos/order", json={"ids": [photo["id"]]}
        ).status_code
        == 422
    )


def test_gallery_accepts_heic_and_respects_orientation(editor_client: TestClient) -> None:
    from pillow_heif import register_heif_opener

    register_heif_opener()
    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    image = Image.new("RGB", (80, 40), "green")
    output = BytesIO()
    image.save(output, format="HEIF")
    response = editor_client.post(f"/api/hikes/{hike['id']}/photos", content=output.getvalue())
    assert response.status_code == 201, response.text
    assert response.json()["width"] == 80
    assert (
        editor_client.get(f"/api/photos/{response.json()['id']}/original").content
        == output.getvalue()
    )
    output = BytesIO()
    exif = Image.Exif()
    exif[274] = 6
    image.save(output, format="JPEG", exif=exif)
    response = editor_client.post(f"/api/hikes/{hike['id']}/photos", content=output.getvalue())
    assert response.status_code == 201, response.text
    assert (response.json()["width"], response.json()["height"]) == (40, 80)


@pytest.mark.parametrize("legacy", [False, True], ids=["bounded-upload", "legacy-upload"])
def test_gallery_backfill_reproduces_the_referenced_derivative(
    editor_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    legacy: bool,
    capsys: pytest.CaptureFixture[str],
) -> None:
    root = tmp_path / "media"
    monkeypatch.setattr(backfill_gallery, "SessionLocal", app.state.testing_session_local)
    monkeypatch.setattr(endpoint, "settings", replace(settings, media_root=root))
    hike_id = UUID(
        editor_client.post("/_test/published-hikes", json=_planned_payload()).json()["id"]
    )
    source = BytesIO()
    with Image.effect_noise((3400, 1300), 22) as image:
        orientation = image.getexif()
        orientation[274] = 6
        image.save(source, "JPEG", exif=orientation)
    content = source.getvalue()
    uploaded = editor_client.post(f"/api/hikes/{hike_id}/photos", content=content)
    assert uploaded.status_code == 201, uploaded.text
    photo_id = UUID(uploaded.json()["id"])
    with app.state.testing_session_local.begin() as db:
        row = db.get_one(PhotoDerivative, (photo_id, "gallery-960"))
        path = media_path(root, file_key(row.sha256))
        expected = path.read_bytes()
        if legacy:
            output = BytesIO()
            with (
                Image.open(BytesIO(content)) as original,
                ImageOps.exif_transpose(original) as image,
            ):
                image.thumbnail((960, 960), Image.Resampling.LANCZOS)
                with image.convert("RGB") as variant:
                    variant.info.clear()
                    variant.save(output, "WEBP", quality=82, method=6, lossless=False)
            assert output.getvalue() != expected
            expected = output.getvalue()
            row.sha256 = hashlib.sha256(expected).hexdigest()
            path = media_path(root, file_key(row.sha256))
        else:
            path.unlink()
    endpoint.serve("backfill-gallery", "local", [])
    assert json.loads(capsys.readouterr().out) == {"checked": 1, "derivatives": 1, "failed": 0}
    assert path.read_bytes() == expected


def test_gallery_checks_stream_size_without_content_length() -> None:
    import asyncio

    from fastapi import HTTPException
    from starlette.requests import Request as StarletteRequest

    from knut_vandrar_backend.api.image_uploads import read_image_body

    async def receive() -> dict[str, object]:
        return {"type": "http.request", "body": b"12345", "more_body": False}

    request = StarletteRequest({"type": "http", "headers": []}, receive)
    with pytest.raises(HTTPException) as error:
        asyncio.run(read_image_body(request, max_bytes=4))
    assert error.value.status_code == 413


def test_webp_panorama_keeps_original_and_generates_gallery_and_cover_variants(
    editor_client: TestClient,
) -> None:
    hike_id = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()["id"]
    output = BytesIO()
    with Image.new("RGB", (12000, 4000), "darkgreen") as image:
        image.paste("darkblue", (0, 0, 12000, 1500))
        image.save(output, "WEBP")
    content = output.getvalue()
    response = editor_client.post(f"/api/hikes/{hike_id}/photos", content=content)
    assert response.status_code == 201, response.text
    photo = response.json()
    assert editor_client.get(f"/api/photos/{photo['id']}/original").content == content
    for source in photo["sources"]:
        with Image.open(BytesIO(editor_client.get(source["url"]).content)) as derivative:
            assert derivative.size == (source["width"], round(source["width"] / 3))
    selected = editor_client.put(
        f"/api/hikes/{hike_id}/photos/cover", json={"photo_id": photo["id"], "expected": None}
    )
    assert selected.status_code == 200, selected.text
    sources = editor_client.get(f"/api/hikes/{hike_id}").json()["cover_sources"]
    assert sources["responsive"] == {
        "640": sources["thumbnail"],
        "960": sources["card"],
        "1600": sources["mobile"],
        "2560": sources["desktop"],
    }
    assert (
        editor_client.get(sources["thumbnail"]).content
        == editor_client.get(photo["thumbnail_url"]).content
    )
    for variant, width in (
        ("full", 3840),
        ("desktop", 2560),
        ("wide", 3840),
        ("mobile", 1600),
        ("card", 960),
    ):
        with Image.open(BytesIO(editor_client.get(sources[variant]).content)) as derivative:
            assert derivative.size == (width, round(width / 3))
            assert derivative.format == ("AVIF" if variant == "wide" else "WEBP")


@pytest.mark.parametrize(
    ("width", "height"),
    [(10_000, MAX_PHOTO_PIXELS // 10_000 + 1), (MAX_PHOTO_EDGE + 1, 10), (50_000, 50_000)],
    ids=["pixel-limit", "edge-limit", "pillow-bomb-limit"],
)
def test_gallery_rejects_oversized_raster_dimensions(
    editor_client: TestClient, width: int, height: int
) -> None:
    import struct
    import zlib

    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    image = bytearray(_png_image((1, 1)))
    image[16:24] = struct.pack(">II", width, height)
    image[29:33] = struct.pack(">I", zlib.crc32(image[12:29]))
    response = editor_client.post(f"/api/hikes/{hike['id']}/photos", content=bytes(image))
    assert response.status_code == 413
    assert "64 megapixels" in response.json()["detail"]


def test_gallery_rejects_oversized_webp_canvas_before_decode(editor_client: TestClient) -> None:
    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    # A VP8X canvas header alone suffices to check the limit before Pillow opens it.
    webp = (
        b"RIFF\x16\x00\x00\x00WEBPVP8X\x0a\x00\x00\x00\x00\x00\x00\x00"
        + (16383 - 1).to_bytes(3, "little")
        + (5000 - 1).to_bytes(3, "little")
    )
    response = editor_client.post(f"/api/hikes/{hike['id']}/photos", content=webp)
    assert response.status_code == 413
    assert "64 megapixels" in response.json()["detail"]


@pytest.mark.parametrize(
    "size", [6_000_000, 25_000_000], ids=["six-megabyte-image", "exactly-25-megabyte-limit"]
)
def test_gallery_accepts_up_to_25_mb(editor_client: TestClient, size: int) -> None:
    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    image = _png_image((20, 20))
    # Valid PNG with trailing padding exercises the byte limit without huge dimensions.
    response = editor_client.post(
        f"/api/hikes/{hike['id']}/photos",
        content=image + bytes(size - len(image)),
        headers={"Content-Type": "application/octet-stream"},
    )
    assert response.status_code == 201, response.text


def test_gallery_rejects_over_25_mb(editor_client: TestClient) -> None:
    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    response = editor_client.post(
        f"/api/hikes/{hike['id']}/photos",
        content=b"x",
        headers={"Content-Length": "25000001"},
    )
    assert response.status_code == 413


@pytest.mark.parametrize("destination", ["cover", "gallery"])
def test_multi_picture_jpeg_uses_primary_still(editor_client: TestClient, destination: str) -> None:
    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    output = BytesIO()
    Image.new("RGB", (80, 60), "green").save(
        output,
        format="MPO",
        save_all=True,
        append_images=[Image.new("L", (40, 30), 128)],
    )
    content = output.getvalue()
    with Image.open(BytesIO(content)) as source:
        assert source.format == "MPO" and getattr(source, "is_animated", False)
    if destination == "cover":
        image_url = _select_uploaded_cover(editor_client, hike["id"], content)["cover_image_url"]
    else:
        response = editor_client.post(f"/api/hikes/{hike['id']}/photos", content=content)
        assert response.status_code == 201, response.text
        image_url = response.json()["image_url"]
        original = editor_client.get(f"/api/photos/{response.json()['id']}/original")
        assert original.headers["content-type"] == "image/jpeg"
        assert original.content == content
    with Image.open(BytesIO(editor_client.get(image_url).content)) as optimized:
        assert optimized.size == (80, 60)
        pixel = optimized.getpixel((40, 30))
        assert isinstance(pixel, tuple)
        assert pixel[1] > pixel[0] + 50  # Primary green image, not grayscale auxiliary.
        assert not getattr(optimized, "is_animated", False)


@pytest.mark.parametrize("format_name", ["GIF", "PNG", "WEBP"])
def test_animated_uploads_are_still_rejected(editor_client: TestClient, format_name: str) -> None:
    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    output = BytesIO()
    Image.new("RGB", (20, 20), "green").save(
        output,
        format=format_name,
        save_all=True,
        append_images=[Image.new("RGB", (20, 20), "red")],
        duration=100,
        loop=0,
    )
    response = editor_client.post(f"/api/hikes/{hike['id']}/photos", content=output.getvalue())
    assert response.status_code == 415
    assert response.json()["detail"] == "Please upload a static image"


def test_photo_manual_edit_preserves_other_text_and_never_queues(editor_client: TestClient) -> None:
    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    photo = editor_client.post(
        f"/api/hikes/{hike['id']}/photos", content=_png_image((20, 20))
    ).json()
    path = f"/api/photos/{photo['id']}"
    editor_client.put(path, json={"english": {"alt": "Forest", "caption": "First night"}})
    assert _save_translation(editor_client, "photo", "alt", photo["id"], "sv", "Skog").is_success
    assert _save_translation(
        editor_client, "photo", "caption", photo["id"], "sv", "Första natten"
    ).is_success
    saved = _save_translation(editor_client, "photo", "caption", photo["id"], "sv", "Andra natten")
    assert saved.is_success and saved.json()["protected"] and saved.json()["approved"]
    swedish = editor_client.get(path + "?locale=sv").json()
    assert swedish["alt"] == "Skog" and swedish["caption"] == "Andra natten"
    assert editor_client.get(path).json()["caption"] == "First night"
    assert editor_client.get(path + "?locale=cs").json()["translation"]["locale"] == "en"
    with app.state.testing_session_local() as db:
        assert not db.scalars(select(TranslationJob)).all()


def test_optional_photo_translation_readiness_is_independent_of_gallery_pagination(
    editor_client: TestClient,
) -> None:
    hike_id = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()["id"]
    gallery = f"/api/hikes/{hike_id}/photos"
    readiness = f"{gallery}/optional-translations-missing"
    first = editor_client.post(gallery, content=_png_image((20, 20))).json()["id"]
    second = editor_client.post(gallery, content=_png_image((30, 20))).json()["id"]
    assert editor_client.get(readiness).json() is False
    assert editor_client.get(f"{gallery}?limit=1").json()["items"][0]["id"] == first
    assert editor_client.put(
        f"/api/photos/{second}", json={"english": {"caption": "Forest"}}
    ).is_success
    assert editor_client.get(readiness).json() is True
    assert _save_translation(editor_client, "photo", "caption", second, "sv", "Skog").is_success
    assert editor_client.get(readiness).json() is True
    assert _save_translation(editor_client, "photo", "caption", second, "cs", "Les").is_success
    assert editor_client.get(readiness).json() is False
    editor_client.headers.pop("Authorization")
    assert editor_client.get(readiness).status_code == 401


def test_conditional_cover_and_draft_owner_preconditions(editor_client: TestClient) -> None:
    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    path = f"/api/hikes/{hike['id']}"
    content = _png_image((20, 20))
    first = editor_client.post(path + "/photos", content=content).json()["id"]
    second = editor_client.post(path + "/photos", content=_png_image((30, 20))).json()["id"]
    cover = path + "/photos/cover"
    assert (
        editor_client.put(
            cover + f"?draft_owner={hike['id']}",
            json={
                "photo_id": first,
                "expected": None,
            },
        ).status_code
        == 412
    )
    assert editor_client.put(cover, json={"photo_id": first, "expected": None}).is_success
    assert editor_client.put(cover, json={"photo_id": second, "expected": None}).status_code == 412
    assert editor_client.get(path).json()["cover_photo_id"] == first
    assert editor_client.put(cover, json={"photo_id": second, "expected": first}).is_success
    assert editor_client.put(cover, json={"photo_id": None, "expected": first}).status_code == 412
    assert editor_client.get(path).json()["cover_photo_id"] == second
    assert editor_client.put(cover, json={"photo_id": None, "expected": second}).is_success
    assert editor_client.get(path + "/cover-image").status_code == 404

    key = uuid4()
    photo_path = path + f"/photos?request_id={key}"
    assert (
        editor_client.post(photo_path + f"&draft_owner={hike['id']}", content=content).status_code
        == 412
    )
    first = editor_client.post(photo_path, content=content)
    assert first.status_code == 201
    assert editor_client.post(photo_path, content=content).json()["id"] == first.json()["id"]
    assert editor_client.get(path + "/photos").json()["total"] == 3


def test_translation_patch_rejects_stale_draft_owner_and_protects_manual_text(
    editor_client: TestClient,
) -> None:
    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    photo = editor_client.post(
        f"/api/hikes/{hike['id']}/photos", content=_png_image((20, 20))
    ).json()
    assert editor_client.put(
        f"/api/photos/{photo['id']}", json={"english": {"alt": "Forest"}}
    ).is_success
    assert (
        _save_translation(
            editor_client, "photo", "alt", photo["id"], "sv", "Skog", draft_owner=hike["id"]
        ).status_code
        == 412
    )
    saved = _save_translation(editor_client, "photo", "alt", photo["id"], "sv", "Skog")
    assert saved.is_success and saved.json()["approved"] and saved.json()["protected"]
    saved = _save_translation(editor_client, "photo", "alt", photo["id"], "sv", "Stig")
    assert saved.is_success and saved.json()["approved"] and saved.json()["protected"]
    with app.state.testing_session_local() as db:
        assert not db.scalars(select(TranslationJob)).all()


def test_upload_retry_after_failed_commit(
    editor_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from knut_vandrar_backend.api import photos

    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    path = f"/api/hikes/{hike['id']}/photos"
    content = _png_image((20, 20))
    upload_id = uuid4()
    upload = f"{path}?request_id={upload_id}"

    def fail(*_args: object) -> None:
        raise RuntimeError("Simulated metadata failure")

    with monkeypatch.context() as patch:
        patch.setattr(photos, "set_source", fail)
        with pytest.raises(RuntimeError, match="Simulated metadata failure"):
            editor_client.post(upload, content=content)
    assert editor_client.get(path).json()["total"] == 0
    saved = editor_client.post(upload, content=content)
    assert saved.status_code == 201
    assert editor_client.post(upload, content=content).json()["id"] == str(upload_id)
    assert editor_client.get(f"/api/photos/{upload_id}/original").content == content
    assert editor_client.get(path).json()["total"] == 1


@pytest.mark.parametrize("format_name, mime", [("AVIF", "image/avif"), ("HEIF", "image/heic")])
def test_original_format_round_trip(editor_client: TestClient, format_name: str, mime: str) -> None:
    from pillow_heif import register_heif_opener

    register_heif_opener()
    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    source = BytesIO()
    Image.new("RGB", (36, 24), "green").save(source, format=format_name)
    cover = _select_uploaded_cover(editor_client, hike["id"], source.getvalue())
    result = editor_client.get(f"/api/photos/{cover['cover_photo_id']}/original")
    assert result.content == source.getvalue()
    assert result.headers["content-type"] == mime


def test_failed_replacement_preserves_cover_and_delete_checks_consequence(
    editor_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from knut_vandrar_backend.api import photos

    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    path = f"/api/hikes/{hike['id']}"
    first = _select_uploaded_cover(editor_client, hike["id"], _png_image((48, 36)))[
        "cover_photo_id"
    ]
    second = editor_client.post(path + "/photos", content=_png_image((20, 25))).json()["id"]
    gallery = editor_client.get(path + "/photos").json()
    old_cover = editor_client.get(path + "/cover-image").content
    replacement = {"photo_id": second, "expected": first}

    def unreadable_original(_content: bytes) -> dict[str, bytes]:
        raise ImageEncodingError("Invalid or corrupt image")

    with monkeypatch.context() as patch:
        patch.setattr(photos, "optimize_cover_images", unreadable_original)
        invalid = editor_client.put(path + "/photos/cover", json=replacement)
        assert invalid.status_code == 422
        assert (
            invalid.json()["detail"]
            == "The original could not be decoded. Restore the original and retry."
        )
    assert editor_client.get(path + "/cover-image").content == old_cover

    def disk_full(_root: object, _content: object) -> str:
        raise OSError("disk full")

    with monkeypatch.context() as patch:
        patch.setattr(photos, "publish_bytes", disk_full)
        assert editor_client.put(path + "/photos/cover", json=replacement).status_code == 503
    assert editor_client.get(path + "/cover-image").content == old_cover
    assert editor_client.get(path + "/photos").json() == gallery
    from sqlalchemy.exc import SQLAlchemyError
    from sqlalchemy.orm import Session

    def reject_commit(_session: Session) -> None:
        raise SQLAlchemyError("Simulated persistence failure")

    with monkeypatch.context() as patch:
        patch.setattr(Session, "commit", reject_commit)
        assert editor_client.put(path + "/photos/cover", json=replacement).status_code == 503
    assert editor_client.get(path + "/cover-image").content == old_cover
    assert editor_client.get(path + "/photos").json() == gallery
    assert editor_client.put(path + "/photos/cover", json=replacement).is_success
    assert editor_client.put(path + "/photos/cover", json=replacement).is_success
    assert editor_client.delete(f"/api/photos/{second}").status_code == 412
    assert editor_client.delete(f"/api/photos/{first}?was_cover=true").status_code == 412
    assert editor_client.delete(f"/api/photos/{second}?was_cover=true").status_code == 204
    assert editor_client.get(path + "/cover-image").status_code == 404
    assert [photo["id"] for photo in editor_client.get(path + "/photos").json()["items"]] == [first]


def test_public_gallery_and_hike_reads_follow_publication_and_locale(
    reader_client: TestClient, editor_client: TestClient
) -> None:
    hike = editor_client.post("/_test/published-hikes", json=_planned_payload()).json()
    root = f"/api/hikes/{hike['id']}"
    gallery = f"{root}/photos"
    photo = editor_client.post(gallery, content=_png_image((32, 16))).json()
    metadata = f"/api/photos/{photo['id']}"
    assert editor_client.put(
        root + "/photos/cover", json={"photo_id": photo["id"], "expected": None}
    ).is_success
    cover = editor_client.get(root).json()["cover_sources"]["full"]
    paths = [
        root,
        f"/api/hikes/en/{hike['translation']['slug']}",
        gallery,
        metadata,
        cover,
        photo["image_url"],
        photo["thumbnail_url"],
        root + "/overnight-stays",
    ]
    for path in paths:
        assert reader_client.get(path).status_code == 200, path
    assert reader_client.get("/api/hikes").json()["total"] == 1
    assert reader_client.get("/api/photos").json()["total"] == 1
    for path in (root, gallery, metadata, cover, photo["image_url"], root + "/overnight-stays"):
        assert reader_client.get(path, params={"locale": "cs"}).status_code == 404, path
    etag = reader_client.get(cover).headers["etag"]
    with _db_session(editor_client) as db:
        record = db.get(Hike, UUID(hike["id"]))
        assert record is not None
        record.published = False
        db.commit()
    for path in paths:
        assert reader_client.get(path, headers={"If-None-Match": etag}).status_code == 404, path
        assert editor_client.get(path).status_code == 200, path
    assert reader_client.get("/api/hikes").json()["total"] == 0
    assert reader_client.get("/api/photos").json()["total"] == 0
    assert reader_client.get(metadata + "/original").status_code == 401
    assert editor_client.get(metadata + "/original").status_code == 200


def test_postgres_serializes_competing_cover_selections(postgres_editor_client: TestClient) -> None:
    from concurrent.futures import ThreadPoolExecutor

    client = postgres_editor_client
    hike = client.post("/_test/published-hikes", json=_planned_payload()).json()
    path = f"/api/hikes/{hike['id']}"
    first = _select_uploaded_cover(client, hike["id"], _png_image((32, 24)))["cover_photo_id"]
    newer = [
        client.post(path + "/photos", content=_png_image(size)).json()["id"]
        for size in [(45, 28), (65, 36)]
    ]

    def replace_cover(identifier: str) -> int:
        return client.put(
            path + "/photos/cover",
            json={"photo_id": identifier, "expected": first},
        ).status_code

    with ThreadPoolExecutor(max_workers=2) as concurrency:
        assert sorted(concurrency.map(replace_cover, newer)) == [200, 412]
    selected = client.get(path).json()
    assert selected["cover_photo_id"] in newer
    assert client.get(selected["cover_sources"]["wide"]).headers["content-type"] == "image/avif"
    assert client.delete(path).status_code == 204
    assert client.get(path + "/cover-image").status_code == 404
    assert client.get("/api/photos/" + selected["cover_photo_id"]).status_code == 404
