"""Bounded raster decoding and delivery encodings shared by media operations."""

import warnings
from collections.abc import Iterator
from contextlib import closing, contextmanager
from dataclasses import dataclass
from io import BytesIO
from threading import Lock

from PIL import AvifImagePlugin, ExifTags, Image, ImageOps, UnidentifiedImageError
from pillow_heif import get_file_mimetype, register_heif_opener

MAX_PHOTO_BYTES = 25_000_000
MAX_PHOTO_PIXELS = 64_000_000
MAX_PHOTO_EDGE = 32_768
MAX_LOGO_PIXELS = 40_000_000
_LEGACY_PHOTO_PIXELS = 40_000_000
_CODEC_THREADS = 2

_ORIGINAL_TYPES = {
    "MPO": "image/jpeg",
    "JPEG": "image/jpeg",
    "PNG": "image/png",
    "GIF": "image/gif",
    "WEBP": "image/webp",
    "AVIF": "image/avif",
}

type ImageSize = tuple[int, int]
type VariantProfile = tuple[int, int]  # Maximum edge in pixels, then codec quality.
type VariantProfiles = dict[str, VariantProfile]
type EncodedVariants = dict[str, bytes]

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
        megapixels = self.pixels // 1_000_000

        if self.edge is None:
            return f"Image must be {megapixels} megapixels or smaller"

        return (
            f"Choose an image up to {megapixels} megapixels and {self.edge:,} pixels on each side."
        )

    def check(self, size: ImageSize) -> None:
        width, height = size
        pixel_count = width * height

        if pixel_count > self.pixels:
            raise ImageTooLarge(self.dimension_error())

        if self.edge is None:
            return

        longest_edge = max(width, height)

        if longest_edge > self.edge:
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
    variants: VariantProfiles,
    *,
    lossless: bool = False,
    max_pixels: int = MAX_PHOTO_PIXELS,
    avif_variants: frozenset[str] = frozenset(),
    intermediate_bound: int | None = None,
) -> tuple[EncodedVariants, str]:
    """Decode once. A partial backfill can supply the full batch's intermediate bound."""
    largest_variant = max(edge for edge, _ in variants.values())
    decode_bound = max(largest_variant, intermediate_bound or 0)
    limits = _RasterLimits(max_pixels)

    with _raster_operation(content, limits):
        source, original_type, original_size = _decode_photo(content, decode_bound, limits)

        with closing(source):
            images: EncodedVariants = {}

            for name, profile in variants.items():
                max_edge_px, quality = profile
                dimensions = fit_image_dimensions(original_size, max_edge_px)

                images[name] = _encode_variant(
                    source, dimensions, quality, lossless=lossless, avif=name in avif_variants
                )

    return images, original_type


def encode_legacy_gallery(content: bytes, profiles: VariantProfiles) -> tuple[EncodedVariants, str]:
    """Reproduce revision 056 by orienting the full original before any resizing."""
    with (
        _raster_operation(content, _LEGACY_LIMITS),
        _open_raster(content, _LEGACY_LIMITS) as (source, original_type),
        closing(ImageOps.exif_transpose(source)) as oriented,
    ):
        derivatives = _legacy_variants(oriented, profiles)

    return derivatives, original_type


def _legacy_variants(oriented: Image.Image, profiles: VariantProfiles) -> EncodedVariants:
    """Each thumbnail mutates its input. Only a sole variant may use the original directly."""
    derivatives: EncodedVariants = {}
    single_variant = len(profiles) == 1

    for name, profile in profiles.items():
        if single_variant:
            derivatives[name] = _encode_legacy_variant(oriented, profile)
            continue

        with closing(oriented.copy()) as working_copy:
            derivatives[name] = _encode_legacy_variant(working_copy, profile)

    return derivatives


def _encode_legacy_variant(image: Image.Image, profile: VariantProfile) -> bytes:
    """Borrow the working image. Normalize only after resizing to preserve historical bytes."""
    max_edge_px, quality = profile
    image.thumbnail((max_edge_px, max_edge_px), Image.Resampling.LANCZOS)

    with closing(_delivery_image(image)) as normalized:
        return _encode(normalized, quality, lossless=False, avif=False)


