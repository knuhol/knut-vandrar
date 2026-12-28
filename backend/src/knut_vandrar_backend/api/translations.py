"""Contextual editing, editorial queues and explicit paid model requests."""

from dataclasses import replace
from datetime import UTC, datetime
from typing import Annotated, Any, Literal, cast
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import String, and_, case, func, or_, select, tuple_
from sqlalchemy import cast as sql_cast
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session, aliased

from knut_vandrar_backend.api.auth import require_admin_auth
from knut_vandrar_backend.api.editing import require_draft_owner, require_editorial_completeness
from knut_vandrar_backend.api.location_photo_editing import edit_photo, lock_gallery
from knut_vandrar_backend.api.schemas.pagination import Page
from knut_vandrar_backend.api.schemas.translation import (
    FieldTranslationBatch,
    FieldTranslationRead,
    FieldTranslationWrite,
    TranslationOwnerRead,
)
from knut_vandrar_backend.database.dependencies import get_db
from knut_vandrar_backend.hikes.publication import normalize_discoveries
from knut_vandrar_backend.locations.photos import candidate_id
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location_photo import LocationPhoto
from knut_vandrar_backend.models.photo import Photo
from knut_vandrar_backend.models.translation import TranslationConfiguration, TranslationJob
from knut_vandrar_backend.tracking.discovery import lock_tracking
from knut_vandrar_backend.translations import model_catalog
from knut_vandrar_backend.translations.configuration import policy_for
from knut_vandrar_backend.translations.editing import apply_field_changes
from knut_vandrar_backend.translations.editorial import editorial_instances, editorial_items
from knut_vandrar_backend.translations.field_queue import (
    WorkloadExpanded,
    eligible,
    enqueue,
    enqueue_model,
    settled_legacy_retry,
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
    UNRESOLVED_OUTCOMES,
    Action,
    Unit,
    active_unit,
    editorial_action,
    lock_owner,
    normalize_text,
    read_unit,
)
from knut_vandrar_backend.translations.public import (
    enabled_translation_locales,
)

DatabaseSession = Annotated[Session, Depends(get_db)]
router = APIRouter(
    prefix="/api/translations", tags=["translations"], dependencies=[Depends(require_admin_auth)]
)


class NormalizeTranslation(BaseModel):
    field_type: str
    value: str | None
    saved: str | None = None
    owner_id: UUID | None = None
    locale: TargetLocale | None = None


class NormalizedTranslation(BaseModel):
    value: str | None
    empty: bool
    changed: bool
    action: Action | None = None


@router.post("/normalize")
def normalize_translations(
    inputs: Annotated[list[NormalizeTranslation], Field(min_length=1, max_length=64)],
    db: DatabaseSession,
) -> list[NormalizedTranslation]:
    result = []
    for item in inputs:
        field = require_field(item.field_type)
        value = normalize_text(field, item.value)
        empty = not present(value)
        saved = item.saved
        action = None
        if item.owner_id is not None and item.locale is not None:
            unit = read_unit(db, field, item.owner_id, item.locale)
            unit_data = field_read(db, unit)
            saved = unit.target
            if not unit_data.protection_locked:
                action = editorial_action(unit, value)

        result.append(
            NormalizedTranslation(
                value=value,
                empty=empty,
                changed=value != saved and (not empty or present(saved)),
                action=action,
            )
        )

    return result


