"""Contextual editing, editorial queues and explicit paid model requests."""

from datetime import UTC, datetime
from typing import Annotated, Literal, cast
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import String, case, func, or_, select, tuple_
from sqlalchemy import cast as sql_cast
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.auth import require_admin_auth
from knut_vandrar_backend.api.editing import require_draft_owner
from knut_vandrar_backend.api.schemas.pagination import Page
from knut_vandrar_backend.api.schemas.translation import (
    FieldTranslationRead,
    FieldTranslationWrite,
    TranslationOwnerRead,
)
from knut_vandrar_backend.database.dependencies import get_db
from knut_vandrar_backend.models.translation import TranslationConfiguration, TranslationJob
from knut_vandrar_backend.translations.configuration import missing_policy, policy_for
from knut_vandrar_backend.translations.editorial import editorial_items
from knut_vandrar_backend.translations.field_queue import (
    WorkloadExpanded,
    eligible,
    enqueue,
    enqueue_model,
)
from knut_vandrar_backend.translations.fields import (
    FIELDS,
    FIELDS_BY_OWNER,
    STORES,
    TARGETS,
    TargetLocale,
    TextField,
    describe_owner,
    present,
)
from knut_vandrar_backend.translations.lifecycle import (
    Unit,
    active_unit,
    apply_action,
    lock_owner,
    read_unit,
)

DatabaseSession = Annotated[Session, Depends(get_db)]
router = APIRouter(
    prefix="/api/translations", tags=["translations"], dependencies=[Depends(require_admin_auth)]
)


@router.get(
    "/fields/{kind}/{name}/{owner_id}",
    dependencies=[Depends(require_admin_auth)],
    openapi_extra={"x-admin-only": True},
)
def get_field_translations(
    kind: str, name: str, owner_id: UUID, db: DatabaseSession
) -> list[FieldTranslationRead]:
    field = require_field(f"{kind}.{name}")
    owner_model = STORES[field.owner].editor_owner
    if db.get(owner_model, owner_id) is None:
        raise HTTPException(404, "Translation owner not found")
    return [field_read(db, read_unit(db, field, owner_id, locale)) for locale in TARGETS]


@router.patch("/fields/{kind}/{name}/{owner_id}/{locale}")
def update_field_translation(
    kind: str,
    name: str,
    owner_id: UUID,
    locale: TargetLocale,
    payload: FieldTranslationWrite,
    db: DatabaseSession,
    draft_owner: UUID | None = None,
) -> FieldTranslationRead:
    field = require_field(f"{kind}.{name}")
    require_draft_owner(db, draft_owner, draft_owner)
    entity = lock_owner(db, field, owner_id)
    if entity is None:
        raise HTTPException(404, "Translation owner not found")
    require_draft_owner(
        db,
        draft_owner,
        STORES[field.owner].hike_id(entity),
    )
    unit = read_unit(db, field, owner_id, locale)
    unit.require_context(
        payload.source_revision, payload.source_fingerprint, payload.target_revision
    )
    if (
        payload.action == "save"
        and not present(payload.text)
        and unit.protected
        and not payload.confirm_protected_removal
    ):
        raise HTTPException(409, {"code": "protected_translation_removal", "field": field.key})
    apply_action(db, unit, payload.action, payload.text)
    result = field_read(db, read_unit(db, field, owner_id, locale))
    db.commit()
    return result


def require_field(field_type: str) -> TextField:
    field = FIELDS.get(field_type)
    if field is None:
        raise HTTPException(404, "Unknown translation field")
    return field


def field_read(db: Session, unit: Unit) -> FieldTranslationRead:
    data = FieldTranslationRead.from_unit(unit)
    policy = policy_for(db, unit.field)
    data.missing_policy = missing_policy(policy)
    data.configuration_id = policy.configuration_id
    data.protection_locked = active_unit(db, unit)
    if eligible(unit) and policy.configuration_id is not None:
        job = db.scalar(
            select(TranslationJob)
            .where(
                TranslationJob.field_type == unit.field.key,
                TranslationJob.entity_id == unit.owner_id,
                TranslationJob.target_locale == unit.locale,
                TranslationJob.source_fingerprint == unit.source_fingerprint,
                TranslationJob.source_token.is_not_distinct_from(unit.source_revision),
                TranslationJob.target_token.is_not_distinct_from(unit.revision),
            )
            .order_by(TranslationJob.created_at.desc(), TranslationJob.id.desc())
            .limit(1)
        )
        if job is not None and job.status in ("queued", "running", "failed"):
            data.processing = job.status  # type: ignore[assignment]
            data.failure = job.last_error if job.status == "failed" else None
    return data


class ModelCount(BaseModel):
    model: str
    count: int


class EditorialCounts(BaseModel):
    ai: int
    manual: int
    review: int
    models: list[ModelCount]
    credit: Literal["unavailable"] = "unavailable"


