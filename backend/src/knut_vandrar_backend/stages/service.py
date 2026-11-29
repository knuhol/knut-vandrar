"""Resolve stage completion from the first accepted projection at each endpoint."""

from collections.abc import Iterable
from datetime import date, datetime
from uuid import UUID
from zoneinfo import ZoneInfo

from pydantic import AwareDatetime, BaseModel, ConfigDict, model_validator
from sqlalchemy import or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.stage import StageCompletion, StageState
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
    name: str | None = None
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
    db: Session, hike: Hike, route: CompiledRoute, fixes: list[Fix], *, authoritative: bool = False
) -> int:
    reached = project_crossings(route, fixes)
    if not reached:
        return 0
    statement = insert(StageCompletion).values(
        [
            {"hike_id": hike.id, "track_id": track_id, "automatic_at": recorded_at}
            for track_id, recorded_at in reached.items()
        ]
    )
    db.execute(
        statement.on_conflict_do_update(
            index_elements=[StageCompletion.hike_id, StageCompletion.track_id],
            set_={"automatic_at": statement.excluded.automatic_at},
            where=None
            if authoritative
            else or_(
                StageCompletion.automatic_at.is_(None),
                statement.excluded.automatic_at < StageCompletion.automatic_at,
            ),
        )
    )
    return len(reached)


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
    zone = ZoneInfo(hike.time_zone)
    results = []
    for stage in route.stages:
        row = rows.get(stage.track_id)
        automatic_at = row.automatic_at if row else None
        if replay_crossings is not None:
            automatic_at = replay_crossings.get(stage.track_id)
        if automatic_at is not None:
            automatic_at = utc(automatic_at)
        automatic_date = automatic_at.astimezone(zone).date() if automatic_at else None
        override = (
            StageOverride(
                status=row.override_status,
                completion_date=row.override_date,
                completion_at=utc(row.override_at) if row.override_at is not None else None,
            )
            if row
            else StageOverride()
        )
        completion_at = override.completion_at if override.status is not None else automatic_at
        completion_date = (
            completion_at.astimezone(zone).date()
            if completion_at is not None
            else override.completion_date
        )
        results.append(
            AdminStageRead.model_validate(
                {
                    **vars(stage),
                    "status": override.status
                    or ("completed" if automatic_at is not None or hike_completed else "pending"),
                    "completion_date": completion_date,
                    "completion_at": completion_at,
                    "override": override,
                    "automatic_date": automatic_date,
                }
            )
        )
    return results


def set_override(db: Session, hike_id: UUID, track_id: UUID, override: StageOverride) -> None:
    values = {
        "override_status": override.status,
        "override_date": override.completion_date,
        "override_at": override.completion_at,
    }
    db.execute(
        insert(StageCompletion)
        .values(hike_id=hike_id, track_id=track_id, **values)
        .on_conflict_do_update(
            index_elements=[StageCompletion.hike_id, StageCompletion.track_id],
            set_=values,
        )
    )