@router.get(
    "/fields/{kind}/{name}/{owner_id}",
    dependencies=[Depends(require_admin_auth)],
    openapi_extra={"x-admin-only": True},
)
def get_field_translations(
    kind: str, name: str, owner_id: UUID, db: DatabaseSession, source_id: UUID | None = None
) -> list[FieldTranslationRead]:
    field = require_field(f"{kind}.{name}")
    owner_model = STORES[field.owner].editor_owner
    if db.get(owner_model, owner_id) is None:
        if kind == "location_photo" and source_id:
            source = db.get(Photo, source_id)
            if source:
                hike = db.get_one(Hike, source.hike_id)
                if hike.location_id and candidate_id(hike.location_id, hike, source) == owner_id:
                    return [
                        field_read(
                            db,
                            replace(
                                read_unit(db, FIELDS[f"photo.{name}"], source.id, locale),
                                field=field,
                                owner_id=owner_id,
                            ),
                        )
                        for locale in TARGETS
                    ]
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
    source_id: UUID | None = None,
) -> FieldTranslationRead:
    field = require_field(f"{kind}.{name}")
    if kind == "location_photo":
        lock_tracking(db)
        photo = db.get(LocationPhoto, owner_id)
        location_id = None
        if photo:
            location_id = photo.location_id
        elif source_id:
            location_id = db.scalar(
                select(Hike.location_id).join(Photo).where(Photo.id == source_id)
            )
        if not location_id:
            raise HTTPException(404, "Location photo not found")
        lock_gallery(db, location_id, draft_owner)
        edit_photo(db, location_id, owner_id, source_id)
        draft_owner = None

    return persist_target_changes(db, field, owner_id, {locale: payload}, draft_owner)[0]


@router.patch("/fields/{kind}/{name}/{owner_id}")
def update_field_translations(
    kind: str,
    name: str,
    owner_id: UUID,
    payload: FieldTranslationBatch,
    db: DatabaseSession,
) -> list[FieldTranslationRead]:
    changes: dict[TargetLocale, FieldTranslationWrite] = {
        change.locale: change for change in payload.changes
    }
    if len(changes) != len(payload.changes):
        raise HTTPException(422, "Each language can be changed only once per save")

    field = require_field(f"{kind}.{name}")

    return persist_target_changes(db, field, owner_id, changes)


def persist_target_changes(
    db: Session,
    field: TextField,
    owner_id: UUID,
    changes: dict[TargetLocale, FieldTranslationWrite],
    draft_owner: UUID | None = None,
) -> list[FieldTranslationRead]:
    lock_tracking(db)
    require_draft_owner(db, draft_owner, draft_owner)
    entity = lock_owner(db, field, owner_id)
    if entity is None:
        raise HTTPException(404, "Translation owner not found")

    require_draft_owner(db, draft_owner, STORES[field.owner].hike_id(entity))
    apply_field_changes(db, field, owner_id, changes)
    require_editorial_completeness(db, field.owner, owner_id)
    normalize_discoveries(db)
    result = [field_read(db, read_unit(db, field, owner_id, locale)) for locale in changes]
    db.commit()

    return result


def require_field(field_type: str) -> TextField:
    field = FIELDS.get(field_type)
    if field is None:
        raise HTTPException(404, "Unknown translation field")

    return field


def field_read(db: Session, unit: Unit) -> FieldTranslationRead:
    data = FieldTranslationRead.from_unit(unit)
    data.locale_enabled = unit.locale in enabled_translation_locales(db)
    policy = policy_for(db, unit.field)
    data.configuration_id = policy.configuration_id
    if policy.configuration_id and (
        configuration := db.get(TranslationConfiguration, policy.configuration_id)
    ):
        data.configuration_name = configuration.name

    data.protection_locked = active_unit(db, unit)
    if eligible(unit) and policy.configuration_id is not None:
        job = _latest_field_job(db, unit)
        if job is not None:
            _set_processing_status(data, job)

    return data


def _latest_field_job(db: Session, unit: Unit) -> TranslationJob | None:
    """An unresolved provider result still matters if the target has not been edited."""

    return db.scalar(
        select(TranslationJob)
        .where(
            TranslationJob.field_type == unit.field.key,
            TranslationJob.entity_id == unit.owner_id,
            TranslationJob.target_locale == unit.locale,
            TranslationJob.source_fingerprint == unit.source_fingerprint,
            or_(
                and_(
                    TranslationJob.source_token.is_not_distinct_from(unit.source_revision),
                    TranslationJob.target_content_token.is_not_distinct_from(unit.content_revision),
                ),
                and_(
                    TranslationJob.provider_outcome.in_(UNRESOLVED_OUTCOMES),
                    TranslationJob.target_content_token.is_not_distinct_from(unit.content_revision),
                ),
            ),
        )
        .order_by(TranslationJob.created_at.desc(), TranslationJob.id.desc())
        .limit(1)
    )