class EditorialItem(FieldTranslationRead):
    key: str
    owner: TranslationOwnerRead


class EditorialFocus(BaseModel):
    item: EditorialItem | None
    previous: str | None
    next: str | None
    position: int | None
    total: int


class ModelRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    model: str = Field(min_length=1, max_length=120)
    confirm_paid: Literal[True]


class BatchRequest(ModelRequest):
    authorized_count: int = Field(ge=1)


class RetryRequest(ModelRequest):
    confirm_additional_charge: Literal[True]


class Submission(BaseModel):
    queued: int
    skipped: int


class ModelProgress(BaseModel):
    model: str
    submission_id: UUID
    counts: dict[str, int]


class JobRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    field_type: str | None
    entity_id: UUID
    entity_type: str
    owner: TranslationOwnerRead | None = None
    submission_id: UUID | None
    current_submission: bool = False
    target_locale: str
    model: str | None
    status: str
    attempts: int
    available_at: datetime
    updated_at: datetime
    failure_code: str | None
    last_error: str | None
    retry_model: str | None = None


class ProcessingRead(BaseModel):
    models: list[ModelProgress]
    jobs: Page[JobRead]


@router.get("/editorial-counts", openapi_extra={"x-admin-only": True})
def editorial_counts(db: DatabaseSession) -> EditorialCounts:
    items = editorial_items(db.get_bind().dialect.name)
    counts = {"ai": 0, "manual": 0, "review": 0}
    models = []
    for queue, model, count in db.execute(
        select(items.c.queue, items.c.model, func.count())
        .where(
            items.c.queue.is_not(None),
        )
        .group_by(items.c.queue, items.c.model)
        .order_by(items.c.model)
    ):
        counts[queue] += count
        if queue == "ai" and model is not None:
            models.append(ModelCount(model=model, count=count))
    return EditorialCounts(
        ai=counts["ai"], manual=counts["manual"], review=counts["review"], models=models
    )


@router.get("/editorial/{queue}", openapi_extra={"x-admin-only": True})
def editorial_focus(
    queue: Literal["manual", "review"],
    db: DatabaseSession,
    focus: str | None = None,
) -> EditorialFocus:
    items = editorial_items(db.get_bind().dialect.name)
    columns = (items.c.field_type, items.c.owner_id, items.c.locale)
    key = columns[0] + ":" + sql_cast(columns[1], String) + ":" + columns[2]
    ranked = (
        select(
            *columns, key.label("key"), func.row_number().over(order_by=columns).label("position")
        )
        .where(items.c.queue == queue)
        .cte("queue_items")
    )
    ordered = (ranked.c.field_type, ranked.c.owner_id, ranked.c.locale)
    count = select(func.count()).select_from(ranked).scalar_subquery()
    if focus is None:
        selected = select(ranked).where(ranked.c.position == 1).subquery()
        previous = select(ranked.c.key).where(ranked.c.position == 0).scalar_subquery()
        next_key = select(ranked.c.key).where(ranked.c.position == 2).scalar_subquery()
    else:
        try:
            field_type, owner, locale = focus.split(":")
            cursor = (field_type, UUID(owner), locale)
        except ValueError as exc:
            raise HTTPException(422, "Invalid translation identity") from exc
        if field_type not in FIELDS or locale not in TARGETS:
            raise HTTPException(422, "Invalid translation identity")
        selected = select(ranked).where(tuple_(*ordered) == tuple_(*cursor)).subquery()
        previous = (
            select(ranked.c.key)
            .where(tuple_(*ordered) < tuple_(*cursor))
            .order_by(ranked.c.position.desc())
            .limit(1)
            .scalar_subquery()
        )
        next_key = (
            select(ranked.c.key)
            .where(tuple_(*ordered) > tuple_(*cursor))
            .order_by(ranked.c.position)
            .limit(1)
            .scalar_subquery()
        )
    summary = select(
        count.label("total"), previous.label("previous"), next_key.label("following")
    ).subquery()
    row = db.execute(select(summary, selected).outerjoin(selected, summary.c.total > 0)).one()
    item = None
    if row.field_type is not None:
        field = FIELDS[row.field_type]
        owner_info = describe_owner(db, field, row.owner_id)
        if owner_info is not None:
            unit = read_unit(db, field, row.owner_id, row.locale)
            item = EditorialItem(
                **field_read(db, unit).model_dump(),
                key=f"{field.key}:{row.owner_id}:{row.locale}",
                owner=TranslationOwnerRead.model_validate(owner_info),
            )
    return EditorialFocus(
        item=item, previous=row.previous, next=row.following, position=row.position, total=row.total
    )


def paid_conflict(db: Session, error: OperationalError) -> None:
    if getattr(error.orig, "pgcode", None) not in {"40P01", "40001"}:
        raise error
    db.rollback()
    raise HTTPException(
        409, "Concurrent changes prevented submission. Refresh and confirm again."
    ) from error


