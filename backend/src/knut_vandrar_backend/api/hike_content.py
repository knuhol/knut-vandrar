"""Assemble the route, editorial checks and authored sections of a hike response."""

from datetime import datetime
from typing import TypedDict

from pydantic import TypeAdapter
from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.authored import read_authored
from knut_vandrar_backend.api.schemas.location import AchievementRead
from knut_vandrar_backend.hikes.automation import HIKE_GROUPS, view_groups
from knut_vandrar_backend.hikes.lifecycle import TERMINAL, optional_instant, overnights_applicable
from knut_vandrar_backend.hikes.publication import publication_issues
from knut_vandrar_backend.hikes.reconcile import selected_route
from knut_vandrar_backend.hikes.values import InfoCard
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike, HikeInfoCard
from knut_vandrar_backend.models.location import HikeAchievement
from knut_vandrar_backend.models.reference import InfoCardType
from knut_vandrar_backend.tracks.itinerary import select_itinerary
from knut_vandrar_backend.tracks.service import stage_fields, stages_for


class EditorFields(TypedDict):
    initial_status: HikeStatus | None
    automation: dict[str, dict[str, object]]
    automation_conflicts: list[dict[str, object]]
    tracking_start_at: datetime | None
    tracking_end_at: datetime | None
    overnights_applicable: bool | None
    publication_blockers: list[dict[str, object]]


def editor_fields(db: Session, hike: Hike, *, admin: bool) -> EditorFields:
    """Preserve the public response shape without reading tracking history or editorial checks."""
    if not admin:
        return EditorFields(
            initial_status=None,
            automation={},
            automation_conflicts=[],
            tracking_start_at=None,
            tracking_end_at=None,
            overnights_applicable=None,
            publication_blockers=[],
        )

    active_groups = []
    for group in HIKE_GROUPS:
        if group == "overnight_register" and (
            hike.status not in TERMINAL or hike.time_zone is None
        ):
            continue
        if (
            group in {"stopping_stage", "stopping_coordinates"}
            and hike.status != HikeStatus.ABORTED
        ):
            continue

        active_groups.append(group)

    conflicts = (hike.automation or {}).get("conflict", {})

    return EditorFields(
        initial_status=hike.initial_status,
        automation=view_groups(hike, tuple(active_groups)),
        automation_conflicts=conflicts.get("issues", []),
        tracking_start_at=optional_instant(hike.tracking_start_at),
        tracking_end_at=optional_instant(hike.tracking_end_at),
        overnights_applicable=overnights_applicable(hike),
        publication_blockers=publication_issues(db, hike),
    )


def stage_numbers(db: Session, hike: Hike, *, actual_stop: bool) -> tuple[str | None, str | None]:
    """Show the selected span in the editor and end an aborted public route at its stop."""
    if not hike.track_collection_id or not hike.route_direction:
        return None, None

    itinerary = select_itinerary(
        stages_for(db, hike.track_collection_id),
        hike.start_stage,
        hike.end_stage,
        hike.route_direction,
    )
    stages = itinerary.stages
    if not stages or (len(stages) == 1 and not actual_stop):
        return None, None

    first = stage_fields(stages[0])["stage"]
    if not actual_stop:
        return first, stage_fields(stages[-1])["stage"]

    stopping_stage = hike.stop_stage
    if stopping_stage is None and hike.stop_latitude is not None:
        route = selected_route(db, hike)
        if route:
            stopping_stage = route.matched_stop_stage

    for stage in stages:
        if stage.id == stopping_stage:
            return first, stage_fields(stage)["stage"]

    return first, None


def info_cards(db: Session, hike: Hike) -> list[InfoCard]:
    if hike.status in {HikeStatus.PLANNED, HikeStatus.ONGOING}:
        order = InfoCardType.sort_order_active
    else:
        order = InfoCardType.sort_order_finished

    query = (
        select(HikeInfoCard)
        .join(InfoCardType, HikeInfoCard.type == InfoCardType.type)
        .where(HikeInfoCard.hike_id == hike.id)
        .order_by(order, HikeInfoCard.sort_order, HikeInfoCard.id)
    )
    adapter = TypeAdapter(InfoCard)

    return [adapter.validate_python(item.data) for item in db.scalars(query)]


def achievements(db: Session, hike: Hike, locale: str) -> list[AchievementRead]:
    query = (
        select(HikeAchievement)
        .where(HikeAchievement.hike_id == hike.id)
        .order_by(HikeAchievement.sort_order, HikeAchievement.id)
    )
    items = []
    for row in db.scalars(query):
        content = read_authored(db, "achievement", row, locale)
        items.append(AchievementRead.model_validate(content))

    return items
