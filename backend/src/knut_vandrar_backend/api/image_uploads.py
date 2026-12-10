"""Shared request handling for small image uploads and delivery."""

import warnings
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from io import BytesIO
from threading import Lock
from typing import Annotated, Any

from fastapi import Depends, HTTPException, Request, Response, status
from PIL import AvifImagePlugin, Image, ImageOps, UnidentifiedImageError
from pillow_heif import get_file_mimetype, register_heif_opener

MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_PHOTO_BYTES = 25_000_000
MAX_PHOTO_PIXELS = 64_000_000
MAX_PHOTO_EDGE = 32_768
MAX_LOGO_PIXELS = 40_000_000
_LEGACY_PHOTO_PIXELS = 40_000_000

# Decode one large source at a time per worker. Pillow's own bomb guard stays active.
_raster_processing = Lock()
_codec_threads = 2
AvifImagePlugin.DEFAULT_MAX_THREADS = _codec_threads
register_heif_opener(decode_threads=_codec_threads)


async def read_image_body(request: Request, max_bytes: int = MAX_IMAGE_BYTES) -> bytes:
    """Read an image request body while enforcing the size limit during streaming."""
    content_length = request.headers.get("content-length")
    if content_length is not None:
        try:
            declared_size = int(content_length)
        except ValueError as error:
            raise HTTPException(status_code=400, detail="Invalid Content-Length") from error
        if declared_size > max_bytes:
            raise HTTPException(
                status_code=413, detail=f"Image must be {max_bytes} bytes or smaller"
            )
    chunks: list[bytes] = []
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > max_bytes:
            raise HTTPException(
                status_code=413, detail=f"Image must be {max_bytes} bytes or smaller"
            )
        chunks.append(chunk)
    return b"".join(chunks)


async def read_small_image_body(request: Request) -> bytes:
    return await read_image_body(request)


async def read_photo_body(request: Request) -> bytes:
    return await read_image_body(request, MAX_PHOTO_BYTES)


ImageBody = Annotated[bytes, Depends(read_small_image_body)]
PhotoBody = Annotated[bytes, Depends(read_photo_body)]
IMAGE_RESPONSES: dict[int | str, dict[str, Any]] = {
    200: {
        "description": "Image bytes",
        "content": {
            media_type: {}
            for media_type in (
                "image/png",
                "image/jpeg",
                "image/gif",
                "image/webp",
                "image/avif",
                "image/svg+xml",
            )
        },
    }
}


def optimize_images(
    content: bytes,
    variants: dict[str, tuple[int, int]],
    *,
    lossless: bool = False,
    max_pixels: int = MAX_PHOTO_PIXELS,
    avif_variants: frozenset[str] = frozenset(),
    intermediate_bound: int | None = None,
) -> tuple[dict[str, bytes], str]:
    """Decode a bounded raster source and generate size-limited delivery images."""
    largest = max(size for size, _ in variants.values())
    with _raster_operation(content, max_pixels):
        source, original_type, original_size = _decode_photo(
            content, max(largest, intermediate_bound or 0), max_pixels
        )
        images = {}
        with source:
            for name, (max_dimension, quality) in variants.items():
                dimensions = fit_image_dimensions(original_size, max_dimension)
                if dimensions == source.size:
                    images[name] = _encode(source, quality, lossless, name in avif_variants)
                else:
                    with source.resize(
                        dimensions, Image.Resampling.LANCZOS, reducing_gap=2
                    ) as scaled:
                        images[name] = _encode(scaled, quality, lossless, name in avif_variants)
        return images, original_type


def reproduce_legacy_gallery_webp(content: bytes, profile: tuple[int, int]) -> bytes:
    """Reproduce an existing checksum from before gallery variants shared a resize."""
    size, quality = profile
    with (
        _raster_operation(content, _LEGACY_PHOTO_PIXELS),
        _open_raster(content, _LEGACY_PHOTO_PIXELS) as (source, _),
        ImageOps.exif_transpose(source) as image,
    ):
        image.thumbnail((size, size), Image.Resampling.LANCZOS)
        with _delivery_image(image) as normalized:
            return _encode(normalized, quality, lossless=False, avif=False)


@contextmanager
def _raster_operation(content: bytes, max_pixels: int) -> Iterator[None]:
    if len(content) > MAX_PHOTO_BYTES:
        raise HTTPException(413, f"Image must be {MAX_PHOTO_BYTES} bytes or smaller")
    try:
        with _raster_processing, warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            yield
    except (UnidentifiedImageError, OSError, ValueError, EOFError) as error:
        raise HTTPException(status_code=415, detail="Invalid or corrupt image") from error
    except (Image.DecompressionBombError, Image.DecompressionBombWarning) as error:
        raise HTTPException(413, _dimension_error(max_pixels)) from error


