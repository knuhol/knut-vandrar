"""Gallery encodings and private original formats."""

from io import BytesIO
from pathlib import Path

from PIL import Image

from knut_vandrar_backend.media.encoding import optimize_images
from knut_vandrar_backend.media.storage import publish_bytes
from knut_vandrar_backend.models.photo import Photo, PhotoDerivative

# Prefer smaller profiles when multiple files have the same encoded width.
GALLERY_VARIANTS = {
    "thumbnail": (640, 82),
    "gallery-960": (960, 82),
    "gallery-1600": (1600, 82),
    "fullscreen": (2560, 82),
}
REQUIRED_VARIANTS = {"thumbnail", "fullscreen"}
ORIGINAL_EXTENSIONS = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/heif": ".heif",
    "image/heic": ".heic",
    "image/gif": ".gif",
    "image/avif": ".avif",
}


def process_photo(content: bytes) -> tuple[dict[str, bytes], str, tuple[int, int]]:
    derivatives, original_type = encode_gallery_images(content, GALLERY_VARIANTS)
    with Image.open(BytesIO(derivatives["fullscreen"])) as image:
        dimensions = image.size

    return derivatives, original_type, dimensions


def encode_gallery_images(
    content: bytes, profiles: dict[str, tuple[int, int]]
) -> tuple[dict[str, bytes], str]:
    # A partial backfill must render the same bytes as the original full gallery batch.
    fullscreen_width, _ = GALLERY_VARIANTS["fullscreen"]
    return optimize_images(content, profiles, intermediate_bound=fullscreen_width)


def photo_derivatives(photo: Photo) -> dict[str, PhotoDerivative]:
    if not REQUIRED_VARIANTS.issubset(photo.derivatives):
        raise ValueError("Restore the missing photo derivative metadata from a verified backup.")
    return photo.derivatives


def publish_derivatives(root: Path, derivatives: dict[str, bytes]) -> dict[str, PhotoDerivative]:
    rows = {}
    for kind, content in derivatives.items():
        with Image.open(BytesIO(content)) as image:
            width = image.width

        digest = publish_bytes(root, content)
        rows[kind] = PhotoDerivative(kind=kind, sha256=digest, width=width)

    return rows