@router.post("/models/submit")
def submit_model(payload: BatchRequest, db: DatabaseSession) -> Submission:
    try:
        queued, skipped = enqueue_model(db, payload.model, payload.authorized_count)
        db.commit()
    except WorkloadExpanded as exc:
        raise HTTPException(
            409, {"code": "workload_expanded", "eligible_count": exc.count, "message": str(exc)}
        ) from exc
    except OperationalError as error:
        paid_conflict(db, error)
        raise
    return Submission(queued=queued, skipped=skipped)


def retry_model(db: Session, job: TranslationJob) -> str | None:
    field = FIELDS.get(job.field_type or "")
    if job.status != "failed" or field is None or job.target_locale not in TARGETS:
        return None
    policy = policy_for(db, field)
    config = (
        db.get(TranslationConfiguration, policy.configuration_id)
        if policy.configuration_id
        else None
    )
    unit = read_unit(db, field, job.entity_id, job.target_locale)
    if config is None or not eligible(unit) or active_unit(db, unit):
        return None
    if (
        db.scalar(select(TranslationJob.id).where(TranslationJob.retry_of == job.id).limit(1))
        is not None
    ):
        return None
    return config.model


@router.get("/processing", openapi_extra={"x-admin-only": True})
def processing(
    db: DatabaseSession,
    limit: Annotated[int, Query(ge=1, le=100)] = 30,
    offset: Annotated[int, Query(ge=0)] = 0,
    scope: Literal["all", "current", "history"] = "all",
) -> ProcessingRead:
    status = case(
        (
            (TranslationJob.status == "queued")
            & (TranslationJob.attempts > 0)
            & (TranslationJob.available_at > datetime.now(UTC)),
            "retry",
        ),
        else_=TranslationJob.status,
    )
    batches = (
        select(
            TranslationJob.model,
            TranslationJob.submission_id,
            func.row_number()
            .over(
                partition_by=TranslationJob.model,
                order_by=(
                    func.max(TranslationJob.created_at).desc(),
                    TranslationJob.submission_id.desc(),
                ),
            )
            .label("position"),
        )
        .where(TranslationJob.submission_id.is_not(None), TranslationJob.model.is_not(None))
        .group_by(TranslationJob.model, TranslationJob.submission_id)
        .subquery()
    )
    models: dict[tuple[str, UUID], dict[str, int]] = {}
    for model, batch, stage, count in db.execute(
        select(TranslationJob.model, TranslationJob.submission_id, status, func.count())
        .join(batches, batches.c.submission_id == TranslationJob.submission_id)
        .where(batches.c.position == 1)
        .group_by(TranslationJob.model, TranslationJob.submission_id, status)
        .order_by(TranslationJob.model)
    ):
        models.setdefault((model, batch), {})[stage] = count
    current = {batch for _, batch in models}
    job_query = select(TranslationJob)
    if scope == "current":
        job_query = job_query.where(TranslationJob.submission_id.in_(current))
    elif scope == "history":
        job_query = job_query.where(
            or_(
                TranslationJob.submission_id.is_(None), TranslationJob.submission_id.not_in(current)
            )
        )
    total = db.scalar(select(func.count()).select_from(job_query.subquery())) or 0
    jobs = []
    for job in db.scalars(
        job_query.order_by(
            case(
                (TranslationJob.status == "failed", 0),
                (TranslationJob.status.in_(("running", "queued")), 1),
                else_=2,
            ),
            TranslationJob.updated_at.desc(),
            TranslationJob.id,
        )
        .limit(limit)
        .offset(offset)
    ):
        data = JobRead.model_validate(job)
        data.current_submission = job.submission_id in current
        data.retry_model = retry_model(db, job)
        field = FIELDS.get(job.field_type or "") or next(
            iter(FIELDS_BY_OWNER.get(job.entity_type, ())), None
        )
        if field is not None and (owner := describe_owner(db, field, job.entity_id)) is not None:
            data.owner = TranslationOwnerRead.model_validate(owner)
        jobs.append(data)
    return ProcessingRead(
        models=[
            ModelProgress(model=model, submission_id=batch, counts=counts)
            for (model, batch), counts in models.items()
        ],
        jobs=Page(items=jobs, limit=limit, offset=offset, total=total),
    )


@router.post("/processing/{job_id}/retry")
def retry_job(job_id: UUID, payload: RetryRequest, db: DatabaseSession) -> Submission:
    job = db.get(TranslationJob, job_id)
    if job is None:
        raise HTTPException(404, "Translation job not found")
    if retry_model(db, job) != payload.model:
        raise HTTPException(409, "This translation is no longer eligible for the confirmed model")
    queued = enqueue(
        db,
        FIELDS[job.field_type or ""],
        job.entity_id,
        cast(TargetLocale, job.target_locale),
        payload.model,
        retry_of=job_id,
    )
    db.commit()
    return Submission(queued=int(queued), skipped=int(not queued))
