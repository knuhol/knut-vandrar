"""Cover availability and requirements for the draft-to-published transition."""

import logging
from collections.abc import Collection
from stat import S_ISREG
from uuid import UUID

from sqlalchemy import ColumnElement, and_, func, select
from sqlalchemy.orm import Session, selectinload

from knut_vandrar_backend.locations.classification import TERRAIN
from knut_vandrar_backend.media.covers import COVER_DERIVATIVE_TYPES
from knut_vandrar_backend.media.storage import file_digest, file_key, media_path
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import HikingLocation
from knut_vandrar_backend.models.location_photo import (
    LocationCover,
    LocationPhoto,
    LocationPhotoDerivative,
)
from knut_vandrar_backend.models.photo import Photo, PhotoDerivative
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tags.service import assignments


def usable_photo() -> ColumnElement[bool]:
    public_source = (
        select(Photo.id)
        .join(Hike)
        .where(
            Photo.id == LocationPhoto.source_id,
            Hike.location_id == LocationPhoto.location_id,
            Hike.published,
            ~Hike.private,
        )
        .correlate(LocationPhoto)
    )
    return LocationPhoto.visible & (LocationPhoto.source_id.is_(None) | public_source.exists())


def available_covers(
    db: Session, ids: Collection[UUID], *, verify_all: bool = False, requested: str | None = None
) -> dict[UUID, UUID]:
    """Check all served variants, including the thumbnail shared with the gallery."""
    query = (
        select(LocationCover, func.coalesce(LocationPhotoDerivative.sha256, PhotoDerivative.sha256))
        .join(LocationPhoto, LocationPhoto.id == LocationCover.photo_id)
        .outerjoin(
            LocationPhotoDerivative,
            and_(
                LocationPhotoDerivative.photo_id == LocationPhoto.id,
                LocationPhotoDerivative.kind == "thumbnail",
            ),
        )
        .outerjoin(
            PhotoDerivative,
            and_(
                PhotoDerivative.photo_id == LocationPhoto.source_id,
                PhotoDerivative.kind == "thumbnail",
            ),
        )
        .where(LocationCover.location_id.in_(ids), usable_photo())
        .options(selectinload(LocationCover.assets))
    )
    available = {}
    for cover, thumbnail in db.execute(query):
        try:
            if not thumbnail or not COVER_DERIVATIVE_TYPES.keys() <= cover.assets.keys():
                raise ValueError("Missing cover metadata")
            files = {kind: item.sha256 for kind, item in cover.assets.items()}
            files.update(image=cover.sha256, thumbnail=thumbnail)
            for kind, digest in files.items():
                path = media_path(settings.media_root, file_key(digest))
                info = path.stat()
                if (
                    not S_ISREG(info.st_mode)
                    or not info.st_size
                    or ((verify_all or kind == requested) and file_digest(path) != digest)
                ):
                    raise ValueError("Damaged cover file")
        except (OSError, ValueError):
            logging.getLogger(__name__).warning(
                "Location %s cover unavailable. Check media inventory and restore damaged files.",
                cover.location_id,
            )
            continue
        available[cover.location_id] = cover.photo_id

    return available


def publication_gaps(
    db: Session, location: HikingLocation, *, verify: bool = False
) -> dict[str, str]:
    gaps = {}
    if not TERRAIN.keys() & set(assignments(db, location)):
        gaps["tag_ids"] = "Select Lowlands or Mountains."
    if location.id not in available_covers(db, [location.id], verify_all=verify):
        if db.get(LocationCover, location.id):
            gaps["cover"] = "Cover unavailable. Restore the media files or select a usable cover."
        else:
            gaps["cover"] = "Select a visible cover photo."

    return gaps
