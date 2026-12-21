"""Cover encodings and packaged fallback artwork."""

from functools import cache
from pathlib import Path

from sqlalchemy.orm import Session

from knut_vandrar_backend.media.encoding import optimize_images
from knut_vandrar_backend.media.storage import file_digest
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


def _derivative_type(kind: str) -> str:
    if kind in AVIF_COVER_VARIANTS:
        return "image/avif"

    return "image/webp"


COVER_DERIVATIVE_TYPES = {
    kind: _derivative_type(kind) for kind in COVER_VARIANTS if kind != "image"
}


@cache
def fallback_cover_asset(kind: str, terrain: str = "lowland") -> tuple[Path, str, str]:
    content_type = _derivative_type(kind)
    extension = content_type.removeprefix("image/")
    directory = Path(__file__).with_name("fallback_cover")
    if terrain == "mountain":
        directory /= "mountain"

    path = directory / f"{kind}.{extension}"

    return path, content_type, file_digest(path)


def optimize_cover_images(content: bytes) -> dict[str, bytes]:
    return optimize_images(content, COVER_VARIANTS, avif_variants=AVIF_COVER_VARIANTS)[0]


def effective_hike_cover(
    db: Session, hike: Hike, *, allow_replay_source: bool = False
) -> HikeCover | None:
    """Resolve a replay's original cover only for an authorized local caller."""
    if hike.cover_image is not None or not allow_replay_source:
        return hike.cover_image

    replay = db.get(HikeReplay, hike.id)

    if replay:
        return db.get(HikeCover, replay.fixture_id)

    return None
