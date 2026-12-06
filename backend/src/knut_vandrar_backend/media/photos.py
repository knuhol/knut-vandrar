"""Gallery encodings and private original formats."""

from io import BytesIO

from PIL import Image

from knut_vandrar_backend.api.image_uploads import optimize_images

GALLERY_VARIANTS = {"thumbnail": (640, 82), "fullscreen": (2560, 82)}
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
    derivatives, original_type = optimize_images(content, GALLERY_VARIANTS, raster_only=True)
    with Image.open(BytesIO(derivatives["fullscreen"])) as image:
        dimensions = image.size
    return derivatives, original_type, dimensions