def _set_processing_status(data: FieldTranslationRead, job: TranslationJob) -> None:
    if job.provider_outcome in UNRESOLVED_OUTCOMES:
        if job.provider_outcome == "pending":
            data.processing = "running"
        else:
            data.processing = "failed"

        data.failure = job.last_error

        return

    match job.status:
        case "queued":
            data.processing = "queued"
            data.failure = None
        case "running":
            data.processing = "running"
            data.failure = None
        case "failed":
            data.processing = "failed"
            data.failure = job.last_error


class ModelCount(BaseModel):
    model: str
    count: int


class EditorialCounts(BaseModel):
    ai: int
    manual: int
    review: int
    models: list[ModelCount]
    processing_signal: Literal["error", "warning"] | None = None


class EditorialItem(FieldTranslationRead):
    key: str
    owner: TranslationOwnerRead


class EditorialFocus(BaseModel):
    item: EditorialItem | None
    other_target: FieldTranslationRead | None = None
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
    submitted_at: datetime
    counts: dict[str, int]


class JobRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    field_type: str | None
    field_label: str | None = None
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
    created_at: datetime
    updated_at: datetime
    source_locale: str
    failure_code: str | None
    dispatched_at: datetime | None
    provider_outcome: str | None
    last_error: str | None
    retry_model: str | None = None


class ProcessingRead(BaseModel):
    models: list[ModelProgress]
    jobs: Page[JobRead]


@router.get("/editorial-counts", openapi_extra={"x-admin-only": True})
def editorial_counts(db: DatabaseSession) -> EditorialCounts:
    items = editorial_items(db.get_bind().dialect.name)
    instances = editorial_instances(items)
    counts: dict[str, int] = dict(
        db.execute(select(instances.c.queue, func.count()).group_by(instances.c.queue)).all()
    )
    models = [
        ModelCount(model=model, count=count)
        for model, count in db.execute(
            select(items.c.model, func.count())
            .where(items.c.queue == "ai", items.c.model.is_not(None))
            .group_by(items.c.model)
            .order_by(items.c.model)
        )
    ]
    batches = submission_batches()
    current = select(batches.c.submission_id).where(batches.c.is_current)
    states = set(
        db.scalars(select(processing_status()).where(processing_attention(current)).distinct())
    )
    signal: Literal["error", "warning"] | None = None
    if states & {"failed", "superseded"}:
        signal = "error"
    elif "retry" in states:
        signal = "warning"

    return EditorialCounts(
        ai=sum(model.count for model in models),
        manual=counts.get("manual", 0),
        review=counts.get("review", 0),
        models=models,
        processing_signal=signal,
    )


