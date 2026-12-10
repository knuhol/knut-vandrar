"""Cover encodings from the owning photograph's original."""

from sqlalchemy.orm import Session

from knut_vandrar_backend.api.image_uploads import optimize_images
from knut_vandrar_backend.models.hike import Hike, HikeCover
from knut_vandrar_backend.models.tracking import HikeReplay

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
    return optimize_images(content, COVER_VARIANTS, avif_variants=AVIF_COVER_VARIANTS)[0]


def effective_hike_cover(
    db: Session, hike: Hike, *, allow_replay_source: bool = False
) -> HikeCover | None:
    """Resolve a replay's original cover only for an authorized local caller."""
    if hike.cover_image is not None or not allow_replay_source:
        return hike.cover_image
    replay = db.get(HikeReplay, hike.id)
    return db.get(HikeCover, replay.fixture_id) if replay else None
