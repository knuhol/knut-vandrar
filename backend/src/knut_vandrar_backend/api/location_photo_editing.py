"""Serialize Admin gallery and managed translation writes in the same order."""

from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.locations.photos import candidate_id, inherit
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import HikingLocation
from knut_vandrar_backend.models.location_photo import LocationPhoto
from knut_vandrar_backend.models.photo import Photo
from knut_vandrar_backend.tracking.discovery import lock_tracking


def lock_gallery(db: Session, location_id: UUID, draft_owner: UUID | None) -> None:
    lock_tracking(db)
    if draft_owner and draft_owner != location_id:
        raise HTTPException(412, {"code": "context_changed"})
    location = db.get(HikingLocation, location_id, with_for_update=True)
    if not location:
        raise HTTPException(404, "Location not found")
    if draft_owner and location.published:
        raise HTTPException(412, {"code": "context_changed"})


def lock_photo_edit(
    db: Session, location_id: UUID, photo_id: UUID, source_id: UUID | None = None
) -> LocationPhoto | Photo:
    """Lock the existing text owner without materializing a lazy candidate."""
    hike = None
    source = None
    if source_id:
        # Keep the same lock order as hike photo replacement and deletion.
        hike = db.scalar(
            select(Hike)
            .join(Photo)
            .where(Photo.id == source_id, Hike.location_id == location_id)
            .with_for_update(of=Hike)
        )
        if not hike:
            raise HTTPException(412, "The linked hike changed.")
        source = db.get(Photo, source_id, with_for_update=True, populate_existing=True)
        if not source or source.hike_id != hike.id:
            raise HTTPException(412, "The source photo changed.")
    photo = db.get(LocationPhoto, photo_id, with_for_update=True, populate_existing=True)
    if (
        photo
        and photo.location_id == location_id
        and (not source_id or photo.source_id == source_id)
    ):
        return photo
    if (
        source_id
        and hike
        and not photo
        and source
        and candidate_id(location_id, hike, source) == photo_id
        and not db.scalar(select(LocationPhoto.id).where(LocationPhoto.source_id == source_id))
    ):
        return source
    raise HTTPException(412, "The location photo changed. Reload the gallery.")


def edit_photo(
    db: Session, location_id: UUID, photo_id: UUID, source_id: UUID | None = None
) -> LocationPhoto:
    owner = lock_photo_edit(db, location_id, photo_id, source_id)
    if isinstance(owner, Photo):
        return inherit(db, location_id, photo_id, owner)

    return owner