@router.get("/editorial/{queue}", openapi_extra={"x-admin-only": True})
def editorial_focus(
    queue: Literal["manual", "review"],
    db: DatabaseSession,
    focus: str | None = None,
) -> EditorialFocus:
    items = editorial_items(db.get_bind().dialect.name)
    instances = editorial_instances(items)
    columns = (instances.c.field_type, instances.c.owner_id)
    key = columns[0] + ":" + sql_cast(columns[1], String)
    ranked = (
        select(
            *columns,
            instances.c.locale,
            key.label("key"),
            func.row_number().over(order_by=columns).label("position"),
        )
        .where(instances.c.queue == queue)
        .cte("queue_items")
    )
    ordered = (ranked.c.field_type, ranked.c.owner_id)
    count = select(func.count()).select_from(ranked).scalar_subquery()
    if focus is None:
        selected = select(ranked).where(ranked.c.position == 1).subquery()
        previous = select(ranked.c.key).where(ranked.c.position == 0).scalar_subquery()
        next_key = select(ranked.c.key).where(ranked.c.position == 2).scalar_subquery()
    else:
        try:
            field_type, owner, *legacy_locale = focus.split(":")
            cursor = (field_type, UUID(owner))
        except ValueError as exc:
            raise HTTPException(422, "Invalid translation identity") from exc
        if field_type not in FIELDS or (
            len(legacy_locale) > 1 or (legacy_locale and legacy_locale[0] not in TARGETS)
        ):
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
    other = None
    if row.field_type is not None:
        field = FIELDS[row.field_type]
        owner_info = describe_owner(db, field, row.owner_id)
        if owner_info is not None:
            unit = read_unit(db, field, row.owner_id, row.locale)
            item = EditorialItem(
                **field_read(db, unit).model_dump(),
                key=row.key,
                owner=TranslationOwnerRead.model_validate(owner_info),
            )
            other_locale = next(code for code in TARGETS if code != unit.locale)
            other = field_read(db, read_unit(db, field, row.owner_id, other_locale))

    return EditorialFocus(
        item=item,
        other_target=other,
        previous=row.previous,
        next=row.following,
        position=row.position,
        total=row.total,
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
    except model_catalog.ModelCapabilityError as exc:
        raise HTTPException(exc.status, str(exc)) from exc
    except OperationalError as error:
        paid_conflict(db, error)
        raise

    return Submission(queued=queued, skipped=skipped)


def retry_model(db: Session, job: TranslationJob) -> str | None:
    field = FIELDS.get(job.field_type or "")
    if (
        (job.status != "failed" and job.provider_outcome != "uncertain")
        or field is None
        or job.target_locale not in TARGETS
    ):
        return None

    policy = policy_for(db, field)

    if policy.configuration_id:
        config = db.get(TranslationConfiguration, policy.configuration_id)
    else:
        config = None

    unit = read_unit(db, field, job.entity_id, job.target_locale)
    if config is None or active_unit(db, unit):
        return None
    if not eligible(unit) and not settled_legacy_retry(db, unit, job):
        return None
    if (
        db.scalar(select(TranslationJob.id).where(TranslationJob.retry_of == job.id).limit(1))
        is not None
    ):
        return None

    return config.model


def processing_status() -> Any:
    return case(
        (
            (TranslationJob.status == "queued")
            & (TranslationJob.attempts > 0)
            & (TranslationJob.available_at > datetime.now(UTC)),
            "retry",
        ),
        else_=TranslationJob.status,
    )


def job_needs_attention() -> Any:
    return (
        (TranslationJob.status == "failed") | (TranslationJob.provider_outcome == "uncertain")
    ) & TranslationJob.field_type.is_not(None)


def processing_attention(current: Any) -> Any:
    newer = aliased(TranslationJob)
    has_newer = (
        select(newer.id)
        .where(
            newer.field_type == TranslationJob.field_type,
            newer.entity_id == TranslationJob.entity_id,
            newer.target_locale == TranslationJob.target_locale,
            tuple_(newer.created_at, newer.id)
            > tuple_(TranslationJob.created_at, TranslationJob.id),
        )
        .exists()
    )

    return (processing_status() == "retry") | (
        job_needs_attention() & (TranslationJob.submission_id.in_(current) | ~has_newer)
    )


def submission_batches() -> Any:
    position = func.row_number().over(
        partition_by=TranslationJob.model,
        order_by=(
            func.max(TranslationJob.created_at).desc(),
            TranslationJob.submission_id.desc(),
        ),
    )
    outstanding = func.count().filter(
        TranslationJob.status.in_(("queued", "running"))
        | (TranslationJob.provider_outcome == "pending")
        | job_needs_attention()
    )

    return (
        select(
            TranslationJob.model,
            TranslationJob.submission_id,
            func.min(TranslationJob.created_at).label("submitted_at"),
            ((position == 1) & (outstanding > 0)).label("is_current"),
        )
        .where(TranslationJob.submission_id.is_not(None), TranslationJob.model.is_not(None))
        .group_by(TranslationJob.model, TranslationJob.submission_id)
        .subquery()
    )


@router.get("/processing/submissions", openapi_extra={"x-admin-only": True})
def submission_history(
    db: DatabaseSession,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> Page[ModelProgress]:
    batches = submission_batches()
    history = select(batches).where(~batches.c.is_current)
    total = db.scalar(select(func.count()).select_from(history.subquery())) or 0
    page = (
        history.order_by(batches.c.submitted_at.desc(), batches.c.submission_id)
        .limit(limit)
        .offset(offset)
        .subquery()
    )

    return Page(items=batch_progress(db, page), total=total, offset=offset, limit=limit)


def batch_progress(db: Session, batches: Any) -> list[ModelProgress]:
    status = processing_status()
    models: dict[UUID, ModelProgress] = {}
    for model, batch, submitted_at, stage, count in db.execute(
        select(
            TranslationJob.model,
            TranslationJob.submission_id,
            batches.c.submitted_at,
            status,
            func.count(),
        )
        .join(batches, batches.c.submission_id == TranslationJob.submission_id)
        .group_by(
            TranslationJob.model, TranslationJob.submission_id, batches.c.submitted_at, status
        )
        .order_by(batches.c.submitted_at.desc(), TranslationJob.model)
    ):
        if batch not in models:
            models[batch] = ModelProgress(
                model=model, submission_id=batch, submitted_at=submitted_at, counts={}
            )

        models[batch].counts[stage] = count

    return list(models.values())


@router.get("/processing", openapi_extra={"x-admin-only": True})
def processing(
    db: DatabaseSession,
    limit: Annotated[int, Query(ge=1, le=100)] = 30,
    offset: Annotated[int, Query(ge=0)] = 0,
    scope: Literal["all", "current", "history", "attention"] = "all",
    submission_id: UUID | None = None,
) -> ProcessingRead:
    batches = submission_batches()
    models = batch_progress(db, select(batches).where(batches.c.is_current).subquery())
    current = {batch.submission_id for batch in models}
    job_query = select(TranslationJob)
    if scope == "current":
        job_query = job_query.where(TranslationJob.submission_id.in_(current))
    elif scope == "attention":
        job_query = job_query.where(processing_attention(current))
    elif scope == "history":
        job_query = job_query.where(
            or_(
                TranslationJob.submission_id.is_(None), TranslationJob.submission_id.not_in(current)
            )
        )
    if submission_id is not None:
        job_query = job_query.where(TranslationJob.submission_id == submission_id)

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

        if job.field_type and field is not None:
            data.field_label = field.label
        else:
            data.field_label = None
        if field is not None and (owner := describe_owner(db, field, job.entity_id)) is not None:
            data.owner = TranslationOwnerRead.model_validate(owner)

        jobs.append(data)

    return ProcessingRead(
        models=models,
        jobs=Page(items=jobs, limit=limit, offset=offset, total=total),
    )


@router.post("/processing/{job_id}/retry")
def retry_job(job_id: UUID, payload: RetryRequest, db: DatabaseSession) -> Submission:
    job = db.get(TranslationJob, job_id)
    if job is None:
        raise HTTPException(404, "Translation job not found")
    if retry_model(db, job) != payload.model:
        raise HTTPException(409, "This translation is no longer eligible for the confirmed model")

    inventory, _ = model_catalog.model_inventory()
    try:
        model_catalog.require_model(payload.model, inventory)
        queued = enqueue(
            db,
            FIELDS[job.field_type or ""],
            job.entity_id,
            cast(TargetLocale, job.target_locale),
            payload.model,
            retry_of=job_id,
            inventory=inventory,
        )
    except model_catalog.ModelCapabilityError as exc:
        raise HTTPException(exc.status, str(exc)) from exc

    db.commit()

    return Submission(queued=int(queued), skipped=int(not queued))