def _dimension_error(max_pixels: int) -> str:
    return (
        f"Choose an image up to {max_pixels // 1_000_000} megapixels "
        f"and {MAX_PHOTO_EDGE:,} pixels on each side."
    )


def _check_dimensions(size: tuple[int, int], max_pixels: int) -> None:
    if size[0] * size[1] > max_pixels or max(size) > MAX_PHOTO_EDGE:
        raise HTTPException(413, _dimension_error(max_pixels))


def _check_webp_header(content: bytes, max_pixels: int) -> None:
    # Pillow's WebP animation decoder allocates a canvas during open(), before
    # the application can check its dimensions. Read the canvas from the first chunk.
    chunk = content[12:16]
    if chunk == b"VP8X" and len(content) >= 30:
        width = 1 + int.from_bytes(content[24:27], "little")
        height = 1 + int.from_bytes(content[27:30], "little")
    elif chunk == b"VP8 " and len(content) >= 30 and content[23:26] == b"\x9d\x01\x2a":
        width = int.from_bytes(content[26:28], "little") & 0x3FFF
        height = int.from_bytes(content[28:30], "little") & 0x3FFF
    elif chunk == b"VP8L" and len(content) >= 25 and content[20] == 0x2F:
        bits = int.from_bytes(content[21:25], "little")
        width = 1 + (bits & 0x3FFF)
        height = 1 + ((bits >> 14) & 0x3FFF)
    else:
        raise HTTPException(415, "Choose a valid, static WebP image.")
    _check_dimensions((width, height), max_pixels)


def fit_image_dimensions(size: tuple[int, int], bound: int) -> tuple[int, int]:
    scale = min(1.0, bound / max(size))
    return max(1, round(size[0] * scale)), max(1, round(size[1] * scale))


@contextmanager
def _open_raster(content: bytes, max_pixels: int) -> Iterator[tuple[Image.Image, str]]:
    if content.startswith(b"RIFF") and content[8:12] == b"WEBP":
        _check_webp_header(content, max_pixels)
    with Image.open(BytesIO(content)) as source:
        original_type = {
            "MPO": "image/jpeg",
            "JPEG": "image/jpeg",
            "PNG": "image/png",
            "GIF": "image/gif",
            "WEBP": "image/webp",
            "AVIF": "image/avif",
        }.get(source.format or "")
        if source.format == "HEIF":
            original_type = get_file_mimetype(content)
        if not original_type:
            raise HTTPException(415, "Unsupported raster image format")
        _check_dimensions(source.size, max_pixels)
        # Multi-picture JPEGs include auxiliary depth or gain images. Keep the primary still.
        if getattr(source, "is_animated", False) and source.format != "MPO":
            raise HTTPException(415, "Please upload a static image")
        source.load()
        _check_dimensions(source.size, max_pixels)
        yield source, original_type


def _delivery_image(source: Image.Image) -> Image.Image:
    mode = "RGBA" if "A" in source.getbands() or "transparency" in source.info else "RGB"
    image = source.convert(mode)
    image.info.clear()
    return image


def _decode_photo(
    content: bytes, largest: int, max_pixels: int
) -> tuple[Image.Image, str, tuple[int, int]]:
    with _open_raster(content, max_pixels) as (source, original_type):
        size = source.size
        if source.getexif().get(274) in (5, 6, 7, 8):
            size = size[::-1]
        # Keep one bounded intermediate. Release the full decode and its codec
        # before running the delivery encoders.
        source.thumbnail((largest, largest), Image.Resampling.LANCZOS)
        ImageOps.exif_transpose(source, in_place=True)
        return _delivery_image(source), original_type, size


def _encode(image: Image.Image, quality: int, lossless: bool, avif: bool) -> bytes:
    output = BytesIO()
    if avif:
        image.save(output, format="AVIF", quality=quality, speed=6, max_threads=_codec_threads)
    else:
        image.save(output, format="WEBP", quality=quality, method=6, lossless=lossless)
    return output.getvalue()


def image_response(
    content: bytes | Callable[[], bytes],
    content_type: str,
    sha256: str,
    request: Request,
    *,
    immutable: bool = False,
) -> Response:
    """Serve an image with cache headers and protections for SVG documents."""
    etag = f'"{sha256}"'
    headers = {
        "ETag": etag,
        "Cache-Control": (
            "public, max-age=31536000, immutable"
            if immutable
            else "public, max-age=0, must-revalidate"
        ),
        "X-Content-Type-Options": "nosniff",
    }
    if content_type == "image/svg+xml":
        headers["Content-Security-Policy"] = (
            "default-src 'none'; style-src 'unsafe-inline'; sandbox"
        )
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers=headers)
    return Response(
        content=content() if callable(content) else content,
        media_type=content_type,
        headers=headers,
    )
