"""Resolve stage completion from the first accepted projection at each endpoint."""

from collections.abc import Iterable
from datetime import date, datetime
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, model_validator
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from knut_vandrar_backend.hikes.automation import retained_stage_results, set_retained_stage_results
from knut_vandrar_backend.hikes.lifecycle import hike_zone
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.stage import StageCompletion, StageState
from knut_vandrar_backend.models.tracking import ObservationSource
from knut_vandrar_backend.tracking.garmin import Fix, utc
from knut_vandrar_backend.tracking.match import Projection, match
from knut_vandrar_backend.tracking.routes import CompiledRoute, finish_offset


class StageOverride(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: StageState | None = None
    completion_date: date | None = None
    completion_at: AwareDatetime | None = None

    @model_validator(mode="after")
    def validate_date(self) -> "StageOverride":
        if self.completion_date is not None and self.completion_at is not None:
            raise ValueError("Provide either a completion date or a timestamp")
        if (
            self.completion_date is not None or self.completion_at is not None
        ) and self.status != "completed":
            raise ValueError("Only a completed stage can have a completion date or timestamp")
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


class AdminStageRead(StageRead):
    automatic_date: date | None = None
    override: StageOverride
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
    gpx = project_crossings(route, recorded)
    tracker = project_crossings(route, inreach)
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
            if automatic_at is None and hike.status != HikeStatus.COMPLETED:
                continue
            row = StageCompletion(hike_id=hike.id, track_id=track_id)
            db.add(row)
        row.recorded_crossing_at = gpx.get(track_id)
        row.inreach_crossing_at = tracker.get(track_id)
        row.inreach_source = source if row.inreach_crossing_at is not None else None
        row.automatic_at = automatic_at
        if (
            hike.status == HikeStatus.COMPLETED
            and automatic_at is None
            and row.override_status is None
        ):
            row.completed_without_crossing = True
        if automatic_at is not None or hike.status == HikeStatus.COMPLETED:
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
                select(StageCompletion).where(
                    StageCompletion.hike_id == hike.id,
                    StageCompletion.track_id.in_(stage.track_id for stage in route.stages),
                )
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
        fallback = replay_crossings is None and (
            hike_completed or bool(row and row.completed_without_crossing)
        )
        automatic_status = "completed" if automatic_at is not None or fallback else "pending"
        automatic_source = None
        if row and row.recorded_crossing_at is not None:
            automatic_source = "recorded"
        elif row and row.inreach_crossing_at is not None:
            automatic_source = row.inreach_source
        elif fallback and automatic_at is None:
            automatic_source = "completed_hike"

        override = (
            StageOverride(
                status=row.override_status,
                completion_date=row.override_date,
                completion_at=utc(row.override_at) if row.override_at is not None else None,
            )
            if row
            else StageOverride()
        )
        effective = override
        if override.status is None and automatic_source is None and str(stage.track_id) in retained:
            effective = StageOverride.model_validate(retained[str(stage.track_id)])
        completion_at = effective.completion_at if effective.status is not None else automatic_at
        completion_date = (
            completion_at.astimezone(zone).date()
            if completion_at is not None and zone is not None
            else effective.completion_date
        )
        results.append(
            AdminStageRead.model_validate(
                {
                    **vars(stage),
                    "status": effective.status or automatic_status,
                    "automatic_status": automatic_status,
                    "automatic_at": automatic_at,
                    "automatic_source": automatic_source,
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
        completion_at=stage.completion_at,
        completion_date=stage.completion_date if stage.completion_at is None else None,
    )


def apply_stage_overrides(
    db: Session, hike: Hike, updates: list[tuple[AdminStageRead, StageOverride]]
) -> None:
    if not updates:
        return
    retained = retained_stage_results(hike)
    for stage, override in updates:
        track_id = str(stage.track_id)
        if (
            override.status is None
            and stage.automatic_source is None
            and stage.override.status is not None
        ):
            retained[track_id] = current_result(stage).model_dump(mode="json")
        elif override.status is not None or stage.automatic_source is not None:
            retained.pop(track_id, None)
    set_retained_stage_results(hike, retained)
    save_overrides(db, hike.id, [(stage.track_id, override) for stage, override in updates])


def save_overrides(db: Session, hike_id: UUID, updates: list[tuple[UUID, StageOverride]]) -> None:
    statement = insert(StageCompletion).values(
        [
            {
                "hike_id": hike_id,
                "track_id": track_id,
                "override_status": override.status,
                "override_date": override.completion_date,
                "override_at": override.completion_at,
            }
            for track_id, override in updates
        ]
    )
    db.execute(
        statement.on_conflict_do_update(
            index_elements=[StageCompletion.hike_id, StageCompletion.track_id],
            set_={
                key: statement.excluded[key]
                for key in ("override_status", "override_date", "override_at")
            },
        )
    )


def set_override(db: Session, hike_id: UUID, track_id: UUID, override: StageOverride) -> None:
    save_overrides(db, hike_id, [(track_id, override)])
