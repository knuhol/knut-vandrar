"""Gallery encodings and private original formats."""

from io import BytesIO
from pathlib import Path
from uuid import UUID

from PIL import Image
from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.image_uploads import optimize_images
from knut_vandrar_backend.media.storage import publish_bytes
from knut_vandrar_backend.models.photo import Photo, PhotoDerivative

GALLERY_VARIANTS = {"thumbnail": (640, 82), "fullscreen": (2560, 82)}
RESPONSIVE_VARIANTS = {"gallery-960": (960, 82), "gallery-1600": (1600, 82)}
ORIGINAL_EXTENSIONS = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/heif": ".heif",
    "image/heic": ".heic",
    "image/gif": ".gif",
    "image/avif": ".avif",
}


def process_photo(
    content: bytes, *, responsive: bool = False
) -> tuple[dict[str, bytes], str, tuple[int, int]]:
    profiles = GALLERY_VARIANTS | RESPONSIVE_VARIANTS if responsive else GALLERY_VARIANTS
    derivatives, original_type = encode_gallery_images(content, profiles)
    with Image.open(BytesIO(derivatives["fullscreen"])) as image:
        dimensions = image.size
    return derivatives, original_type, dimensions


def encode_gallery_images(
    content: bytes, profiles: dict[str, tuple[int, int]]
) -> tuple[dict[str, bytes], str]:
    # A partial backfill must render the same bytes as the original full gallery batch.
    return optimize_images(content, profiles, intermediate_bound=GALLERY_VARIANTS["fullscreen"][0])


def photo_derivatives(db: Session, photos: list[Photo]) -> dict[UUID, list[PhotoDerivative]]:
    rows = db.scalars(
        select(PhotoDerivative).where(PhotoDerivative.photo_id.in_([photo.id for photo in photos]))
    )
    result: dict[UUID, list[PhotoDerivative]] = {}
    for row in rows:
        result.setdefault(row.photo_id, []).append(row)
    return result


def store_responsive(db: Session, root: Path, photo: Photo, derivatives: dict[str, bytes]) -> None:
    for kind in RESPONSIVE_VARIANTS.keys() & derivatives.keys():
        content = derivatives[kind]
        with Image.open(BytesIO(content)) as image:
            width = image.width
        db.add(
            PhotoDerivative(
                photo_id=photo.id, kind=kind, sha256=publish_bytes(root, content), width=width
            )
        )
