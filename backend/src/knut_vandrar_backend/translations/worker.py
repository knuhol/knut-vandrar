"""Execute durable, explicitly requested field translation jobs."""

import logging
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from time import sleep
from typing import cast
from uuid import UUID, uuid4

from sqlalchemy import Engine, and_, func, or_, select, update
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend.database.revision import IncompatibleSchema, require_current_schema
from knut_vandrar_backend.database.session import SessionLocal
from knut_vandrar_backend.models.translation import TranslationJob
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.translations.configuration import policy_for
from knut_vandrar_backend.translations.field_provider import (
    FieldResult,
    ProviderFailure,
    translate_field,
    uncertain_outcome,
)
from knut_vandrar_backend.translations.field_queue import eligible
from knut_vandrar_backend.translations.fields import FIELDS, SOURCE, TARGETS, present
from knut_vandrar_backend.translations.lifecycle import (
    UNCERTAIN_OUTCOME,
    UNRESOLVED_OUTCOMES,
    Generation,
    Unit,
    lock_owner,
    read_unit,
    write_target,
)

logger = logging.getLogger(__name__)
MAX_ATTEMPTS = 5


class WorkerConfigurationError(RuntimeError):
    """The worker cannot safely begin processing the queue."""


def claim_key(token: UUID) -> int:
    return int.from_bytes(token.bytes[:8], byteorder="big", signed=True)


def now_utc() -> datetime:
    return datetime.now(UTC)


def expired(job: TranslationJob, now: datetime) -> bool:
    expiry = job.claim_expires_at

    return expiry is None or expiry.replace(tzinfo=expiry.tzinfo or UTC) <= now


def recover_abandoned(db: Session) -> None:
    """The claim session lock disappears on crash, even before the lease expires."""
    now = now_utc()
    postgres = db.get_bind().dialect.name == "postgresql"
    jobs = db.scalars(
        select(TranslationJob)
        .where(
            or_(
                TranslationJob.status == "running",
                and_(
                    TranslationJob.status == "superseded",
                    TranslationJob.provider_outcome == "pending",
                ),
            )
        )
        .order_by(TranslationJob.claim_expires_at)
        .with_for_update(skip_locked=True)
    )
    for job in jobs:
        token = job.claim_token
        dead = (
            expired(job, now)
            or token is None
            or (postgres and db.scalar(select(func.pg_try_advisory_xact_lock(claim_key(token)))))
        )
        if not dead:
            continue
        if job.field_type is None:
            job.status = "superseded"
            job.claim_token = job.claim_expires_at = None
        elif job.provider_outcome != "pending":
            job.status = "queued"
            job.available_at = now
            job.claim_token = job.claim_expires_at = None
        else:
            if job.status == "running":
                job.status = "failed"

            failure = uncertain_outcome()
            job.provider_outcome = "uncertain"
            job.failure_code = failure.code
            job.last_error = str(failure)

    db.commit()


def claim_job(db: Session) -> tuple[UUID, UUID] | None:
    now = now_utc()
    job = db.scalar(
        select(TranslationJob)
        .where(
            TranslationJob.status == "queued",
            TranslationJob.field_type.is_not(None),
            TranslationJob.available_at <= now,
            TranslationJob.attempts < MAX_ATTEMPTS,
        )
        .order_by(TranslationJob.available_at, TranslationJob.created_at, TranslationJob.id)
        .limit(1)
        .with_for_update(skip_locked=True)
    )
    if job is None:
        db.commit()

        return None

    token = uuid4()
    if db.get_bind().dialect.name == "postgresql":
        db.execute(select(func.pg_advisory_lock(claim_key(token))))

    job.claim_token = token
    job.claim_expires_at = now + timedelta(seconds=settings.openai_request_timeout_seconds + 60)
    job.status = "running"
    job_id = job.id
    db.commit()

    return job_id, token


def locked_work(db: Session, job_id: UUID, token: UUID) -> tuple[TranslationJob, Unit] | None:
    intent = db.get(TranslationJob, job_id, populate_existing=True)
    if intent is None or intent.status != "running" or intent.claim_token != token:
        return None

    field = FIELDS.get(intent.field_type or "")

    owner = None
    policy = None
    if field:
        owner = lock_owner(db, field, intent.entity_id)
        if owner is not None:
            policy = policy_for(db, field, lock=True)

    job = db.get(TranslationJob, job_id, with_for_update=True, populate_existing=True)
    if (
        job is None
        or job.status != "running"
        or job.claim_token != token
        or expired(job, now_utc())
    ):
        return None
    if (
        job.source_locale == SOURCE
        and job.target_locale in TARGETS
        and job.configuration is not None
        and job.configuration.get("source_locale") == SOURCE
        and job.configuration.get("target_locale") == job.target_locale
        and owner is not None
        and field is not None
        and policy is not None
        and policy.configuration_id is not None
        and policy.configuration_id == job.configuration_id
    ):
        unit = read_unit(db, field, job.entity_id, job.target_locale)
        if eligible(unit) and (
            unit.source_revision,
            unit.source_fingerprint,
            unit.content_revision,
        ) == (job.source_token, job.source_fingerprint, job.target_content_token):
            return job, unit

    job.status = "superseded"
    if job.provider_outcome != "pending":
        job.claim_token = job.claim_expires_at = None

    return None