def fit_image_dimensions(size: ImageSize, bound: int) -> ImageSize:
    width, height = size
    longest_edge = max(width, height)
    scale = min(1.0, bound / longest_edge)

    scaled_width = max(1, round(width * scale))
    scaled_height = max(1, round(height * scale))

    return scaled_width, scaled_height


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
        if limits.edge is None:
            message = "Image dimensions are too large"
        else:
            message = limits.dimension_error()

        raise ImageTooLarge(message) from error


def _check_webp_header(content: bytes, limits: _RasterLimits) -> None:
    """Check canvas dimensions before Pillow's animation decoder can allocate the canvas."""
    chunk = content[12:16]

    if chunk == b"VP8X" and len(content) >= 30:
        # The extended header stores each dimension minus one.
        width = int.from_bytes(content[24:27], "little") + 1
        height = int.from_bytes(content[27:30], "little") + 1

    elif chunk == b"VP8 " and len(content) >= 30 and content[23:26] == b"\x9d\x01\x2a":
        # The top two bits of each lossy frame dimension describe scaling.
        width = int.from_bytes(content[26:28], "little") & 0x3FFF
        height = int.from_bytes(content[28:30], "little") & 0x3FFF

    elif chunk == b"VP8L" and len(content) >= 25 and content[20] == 0x2F:
        # Lossless dimensions share a word, with 14 bits each and a one-pixel bias.
        dimensions = int.from_bytes(content[21:25], "little")
        width = (dimensions & 0x3FFF) + 1
        height = ((dimensions >> 14) & 0x3FFF) + 1

    else:
        raise ImageEncodingError("Choose a valid, static WebP image.")

    limits.check((width, height))


@contextmanager
def _open_raster(content: bytes, limits: _RasterLimits) -> Iterator[tuple[Image.Image, str]]:
    if content.startswith(b"RIFF") and content[8:12] == b"WEBP":
        _check_webp_header(content, limits)

    with Image.open(BytesIO(content)) as source:
        original_type: str | None
        if source.format == "HEIF":
            original_type = get_file_mimetype(content)
        else:
            original_type = _ORIGINAL_TYPES.get(source.format or "")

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
    """Return a metadata-free image owned by the caller."""
    if "A" in source.getbands() or "transparency" in source.info:
        mode = "RGBA"
    else:
        mode = "RGB"

    image = source.convert(mode)
    image.info.clear()

    return image


def _decode_photo(
    content: bytes, max_edge_px: int, limits: _RasterLimits
) -> tuple[Image.Image, str, ImageSize]:
    """Release the full decode before encoding. Retain the oriented size for exact rounding."""
    with _open_raster(content, limits) as (source, original_type):
        width, height = source.size
        orientation = source.getexif().get(ExifTags.Base.Orientation)

        if orientation in (5, 6, 7, 8):
            width, height = height, width

        source.thumbnail((max_edge_px, max_edge_px), Image.Resampling.LANCZOS)
        ImageOps.exif_transpose(source, in_place=True)

        intermediate = _delivery_image(source)

    return intermediate, original_type, (width, height)


def _encode_variant(
    source: Image.Image,
    dimensions: ImageSize,
    quality: int,
    *,
    lossless: bool,
    avif: bool,
) -> bytes:
    """Borrow the decoded source and release only the temporary resize after encoding."""
    if dimensions == source.size:
        return _encode(source, quality, lossless, avif)

    resized = source.resize(dimensions, Image.Resampling.LANCZOS, reducing_gap=2)

    with closing(resized):
        return _encode(resized, quality, lossless, avif)


def _encode(image: Image.Image, quality: int, lossless: bool, avif: bool) -> bytes:
    output = BytesIO()

    if avif:
        image.save(output, format="AVIF", quality=quality, speed=6, max_threads=_CODEC_THREADS)
    else:
        image.save(output, format="WEBP", quality=quality, method=6, lossless=lossless)

    return output.getvalue()
