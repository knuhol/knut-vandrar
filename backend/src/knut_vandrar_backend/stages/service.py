"""Resolve stage completion from the first accepted projection at each endpoint."""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime
from types import SimpleNamespace
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo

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
from knut_vandrar_backend.hikes.lifecycle import hike_zone, optional_instant
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.stage import StageCompletion, StageState
from knut_vandrar_backend.models.tracking import ObservationSource
from knut_vandrar_backend.stages.route import Stage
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
        if finish_offset(route, projection) is not None:
            progress = route.index.total
        else:
            progress = projection.distance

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

        if row.inreach_crossing_at is not None:
            row.inreach_source = source
        else:
            row.inreach_source = None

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

    rows: dict[UUID, StageCompletion] = {}
    retained: dict[str, Any] = {}
    if replay_crossings is None:
        query = (
            select(StageCompletion)
            .where(
                StageCompletion.hike_id == hike.id,
                StageCompletion.track_id.in_(stage.track_id for stage in route.stages),
            )
            .execution_options(populate_existing=True)
        )
        rows = {row.track_id: row for row in db.scalars(query)}
        retained = retained_stage_results(hike)

    hike_completed = replay_crossings is None and hike.status == HikeStatus.COMPLETED
    zone = hike_zone(hike)
    results = []
    for stage in route.stages:
        row = rows.get(stage.track_id)
        evidence = _crossing_evidence(row)
        if replay_crossings is not None:
            evidence = _Crossings(automatic=optional_instant(replay_crossings.get(stage.track_id)))

        override = _manual_override(row)
        previous = StageOverride.model_validate(retained.get(str(stage.track_id), {}))
        results.append(
            _stage_result(stage, evidence, override, previous, zone, hike_completed=hike_completed)
        )

    return results


@dataclass(frozen=True)
class _Crossings:
    automatic: datetime | None = None
    recorded: datetime | None = None
    inreach: datetime | None = None
    inreach_source: str | None = None

    @property
    def source(self) -> str | None:
        if self.recorded is not None:
            return "recorded"
        if self.inreach is not None:
            return self.inreach_source

        return None


def _crossing_evidence(row: StageCompletion | None) -> _Crossings:
    if row is None:
        return _Crossings()

    return _Crossings(
        automatic=optional_instant(row.automatic_at),
        recorded=optional_instant(row.recorded_crossing_at),
        inreach=optional_instant(row.inreach_crossing_at),
        inreach_source=row.inreach_source,
    )


def _manual_override(row: StageCompletion | None) -> StageOverride:
    if row is None:
        return StageOverride()

    return StageOverride(
        status=row.override_status,
        completion_documented=row.completion_documented,
        completion_date=row.override_date,
        completion_at=optional_instant(row.override_at),
    )


def _stage_result(
    stage: Stage,
    evidence: _Crossings,
    override: StageOverride,
    previous: StageOverride,
    zone: ZoneInfo | None,
    *,
    hike_completed: bool,
) -> AdminStageRead:
    """Closing a hike forces stage status, but never invents a completion time."""
    automatic_date = None
    automatic_status: StageState = "pending"
    if evidence.automatic is not None:
        automatic_status = "completed"
        if zone:
            automatic_date = evidence.automatic.astimezone(zone).date()

    if hike_completed:
        status: StageState = "completed"
    elif override.status:
        status = override.status
    elif evidence.automatic is None and previous.status:
        status = previous.status
    else:
        status = automatic_status

    if override.completion_documented:
        completion_at, completion_date = override.completion_at, override.completion_date
    elif evidence.automatic is not None:
        completion_at, completion_date = evidence.automatic, automatic_date
    else:
        completion_at, completion_date = previous.completion_at, previous.completion_date

    if completion_at and zone:
        completion_date = completion_at.astimezone(zone).date()

    return AdminStageRead.model_validate(
        {
            **vars(stage),
            "status": status,
            "completion_date": completion_date,
            "completion_at": completion_at,
            "override": override,
            "automatic_status": automatic_status,
            "automatic_at": evidence.automatic,
            "automatic_date": automatic_date,
            "automatic_source": evidence.source,
            "recorded_crossing_at": evidence.recorded,
            "inreach_crossing_at": evidence.inreach,
            "inreach_source": evidence.inreach_source,
            "automation": _stage_automation(evidence, override, hike_completed=hike_completed),
        }
    )


def _stage_automation(
    evidence: _Crossings, override: StageOverride, *, hike_completed: bool
) -> dict[str, dict[str, Any]]:
    candidates = {}
    if evidence.recorded is not None:
        candidates["recorded"] = evidence.recorded
    if evidence.inreach is not None and evidence.inreach_source:
        candidates[evidence.inreach_source] = evidence.inreach

    status_source = completion_source = evidence.source
    if override.status:
        status_source = "manual"
    if override.completion_documented:
        completion_source = "manual"

    groups: tuple[str, ...] = STAGE_GROUPS
    if hike_completed:
        groups = ("stage_completion",)

    state = SimpleNamespace(
        automation={
            "stage_status": {
                "enabled": override.status is None,
                "source": status_source,
                "alternatives": {name: ["completed"] for name in candidates},
            },
            "stage_completion": {
                "enabled": not override.completion_documented,
                "source": completion_source,
                "alternatives": {
                    name: [None, timestamp.isoformat()] for name, timestamp in candidates.items()
                },
            },
        }
    )

    return view_groups(state, groups)


def current_result(stage: AdminStageRead) -> StageOverride:
    completion_date = None
    if stage.completion_at is None:
        completion_date = stage.completion_date

    return StageOverride(
        status=stage.status,
        completion_documented=True,
        completion_at=stage.completion_at,
        completion_date=completion_date,
    )


def bulk_override(stage: AdminStageRead, enabled: bool) -> StageOverride:
    current = current_result(stage)
    changes: dict[str, Any] = {}
    for group, state in stage.automation.items():
        if enabled == state.enabled:
            continue

        for field in GROUPS[group].fields:
            if enabled:
                changes[field] = None
            else:
                changes[field] = getattr(current, field)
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
