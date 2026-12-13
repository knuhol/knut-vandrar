"""Validate hike-template relationships and their dependent stage results."""

from uuid import UUID

from sqlalchemy import ColumnElement, delete, or_, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.hikes.automation import (
    enable,
    retained_stage_results,
    set_retained_stage_results,
)
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.stage import StageCompletion
from knut_vandrar_backend.models.track import TrackCollection, TrackRoute
from knut_vandrar_backend.tracks.itinerary import Itinerary


def template_usage(*, published_only: bool = False) -> ColumnElement[bool]:
    selected = select(Hike.id).where(Hike.track_collection_id == TrackCollection.id)
    if published_only:
        selected = selected.where(Hike.published)

    return selected.correlate(TrackCollection.__table__).exists()


def collection_deletable() -> ColumnElement[bool]:
    return ~template_usage()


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

    if lock:
        collection = db.get(TrackCollection, collection_id, with_for_update={"read": True})
    else:
        collection = db.get(TrackCollection, collection_id)

    if collection is None:
        raise ValueError("Route template not found.")
    if collection.hike_id == hike_id or (
        location_id is not None and location_id == collection.location_id
    ):
        return collection

    raise ValueError(
        "Select this hike's custom template or a route template owned by its location."
    )


def change_template(
    db: Session, hike: Hike, selected: TrackCollection | None, *, confirmed: bool
) -> None:
    previous_id = hike.track_collection_id

    selected_id = None
    if selected:
        selected_id = selected.id
    if previous_id == selected_id:
        return
    if previous_id is None:
        if hike.status == HikeStatus.ONGOING and hike.initial_status != HikeStatus.ONGOING:
            raise ValueError("Only a discovered ongoing hike can receive its first template.")

        hike.track_collection_id = selected_id
        hike.stop_stage = None
        enable(hike, "stopping_stage")

        return
    if selected is None:
        raise ValueError("Replace the selected route template to change it.")

    require_template_replacement(hike, published=selected.published, confirmed=confirmed)
    reset_stage_results(db, hike)
    hike.track_collection_id = selected_id


def require_template_replacement(hike: Hike, *, published: bool, confirmed: bool) -> None:
    if hike.status == HikeStatus.ONGOING:
        raise ValueError("The route template cannot be replaced while the hike is ongoing.")
    if hike.published and not published:
        raise ValueError("A published hike requires a published replacement template.")
    if not confirmed:
        raise ValueError(
            "Confirm that replacing the template resets every stage result and stopping stage."
        )


def reset_stage_results(db: Session, hike: Hike) -> None:
    db.execute(delete(StageCompletion).where(StageCompletion.hike_id == hike.id))
    set_retained_stage_results(hike, {})
    hike.stop_stage = None
    enable(hike, "stopping_stage")


def template_has_dependents(db: Session, template_id: UUID, *, lock_stages: bool = False) -> bool:
    stages = select(TrackRoute.id).where(TrackRoute.collection_id == template_id)
    if lock_stages:
        # Prevent a new stage reference while the template row is locked for deletion.
        db.execute(stages.with_for_update()).all()

    hike_refs = select(Hike.id).where(
        or_(
            Hike.track_collection_id == template_id,
            Hike.start_stage.in_(stages),
            Hike.end_stage.in_(stages),
            Hike.stop_stage.in_(stages),
        )
    )
    results = select(StageCompletion.track_id).where(StageCompletion.track_id.in_(stages))

    return bool(db.scalar(select(or_(hike_refs.exists(), results.exists()))))


def retire_superseded_template(db: Session, hike: Hike, previous_id: UUID | None) -> bool:
    """Retire only the former selection of this hike when its dependencies are gone."""
    if previous_id is None or hike.track_collection_id == previous_id:
        return False

    previous = db.scalar(
        select(TrackCollection)
        .where(TrackCollection.id == previous_id, TrackCollection.hike_id == hike.id)
        .with_for_update()
    )
    if previous is None:
        return False

    db.flush()
    if template_has_dependents(db, previous.id, lock_stages=True):
        return False

    db.delete(previous)
    db.flush()

    return True


def release_owned_template(db: Session, hike: Hike) -> None:
    """Free the unique owner slot within the atomic replacement transaction."""
    previous = db.scalar(
        select(TrackCollection).where(TrackCollection.hike_id == hike.id).with_for_update()
    )
    if previous is None:
        return
    if previous.id != hike.track_collection_id:
        raise ValueError(
            "Select your existing hike-specific template or delete it before uploading another."
        )

    reset_stage_results(db, hike)
    hike.start_stage = hike.end_stage = hike.track_collection_id = None
    hike.route_direction = None
    if not retire_superseded_template(db, hike, previous.id):
        raise ValueError(
            "The hike-specific template is still required by another route or stage result."
        )


def apply_route_scope(
    db: Session,
    hike: Hike,
    itinerary: Itinerary | None,
    start_stage: UUID | None,
    end_stage: UUID | None,
) -> None:
    direction = None
    stage_ids: set[UUID] = set()
    if itinerary:
        direction = itinerary.direction
        stage_ids = {stage.id for stage in itinerary.stages}

    if hike.stop_stage is not None and hike.stop_stage not in stage_ids:
        hike.stop_stage = None
        enable(hike, "stopping_stage")
    if (hike.start_stage, hike.end_stage, hike.route_direction) != (
        start_stage,
        end_stage,
        direction,
    ):
        db.execute(
            delete(StageCompletion).where(
                StageCompletion.hike_id == hike.id,
                StageCompletion.track_id.not_in(stage_ids),
            )
        )

    hike.start_stage = start_stage
    hike.end_stage = end_stage
    hike.route_direction = direction
    identities = {str(stage_id) for stage_id in stage_ids}
    set_retained_stage_results(
        hike,
        {key: value for key, value in retained_stage_results(hike).items() if key in identities},
    )
