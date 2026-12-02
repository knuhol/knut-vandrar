"""Validate the explicit collection selected by a hike."""

from uuid import UUID

from sqlalchemy import ColumnElement, and_, select, update
from sqlalchemy.orm import Session

from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.track import TrackCollection


def validate_selection(
    db: Session,
    hike_id: UUID,
    location_id: UUID | None,
    collection_id: UUID | None,
    *,
    lock: bool = False,
) -> None:
    if collection_id is None:
        return
    collection = db.get(
        TrackCollection,
        collection_id,
        with_for_update={"read": True, "key_share": True} if lock else None,
    )
    if collection is None:
        raise ValueError("Route template not found")
    if (
        collection.details.get("admin_library")
        or collection.hike_id == hike_id
        or (collection.hike_id is None and collection.location_id is None)
    ):
        return
    if (
        collection.hike_id is None
        and location_id is not None
        and collection.location_id == location_id
    ):
        return
    raise ValueError(
        "Select this hike's custom route template or a template belonging to its trail"
    )


def set_selected_collection(db: Session, hike: Hike, collection_id: UUID | None) -> None:
    previous = hike.track_collection_id
    if previous != collection_id and previous is not None:
        # Keep the template and its tracks available after replacing a hike-owned import.
        db.execute(
            update(TrackCollection)
            .where(TrackCollection.id == previous, TrackCollection.hike_id == hike.id)
            .values(hike_id=None)
        )
    hike.track_collection_id = collection_id


def collection_attachment(category: str) -> ColumnElement[bool]:
    """Group trail collections first, then collections used by a hike."""
    hikes = Hike.__table__
    used = (
        select(hikes.c.id)
        .where(hikes.c.track_collection_id == TrackCollection.id)
        .correlate(TrackCollection.__table__)
        .exists()
    )
    if category == "trail":
        return TrackCollection.location_id.is_not(None)
    return and_(
        TrackCollection.location_id.is_(None),
        used if category == "hike" else ~used,
    )
