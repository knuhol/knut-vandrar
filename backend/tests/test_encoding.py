"""Lifetime of decoded images shared between delivery variants."""

from io import BytesIO

import pytest
from PIL import Image, ImageOps

from knut_vandrar_backend.media import encoding
from tests.helpers import _png_image


def test_same_size_variants_can_share_the_source_across_a_resize() -> None:
    variants = {"original": (16, 90), "thumbnail": (8, 70), "wide": (16, 85)}
    images, source_type = encoding.optimize_images(
        _png_image((16, 10)), variants, avif_variants=frozenset({"wide"})
    )

    assert source_type == "image/png"
    assert list(images) == list(variants)
    expected = {
        "original": ("WEBP", (16, 10)),
        "thumbnail": ("WEBP", (8, 5)),
        "wide": ("AVIF", (16, 10)),
    }
    for name, content in images.items():
        with Image.open(BytesIO(content)) as image:
            assert (image.format, image.size) == expected[name]


def test_encoder_failure_releases_both_images_and_allows_retry(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    content = _png_image((16, 10))
    variants = {"original": (16, 90), "thumbnail": (8, 70)}
    encoded: list[Image.Image] = []

    def fail_on_resize(image: Image.Image, *_: object) -> bytes:
        encoded.append(image)
        if image.size == (8, 5):
            raise OSError("codec failed")

        return b"encoded"

    with monkeypatch.context() as patch:
        patch.setattr(encoding, "_encode", fail_on_resize)
        with pytest.raises(encoding.ImageEncodingError, match="Invalid or corrupt image"):
            encoding.optimize_images(content, variants)

    assert [image.size for image in encoded] == [(16, 10), (8, 5)]
    for image in encoded:
        with pytest.raises(ValueError, match="closed image"):
            image.load()

    images, _ = encoding.optimize_images(content, variants)
    assert list(images) == list(variants)


def test_revision_056_multiple_profiles_match_separate_oriented_encodes() -> None:
    original = Image.frombytes("L", (32, 24), bytes(range(256)) * 3)
    exif = original.getexif()
    exif[274] = 6

    output = BytesIO()
    original.save(output, "PNG", exif=exif)
    content = output.getvalue()

    profiles = {"small": (8, 70), "large": (24, 82)}
    batch, media_type = encoding.encode_legacy_gallery(content, profiles)

    assert media_type == "image/png"
    assert list(batch) == list(profiles)

    for name, profile in profiles.items():
        single, _ = encoding.encode_legacy_gallery(content, {name: profile})
        assert single[name] == batch[name]

    with Image.open(BytesIO(batch["large"])) as image:
        assert image.size == (18, 24)


@pytest.mark.parametrize("multiple", [False, True])
def test_legacy_codec_failure_releases_owned_images_before_retry(
    monkeypatch: pytest.MonkeyPatch, multiple: bool
) -> None:
    content = _png_image((32, 16))
    profiles = {"small": (8, 82)}

    if multiple:
        profiles["large"] = (24, 82)

    oriented = Image.new("RGB", (32, 16))
    working_images: list[Image.Image] = []
    normalized_images: list[Image.Image] = []
    normalize = encoding._delivery_image

    def normalize_variant(image: Image.Image) -> Image.Image:
        working_images.append(image)
        return normalize(image)

    def fail_last_variant(image: Image.Image, *_: object, **kwargs: object) -> bytes:
        normalized_images.append(image)

        if len(normalized_images) == len(profiles):
            raise OSError("historical codec failed")

        return b"encoded"

    with monkeypatch.context() as patch:
        patch.setattr(ImageOps, "exif_transpose", lambda source: oriented)
        patch.setattr(encoding, "_delivery_image", normalize_variant)
        patch.setattr(encoding, "_encode", fail_last_variant)

        with pytest.raises(encoding.ImageEncodingError, match="Invalid or corrupt image"):
            encoding.encode_legacy_gallery(content, profiles)

    if multiple:
        assert all(image is not oriented for image in working_images)
        assert working_images[0] is not working_images[1]
    else:
        assert working_images[0] is oriented

    for image in [oriented, *working_images, *normalized_images]:
        with pytest.raises(ValueError, match="closed image"):
            image.load()

    retried, _ = encoding.encode_legacy_gallery(content, profiles)
    assert list(retried) == list(profiles)
