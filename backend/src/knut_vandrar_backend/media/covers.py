"""Cover encodings from the owning photograph's original."""

from knut_vandrar_backend.api.image_uploads import optimize_images

AVIF_COVER_VARIANTS = frozenset({"wide"})
COVER_VARIANTS = {
    "image": (3840, 86),
    "desktop": (2560, 80),
    "wide": (3840, 62),
    "mobile": (1600, 82),
    "card": (960, 82),
}
COVER_DERIVATIVE_TYPES = {
    kind: "image/avif" if kind in AVIF_COVER_VARIANTS else "image/webp"
    for kind in COVER_VARIANTS
    if kind != "image"
}


def optimize_cover_images(content: bytes) -> dict[str, bytes]:
    return optimize_images(
        content, COVER_VARIANTS, raster_only=True, avif_variants=AVIF_COVER_VARIANTS
    )[0]
