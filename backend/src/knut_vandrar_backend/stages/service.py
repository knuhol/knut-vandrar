"""Resolve stage completion from the first accepted projection at each endpoint."""

from collections.abc import Iterable
from datetime import date, datetime
from types import SimpleNamespace
from typing import Any
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, model_validator
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from knut_vandrar_backend.hikes.automation import (
    GROUPS,
    STAGE_GROUPS,
    retained_stage_results,
    set_retained_stage_results,
    view_groups,
)
from knut_vandrar_backend.hikes.lifecycle import hike_zone
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.stage import StageCompletion, StageState
from knut_vandrar_backend.models.tracking import ObservationSource
from knut_vandrar_backend.tracking.garmin import Fix, utc
from knut_vandrar_backend.tracking.match import Projection, match
from knut_vandrar_backend.tracking.routes import CompiledRoute, finish_offset
from knut_vandrar_backend.tracks.itinerary import RouteScopeError, select_itinerary
from knut_vandrar_backend.tracks.service import stages_for


class StageOverride(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: StageState | None = None
    completion_documented: bool = False
    completion_date: date | None = None
    completion_at: AwareDatetime | None = None

    @model_validator(mode="after")
    def validate_date(self) -> "StageOverride":
        if self.completion_date is not None and self.completion_at is not None:
            raise ValueError("Provide either a completion date or a timestamp")
        if (
            self.completion_date is not None or self.completion_at is not None
        ) and not self.completion_documented:
            if "completion_documented" in self.model_fields_set:
                raise ValueError("A manual date or time requires manual documentation")
            self.completion_documented = True
        if self.completion_at is not None:
            try:
                self.completion_at = utc(self.completion_at)
            except OverflowError as exc:
                raise ValueError("Completion timestamp is out of range") from exc
        return self


class StageStatus(BaseModel):
    status: StageState
    completion_date: date | None = None
    completion_at: datetime | None = None


class StageRead(StageStatus):
    track_id: UUID
    number: str
    label: str | None = None
    route_name: str | None = None
    start: str | None
    end: str | None
    distance_metres: float
    ascent_metres: float | None
    descent_metres: float | None
    first_line: int
    last_line: int


class StageWand(BaseModel):
    fields: list[str]
    potential_sources: list[str]
    enabled: bool
    source: str | None
    alternatives: dict[str, list[str | None]]


class AdminStageRead(StageRead):
    automatic_date: date | None = None
    override: StageOverride
    automation: dict[str, StageWand]
    automatic_status: StageState
    automatic_at: datetime | None = None
    automatic_source: str | None = None
    recorded_crossing_at: datetime | None = None
    inreach_crossing_at: datetime | None = None
    inreach_source: str | None = None


def crossings(route: CompiledRoute, projections: Iterable[Projection]) -> dict[UUID, datetime]:
    result: dict[UUID, datetime] = {}
    remaining = iter(route.stages)
    stage = next(remaining, None)
    for projection in projections:
        progress = (
            route.index.total
            if finish_offset(route, projection) is not None
            else projection.distance
        )
        while stage is not None and progress >= stage.endpoint_metres:
            result[stage.track_id] = projection.fix.recorded_at
            stage = next(remaining, None)
        if stage is None:
            break
    return result


def project_crossings(route: CompiledRoute, fixes: list[Fix]) -> dict[UUID, datetime]:
    if not route.stages or not fixes:
        return {}
    accepted: list[Projection] = []
    match(route.index, fixes, backtracking=False, accepted=accepted)
    return crossings(route, accepted)


def reconcile(
    db: Session,
    hike: Hike,
    route: CompiledRoute,
    recorded: list[Fix],
    inreach: list[Fix],
    source: ObservationSource,
) -> None:
    apply_crossings(
        db,
        hike,
        route,
        project_crossings(route, recorded),
        project_crossings(route, inreach),
        source,
    )


def apply_crossings(
    db: Session,
    hike: Hike,
    route: CompiledRoute,
    gpx: dict[UUID, datetime],
    tracker: dict[UUID, datetime],
    source: ObservationSource,
) -> None:
    rows = {
        row.track_id: row
        for row in db.scalars(select(StageCompletion).where(StageCompletion.hike_id == hike.id))
    }
    retained = retained_stage_results(hike)
    for stage in route.stages:
        track_id = stage.track_id
        row = rows.get(track_id)
        automatic_at = gpx.get(track_id) or tracker.get(track_id)
        if row is None:
            if automatic_at is None:
                continue
            row = StageCompletion(hike_id=hike.id, track_id=track_id)
            db.add(row)
        row.recorded_crossing_at = gpx.get(track_id)
        row.inreach_crossing_at = tracker.get(track_id)
        row.inreach_source = source if row.inreach_crossing_at is not None else None
        row.automatic_at = automatic_at
        if automatic_at is not None:
            retained.pop(str(track_id), None)
    set_retained_stage_results(hike, retained)


def read_stages(
    db: Session,
    hike: Hike,
    route: CompiledRoute,
    *,
    replay_crossings: dict[UUID, datetime] | None = None,
) -> list[AdminStageRead]:
    if not route.stages:
        return []
    rows = (
        {
            row.track_id: row
            for row in db.scalars(
                select(StageCompletion)
                .where(
                    StageCompletion.hike_id == hike.id,
                    StageCompletion.track_id.in_(stage.track_id for stage in route.stages),
                )
                .execution_options(populate_existing=True)
            )
        }
        if replay_crossings is None
        else {}
    )
    hike_completed = replay_crossings is None and hike.status == HikeStatus.COMPLETED
    zone = hike_zone(hike)
    results = []
    retained = retained_stage_results(hike) if replay_crossings is None else {}
    for stage in route.stages:
        row = rows.get(stage.track_id)
        automatic_at = row.automatic_at if row else None
        if replay_crossings is not None:
            automatic_at = replay_crossings.get(stage.track_id)
        if automatic_at is not None:
            automatic_at = utc(automatic_at)
        automatic_date = automatic_at.astimezone(zone).date() if automatic_at and zone else None
        automatic_status = "completed" if automatic_at is not None else "pending"
        recorded = utc(row.recorded_crossing_at) if row and row.recorded_crossing_at else None
        inreach = utc(row.inreach_crossing_at) if row and row.inreach_crossing_at else None
        source = "recorded" if recorded else row.inreach_source if row and inreach else None
        candidates = {}
        if recorded is not None:
            candidates["recorded"] = recorded
        if inreach is not None and row and row.inreach_source:
            candidates[row.inreach_source] = inreach

        override = (
            StageOverride(
                status=row.override_status,
                completion_documented=row.completion_documented,
                completion_date=row.override_date,
                completion_at=utc(row.override_at) if row.override_at is not None else None,
            )
            if row
            else StageOverride()
        )
        retained_result = StageOverride.model_validate(retained.get(str(stage.track_id), {}))
        status = (
            "completed"
            if hike_completed
            else (
                override.status
                or (retained_result.status if automatic_at is None else None)
                or automatic_status
            )
        )
        if override.completion_documented:
            completion_at, completion_date = override.completion_at, override.completion_date
        elif automatic_at is not None:
            completion_at, completion_date = automatic_at, automatic_date
        else:
            completion_at, completion_date = (
                retained_result.completion_at,
                retained_result.completion_date,
            )
        if completion_at and zone:
            completion_date = completion_at.astimezone(zone).date()
        automation = view_groups(
            SimpleNamespace(
                automation={
                    "stage_status": {
                        "enabled": override.status is None,
                        "source": "manual" if override.status else source,
                        "alternatives": {name: ["completed"] for name in candidates},
                    },
                    "stage_completion": {
                        "enabled": not override.completion_documented,
                        "source": "manual" if override.completion_documented else source,
                        "alternatives": {
                            name: [None, timestamp.isoformat()]
                            for name, timestamp in candidates.items()
                        },
                    },
                }
            ),
            ("stage_completion",) if hike_completed else STAGE_GROUPS,
        )
        results.append(
            AdminStageRead.model_validate(
                {
                    **vars(stage),
                    "status": status,
                    "automation": automation,
                    "automatic_status": automatic_status,
                    "automatic_at": automatic_at,
                    "automatic_source": source,
                    "recorded_crossing_at": utc(row.recorded_crossing_at)
                    if row and row.recorded_crossing_at
                    else None,
                    "inreach_crossing_at": utc(row.inreach_crossing_at)
                    if row and row.inreach_crossing_at
                    else None,
                    "inreach_source": row.inreach_source if row else None,
                    "completion_date": completion_date,
                    "completion_at": completion_at,
                    "override": override,
                    "automatic_date": automatic_date,
                }
            )
        )
    return results


def current_result(stage: AdminStageRead) -> StageOverride:
    return StageOverride(
        status=stage.status,
        completion_documented=True,
        completion_at=stage.completion_at,
        completion_date=stage.completion_date if stage.completion_at is None else None,
    )


def bulk_override(stage: AdminStageRead, enabled: bool) -> StageOverride:
    current = current_result(stage)
    changes: dict[str, Any] = {}
    for group, state in stage.automation.items():
        if enabled == state.enabled:
            continue
        for field in GROUPS[group].fields:
            changes[field] = None if enabled else getattr(current, field)
        if group == "stage_completion":
            changes["completion_documented"] = not enabled
    return stage.override.model_copy(update=changes)


def resolve_completed_status(db: Session, hike: Hike) -> None:
    if hike.status != HikeStatus.COMPLETED or hike.track_collection_id is None:
        return
    try:
        route = select_itinerary(
            stages_for(db, hike.track_collection_id),
            hike.start_stage,
            hike.end_stage,
            hike.route_direction,
        )
    except RouteScopeError:
        return  # An incomplete draft can lack a selected itinerary.

    selected = tuple(stage.id for stage in route.stages)
    db.execute(
        update(StageCompletion)
        .where(
            StageCompletion.hike_id == hike.id,
            StageCompletion.track_id.in_(selected),
            StageCompletion.override_status == "pending",
        )
        .values(override_status="completed")
    )
    retained = retained_stage_results(hike)
    for track_id in selected:
        if entry := retained.get(str(track_id)):
            entry = {key: value for key, value in entry.items() if key != "status"}
            if any(value is not None for value in entry.values()):
                retained[str(track_id)] = entry
            else:
                retained.pop(str(track_id), None)
    set_retained_stage_results(hike, retained)


def apply_stage_overrides(
    db: Session, hike: Hike, updates: list[tuple[AdminStageRead, StageOverride]]
) -> None:
    if not updates:
        return
    retained = retained_stage_results(hike)
    for stage, override in updates:
        track_id = str(stage.track_id)
        previous = stage.override
        entry = dict(retained.get(track_id, {}))
        result = current_result(stage)
        if override.status is not None or stage.automatic_source:
            entry.pop("status", None)
        elif previous.status is not None:
            entry["status"] = result.status
        if override.completion_documented or stage.automatic_source:
            entry.pop("completion_date", None)
            entry.pop("completion_at", None)
        elif previous.completion_documented:
            effective = result.model_dump(mode="json")
            entry.update({field: effective[field] for field in GROUPS["stage_completion"].fields})
        if entry:
            retained[track_id] = entry
        else:
            retained.pop(track_id, None)
    set_retained_stage_results(hike, retained)
    values = [
        {
            "hike_id": hike.id,
            "track_id": stage.track_id,
            "override_status": override.status,
            "completion_documented": override.completion_documented,
            "override_date": override.completion_date,
            "override_at": override.completion_at,
        }
        for stage, override in updates
    ]
    statement = insert(StageCompletion).values(values)
    db.execute(
        statement.on_conflict_do_update(
            index_elements=[StageCompletion.hike_id, StageCompletion.track_id],
            set_={
                key: statement.excluded[key]
                for key in (
                    "override_status",
                    "completion_documented",
                    "override_date",
                    "override_at",
                )
            },
        )
    )
