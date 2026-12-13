"""Lifetime of decoded images shared between delivery variants."""

from io import BytesIO

import pytest
from PIL import Image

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
