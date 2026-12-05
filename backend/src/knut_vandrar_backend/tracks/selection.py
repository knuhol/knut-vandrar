"""Validate the explicit collection selected by a hike."""

from uuid import UUID

from sqlalchemy import ColumnElement, and_, delete, or_, select, update
from sqlalchemy.orm import Session

from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.stage import StageCompletion
from knut_vandrar_backend.models.track import TrackCollection, TrackRoute


def lock_replacement(db: Session, previous: UUID | None, selected: UUID | None) -> None:
    if previous is not None and previous != selected:
        db.scalars(
            select(TrackCollection.id)
            .where(TrackCollection.id.in_([value for value in (previous, selected) if value]))
            .order_by(TrackCollection.id)
            .with_for_update()
        ).all()


def lock_template_routes(db: Session, collection_ids: list[UUID]) -> None:
    # Lock parents before routes. The route lock also waits for pending stage-result FK checks.
    db.scalars(
        select(TrackRoute.id)
        .where(TrackRoute.collection_id.in_(collection_ids))
        .order_by(TrackRoute.id)
        .with_for_update()
    ).all()


def template_usage(*, excluding: UUID | None = None) -> ColumnElement[bool]:
    selected = select(Hike.id).where(Hike.track_collection_id == TrackCollection.id)
    history = (
        select(StageCompletion.hike_id)
        .join(TrackRoute, TrackRoute.id == StageCompletion.track_id)
        .where(TrackRoute.collection_id == TrackCollection.id)
    )
    if excluding is not None:
        selected = selected.where(Hike.id != excluding)
        history = history.where(StageCompletion.hike_id != excluding)
    return or_(
        selected.correlate(TrackCollection.__table__).exists(),
        history.correlate(TrackCollection.__table__).exists(),
    )


def collection_deletable() -> ColumnElement[bool]:
    return and_(TrackCollection.location_id.is_(None), ~template_usage())


def validate_selection(
    db: Session,
    hike_id: UUID,
    location_id: UUID | None,
    collection_id: UUID | None,
    *,
    lock: bool = False,
) -> TrackCollection | None:
    if collection_id is None:
        return None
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
        return collection
    if (
        collection.hike_id is None
        and location_id is not None
        and collection.location_id == location_id
    ):
        return collection
    raise ValueError(
        "Select this hike's custom route template or a template belonging to its trail"
    )


def set_selected_collection(db: Session, hike: Hike, collection_id: UUID | None) -> None:
    previous = hike.track_collection_id
    if previous != collection_id and previous is not None:
        if collection_id is None:
            raise ValueError("Replace the selected route template to change it.")
        db.execute(
            delete(StageCompletion).where(
                StageCompletion.hike_id == hike.id,
                StageCompletion.track_id.in_(
                    select(TrackRoute.id).where(TrackRoute.collection_id == previous)
                ),
            )
        )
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
