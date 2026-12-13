"""Bounded raster decoding and delivery encodings shared by media operations."""

import warnings
from collections.abc import Iterator
from contextlib import closing, contextmanager, nullcontext
from dataclasses import dataclass
from io import BytesIO
from threading import Lock

from PIL import AvifImagePlugin, Image, ImageOps, UnidentifiedImageError
from pillow_heif import get_file_mimetype, register_heif_opener

MAX_PHOTO_BYTES = 25_000_000
MAX_PHOTO_PIXELS = 64_000_000
MAX_PHOTO_EDGE = 32_768
MAX_LOGO_PIXELS = 40_000_000
_LEGACY_PHOTO_PIXELS = 40_000_000
_CODEC_THREADS = 2

# Decode one large source at a time per worker. Pillow's own bomb guard stays active.
_raster_processing = Lock()
AvifImagePlugin.DEFAULT_MAX_THREADS = _CODEC_THREADS
register_heif_opener(decode_threads=_CODEC_THREADS)


class ImageEncodingError(Exception):
    """The supplied raster cannot be decoded as a supported still image."""


class ImageTooLarge(ImageEncodingError):
    """The source exceeds the encoded byte or decoded dimension limit."""


@dataclass(frozen=True)
class _RasterLimits:
    pixels: int
    edge: int | None = MAX_PHOTO_EDGE

    def dimension_error(self) -> str:
        if self.edge is None:
            return f"Image must be {self.pixels // 1_000_000} megapixels or smaller"
        return (
            f"Choose an image up to {self.pixels // 1_000_000} megapixels "
            f"and {self.edge:,} pixels on each side."
        )

    def check(self, size: tuple[int, int]) -> None:
        if size[0] * size[1] > self.pixels or (self.edge is not None and max(size) > self.edge):
            raise ImageTooLarge(self.dimension_error())


_LEGACY_LIMITS = _RasterLimits(_LEGACY_PHOTO_PIXELS, edge=None)


def inspect_legacy_raster(content: bytes) -> str:
    """Identify a stored revision-056 raster, which predates the per-edge limit."""
    with (
        _raster_operation(content, _LEGACY_LIMITS),
        _open_raster(content, _LEGACY_LIMITS) as (_, original_type),
    ):
        return original_type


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
    limits = _RasterLimits(max_pixels)

    with _raster_operation(content, limits):
        source, original_type, original_size = _decode_photo(
            content, max(largest, intermediate_bound or 0), limits
        )
        images = {}

        with closing(source):
            for name, (max_edge_px, quality) in variants.items():
                dimensions = fit_image_dimensions(original_size, max_edge_px)
                images[name] = _encode_variant(
                    source, dimensions, quality, lossless=lossless, avif=name in avif_variants
                )

        return images, original_type


def encode_legacy_gallery(
    content: bytes, profiles: dict[str, tuple[int, int]]
) -> tuple[dict[str, bytes], str]:
    """Reproduce revision 056: orient once, then resize each variant from that original."""
    with (
        _raster_operation(content, _LEGACY_LIMITS),
        _open_raster(content, _LEGACY_LIMITS) as (source, original_type),
        ImageOps.exif_transpose(source) as oriented,
    ):
        derivatives = {}
        for name, (size, quality) in profiles.items():
            with oriented.copy() if len(profiles) > 1 else nullcontext(oriented) as image:
                image.thumbnail((size, size), Image.Resampling.LANCZOS)
                with _delivery_image(image) as normalized:
                    derivatives[name] = _encode(normalized, quality, lossless=False, avif=False)
        return derivatives, original_type


@contextmanager
def _raster_operation(content: bytes, limits: _RasterLimits) -> Iterator[None]:
    if len(content) > MAX_PHOTO_BYTES:
        raise ImageTooLarge(f"Image must be {MAX_PHOTO_BYTES} bytes or smaller")
    try:
        with _raster_processing, warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            yield
    except (UnidentifiedImageError, OSError, ValueError, EOFError) as error:
        raise ImageEncodingError("Invalid or corrupt image") from error
    except (Image.DecompressionBombError, Image.DecompressionBombWarning) as error:
        message = (
            limits.dimension_error()
            if limits.edge is not None
            else "Image dimensions are too large"
        )
        raise ImageTooLarge(message) from error


def _check_webp_header(content: bytes, limits: _RasterLimits) -> None:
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
        raise ImageEncodingError("Choose a valid, static WebP image.")
    limits.check((width, height))


def fit_image_dimensions(size: tuple[int, int], bound: int) -> tuple[int, int]:
    scale = min(1.0, bound / max(size))
    return max(1, round(size[0] * scale)), max(1, round(size[1] * scale))


@contextmanager
def _open_raster(content: bytes, limits: _RasterLimits) -> Iterator[tuple[Image.Image, str]]:
    if content.startswith(b"RIFF") and content[8:12] == b"WEBP":
        _check_webp_header(content, limits)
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
            raise ImageEncodingError("Unsupported raster image format")
        limits.check(source.size)
        # Multi-picture JPEGs include auxiliary depth or gain images. Keep the primary still.
        if getattr(source, "is_animated", False) and source.format != "MPO":
            raise ImageEncodingError("Please upload a static image")
        source.load()
        limits.check(source.size)
        yield source, original_type


def _delivery_image(source: Image.Image) -> Image.Image:
    mode = "RGBA" if "A" in source.getbands() or "transparency" in source.info else "RGB"
    image = source.convert(mode)
    image.info.clear()
    return image


def _decode_photo(
    content: bytes, largest: int, limits: _RasterLimits
) -> tuple[Image.Image, str, tuple[int, int]]:
    with _open_raster(content, limits) as (source, original_type):
        size = source.size
        if source.getexif().get(274) in (5, 6, 7, 8):
            size = size[::-1]
        # Keep one bounded intermediate. Release the full decode and its codec
        # before running the delivery encoders.
        source.thumbnail((largest, largest), Image.Resampling.LANCZOS)
        ImageOps.exif_transpose(source, in_place=True)
        return _delivery_image(source), original_type, size


def _encode_variant(
    source: Image.Image,
    dimensions: tuple[int, int],
    quality: int,
    *,
    lossless: bool,
    avif: bool,
) -> bytes:
    """Borrow the decoded source and release only the temporary resize after encoding."""
    if dimensions == source.size:
        return _encode(source, quality, lossless, avif)

    with closing(source.resize(dimensions, Image.Resampling.LANCZOS, reducing_gap=2)) as scaled:
        return _encode(scaled, quality, lossless, avif)


def _encode(image: Image.Image, quality: int, lossless: bool, avif: bool) -> bytes:
    output = BytesIO()
    if avif:
        image.save(output, format="AVIF", quality=quality, speed=6, max_threads=_CODEC_THREADS)
    else:
        image.save(output, format="WEBP", quality=quality, method=6, lossless=lossless)
    return output.getvalue()
