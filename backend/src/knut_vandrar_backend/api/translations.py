"""Contextual editing, editorial queues and explicit paid model requests."""

from datetime import UTC, datetime
from typing import Annotated, Literal, cast
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.auth import require_admin_auth
from knut_vandrar_backend.api.editing import require_draft_owner
from knut_vandrar_backend.api.schemas.pagination import Page
from knut_vandrar_backend.api.schemas.translation import FieldTranslationRead, FieldTranslationWrite
from knut_vandrar_backend.database.dependencies import get_db
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.translation import TranslationConfiguration, TranslationJob
from knut_vandrar_backend.translations.configuration import missing_policy, policy_for
from knut_vandrar_backend.translations.editorial import editorial_items
from knut_vandrar_backend.translations.field_queue import eligible, enqueue, enqueue_model
from knut_vandrar_backend.translations.fields import (
    FIELDS,
    STORES,
    TARGETS,
    TargetLocale,
    TextField,
    present,
)
from knut_vandrar_backend.translations.lifecycle import Unit, apply_action, lock_owner, read_unit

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
    owner_model = Hike if field.owner == "hike_geographic_label" else STORES[field.owner].owner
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
        owner_id
        if field.owner in ("hike", "hike_geographic_label")
        else getattr(entity, "hike_id", None),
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
    owner_type: str
    owner_title: str
    hike_id: UUID | None


class ModelRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    model: str = Field(min_length=1, max_length=120)
    confirm_paid: Literal[True]


class Submission(BaseModel):
    queued: int
    skipped: int


class ModelProgress(BaseModel):
    model: str | None
    counts: dict[str, int]


class JobRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    field_type: str | None
    entity_id: UUID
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
def list_editorial_items(
    queue: Literal["manual", "review"],
    db: DatabaseSession,
    limit: Annotated[int, Query(ge=1, le=50)] = 10,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> Page[EditorialItem]:
    items = editorial_items(db.get_bind().dialect.name)
    query = select(items).where(items.c.queue == queue)
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = db.execute(
        query.order_by(items.c.field_type, items.c.owner_id, items.c.locale)
        .limit(limit)
        .offset(offset)
    ).all()
    result = []
    for row in rows:
        field = FIELDS[row.field_type]
        owner = STORES[field.owner]
        entity = db.get(owner.owner, row.owner_id)
        if entity is None:
            continue
        unit = read_unit(db, field, row.owner_id, row.locale)
        identity = STORES["hike" if field.owner == "hike_geographic_label" else field.owner].read(
            db, row.owner_id, "en"
        )
        name = next(
            (
                value
                for attribute in ("title", "name", "alt", "caption")
                if present(value := getattr(identity, attribute, None))
            ),
            None,
        )
        result.append(
            EditorialItem(
                **field_read(db, unit).model_dump(),
                owner_type=field.owner,
                owner_title=name or field.label,
                hike_id=getattr(entity, "hike_id", None),
            )
        )
    return Page(items=result, total=total, offset=offset, limit=limit)


@router.post("/models/submit")
def submit_model(payload: ModelRequest, db: DatabaseSession) -> Submission:
    queued, skipped = enqueue_model(db, payload.model)
    db.commit()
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
    if config is None or not eligible(read_unit(db, field, job.entity_id, job.target_locale)):
        return None
    return config.model


@router.get("/processing", openapi_extra={"x-admin-only": True})
def processing(
    db: DatabaseSession,
    limit: Annotated[int, Query(ge=1, le=100)] = 30,
    offset: Annotated[int, Query(ge=0)] = 0,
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
    models: dict[str | None, dict[str, int]] = {}
    for model, stage, count in db.execute(
        select(TranslationJob.model, status, func.count())
        .group_by(TranslationJob.model, status)
        .order_by(TranslationJob.model)
    ):
        models.setdefault(model, {})[stage] = count
    total = db.scalar(select(func.count()).select_from(TranslationJob)) or 0
    jobs = []
    for job in db.scalars(
        select(TranslationJob)
        .order_by(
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
        data.retry_model = retry_model(db, job)
        jobs.append(data)
    return ProcessingRead(
        models=[ModelProgress(model=model, counts=counts) for model, counts in models.items()],
        jobs=Page(items=jobs, limit=limit, offset=offset, total=total),
    )


@router.post("/processing/{job_id}/retry")
def retry_job(job_id: UUID, payload: ModelRequest, db: DatabaseSession) -> Submission:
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