def dispatched_attempt(db: Session, job_id: UUID, token: UUID) -> TranslationJob | None:
    job = db.get(TranslationJob, job_id, with_for_update=True, populate_existing=True)
    if job is not None and job.claim_token == token and job.provider_outcome in UNRESOLVED_OUTCOMES:
        if job.status == "running":
            # An expired claim may settle its provider outcome but has lost writeback rights.
            job.status = "superseded"

        return job

    return None


def process_job(
    db: Session, job_id: UUID, token: UUID, translate: Callable[..., FieldResult], *, api_key: str
) -> None:
    with db.begin():
        work = locked_work(db, job_id, token)
        if work is None:
            return

        job, unit = work
        args = {"locale": unit.locale, "source": unit.source, "configuration": job.configuration}
        profile = job.profile_fingerprint
        if job.configuration is not None:
            job.dispatched_at = now_utc()
            job.provider_outcome = "pending"
            job.attempts += 1

    result: FieldResult | None = None
    try:
        if args["configuration"] is None:
            raise ProviderFailure("configuration", "The effective request configuration is missing")

        result = translate(api_key=api_key, **args)
        try:
            value = unit.field.clean(result.text)
            if not present(value):
                raise ValueError("Empty translation")
        except (ValueError, TypeError) as exc:
            raise ProviderFailure(
                "invalid_response",
                f"OpenAI returned invalid text for {unit.field.label}",
                retryable=True,
            ) from exc

        with db.begin():
            attempt: TranslationJob | None
            work = locked_work(db, job_id, token)
            if work is not None:
                job, unit = work
                write_target(
                    db,
                    unit,
                    value,
                    action="generated",
                    generation=Generation("openai", result.model, profile, now_utc()),
                )
                job.status = "succeeded"
                attempt = job
            else:
                attempt = dispatched_attempt(db, job_id, token)
            if attempt is not None:
                attempt.provider_outcome = "succeeded"
                attempt.usage = result.usage
                attempt.claim_token = attempt.claim_expires_at = None
                attempt.failure_code = attempt.last_error = None
    except ProviderFailure as error:
        record_failure(db, job_id, token, error, result)
    except Exception:
        logger.exception("Error processing translation job %s", job_id)
        record_failure(db, job_id, token, uncertain_outcome(), result)


def record_failure(
    db: Session,
    job_id: UUID,
    token: UUID,
    error: ProviderFailure,
    result: FieldResult | None = None,
) -> None:
    with db.begin():
        work = locked_work(db, job_id, token)

        job: TranslationJob | None
        if work:
            job = work[0]
        else:
            job = dispatched_attempt(db, job_id, token)
        if job is None:
            return

        job.last_error = str(error)
        job.failure_code = error.code
        if result is not None:
            job.provider_outcome = "succeeded"
            job.usage = result.usage
        elif job.provider_outcome in UNRESOLVED_OUTCOMES:
            if error.code == UNCERTAIN_OUTCOME:
                job.provider_outcome = "uncertain"
            else:
                job.provider_outcome = "failed"

        job.claim_token = job.claim_expires_at = None
        if work is None:
            return
        if error.retryable and job.attempts < MAX_ATTEMPTS:
            job.status = "queued"
            job.available_at = now_utc() + timedelta(seconds=2**job.attempts * 15)
        else:
            job.status = "failed"
        if error.code in {"billing_limit", "authentication", "configuration"}:
            query = update(TranslationJob).where(
                TranslationJob.status == "queued", TranslationJob.field_type.is_not(None)
            )
            if error.code == "configuration":
                query = query.where(TranslationJob.configuration_id == job.configuration_id)

            db.execute(
                query.values(status="failed", last_error=str(error), failure_code=error.code)
            )


def run_once(
    translate: Callable[..., FieldResult] = translate_field,
    factory: sessionmaker[Session] | None = None,
) -> bool:
    api_key = settings.openai_api_key
    if not api_key:
        raise WorkerConfigurationError("Set OPENAI_API_KEY before starting the translation worker")

    factory = factory or SessionLocal
    engine = cast(Engine, factory.kw["bind"])
    with engine.connect() as connection, factory(bind=connection) as db:
        require_current_schema(db.connection())
        recover_abandoned(db)
        claim = claim_job(db)
        if claim is None:
            return False

        job_id, token = claim
        try:
            process_job(db, job_id, token, translate, api_key=api_key)
        finally:
            if engine.dialect.name == "postgresql":
                with db.begin():
                    db.execute(select(func.pg_advisory_unlock(claim_key(token))))

    return True


def run_forever() -> None:
    logger.info("Translation worker started")
    while True:
        try:
            if not run_once():
                sleep(3)
        except (WorkerConfigurationError, IncompatibleSchema):
            raise
        except Exception:
            logger.exception("Translation worker error")
            sleep(3)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    run_forever()
