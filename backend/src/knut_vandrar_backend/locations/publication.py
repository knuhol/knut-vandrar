"""Requirements exclusive to the draft-to-published transition."""

from sqlalchemy import ColumnElement, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.locations.classification import TERRAIN
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import HikingLocation
from knut_vandrar_backend.models.location_photo import LocationCover, LocationPhoto
from knut_vandrar_backend.models.photo import Photo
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


def publication_gaps(db: Session, location: HikingLocation) -> dict[str, str]:
    gaps = {}
    if not TERRAIN.keys() & set(assignments(db, location)):
        gaps["tag_ids"] = "Select Lowlands or Mountains."
    cover = (
        select(LocationCover.photo_id)
        .join(LocationPhoto)
        .where(LocationCover.location_id == location.id, usable_photo())
    )
    if not db.scalar(cover):
        gaps["cover"] = "Select a visible cover photo."

    return gaps
