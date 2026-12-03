"""Execute durable, explicitly requested field translation jobs."""

import logging
import re
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from time import sleep
from typing import cast
from uuid import UUID, uuid4

from sqlalchemy import Engine, func, select, update
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend.database.session import SessionLocal
from knut_vandrar_backend.models.translation import TranslationJob
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.translations.configuration import policy_for
from knut_vandrar_backend.translations.field_provider import (
    FieldResult,
    ProviderFailure,
    translate_field,
)
from knut_vandrar_backend.translations.field_queue import eligible
from knut_vandrar_backend.translations.fields import FIELDS, TargetLocale, present
from knut_vandrar_backend.translations.lifecycle import (
    Generation,
    Unit,
    lock_owner,
    read_unit,
    write_target,
)

logger = logging.getLogger(__name__)
MAX_ATTEMPTS = 5
MARKDOWN_STRUCTURE = re.compile(
    r"(?m)^[ \t]*(?:#{1,6}[ \t]|[-*+][ \t]|[0-9]+[.)][ \t]|>|```|~~~)|`[^`\n]+`|https?://[^\s)<>]+"
)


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
        .where(TranslationJob.status == "running")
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
        job.claim_token = job.claim_expires_at = None
        if job.field_type is None:
            job.status = "superseded"
        else:
            job.status = "failed" if job.attempts >= MAX_ATTEMPTS else "queued"
            job.last_error = "The previous worker stopped before recording a result."
            job.failure_code = "abandoned_claim"
            job.available_at = now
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
    job.attempts += 1
    job_id = job.id
    db.commit()
    return job_id, token


def locked_work(db: Session, job_id: UUID, token: UUID) -> tuple[TranslationJob, Unit] | None:
    intent = db.get(TranslationJob, job_id, populate_existing=True)
    if intent is None or intent.status != "running" or intent.claim_token != token:
        return None
    field = FIELDS.get(intent.field_type or "")
    owner = lock_owner(db, field, intent.entity_id) if field else None
    policy = policy_for(db, field, lock=True) if owner is not None and field else None
    job = db.get(TranslationJob, job_id, with_for_update=True, populate_existing=True)
    if (
        job is None
        or job.status != "running"
        or job.claim_token != token
        or expired(job, now_utc())
    ):
        return None
    if (
        owner is not None
        and field is not None
        and policy is not None
        and policy.configuration_id is not None
    ):
        unit = read_unit(db, field, job.entity_id, cast(TargetLocale, job.target_locale))
        if eligible(unit) and (unit.source_revision, unit.source_fingerprint, unit.revision) == (
            job.source_token,
            job.source_fingerprint,
            job.target_token,
        ):
            return job, unit
    job.status = "superseded"
    job.claim_token = job.claim_expires_at = None
    return None


def process_job(
    db: Session, job_id: UUID, token: UUID, translate: Callable[..., FieldResult]
) -> None:
    with db.begin():
        work = locked_work(db, job_id, token)
        if work is None:
            return
        job, unit = work
        args = {"locale": unit.locale, "source": unit.source, "configuration": job.configuration}
        profile = job.profile_fingerprint
    try:
        if not settings.openai_api_key:
            raise ProviderFailure("authentication", "Configure the OpenAI API key before retrying")
        if args["configuration"] is None:
            raise ProviderFailure("configuration", "The effective request configuration is missing")
        result = translate(api_key=settings.openai_api_key, **args)
        try:
            value = unit.field.clean(result.text)
            if not present(value):
                raise ValueError("Empty translation")
            if unit.field.name.endswith("_markdown") and MARKDOWN_STRUCTURE.findall(
                value or ""
            ) != MARKDOWN_STRUCTURE.findall(unit.source or ""):
                raise ValueError("Markdown structure changed")
        except (ValueError, TypeError) as exc:
            raise ProviderFailure(
                "invalid_response",
                f"OpenAI returned invalid text for {unit.field.label}",
                retryable=True,
            ) from exc
        with db.begin():
            work = locked_work(db, job_id, token)
            if work is None:
                return
            job, unit = work
            write_target(
                db,
                unit,
                value,
                action="generated",
                generation=Generation(
                    "openai",
                    result.model,
                    profile,
                    now_utc(),
                ),
            )
            job.status = "succeeded"
            job.usage = result.usage
            job.claim_token = job.claim_expires_at = None
            job.failure_code = job.last_error = None
    except ProviderFailure as error:
        record_failure(db, job_id, token, error)
    except Exception:
        logger.exception("Error processing translation job %s", job_id)
        record_failure(
            db,
            job_id,
            token,
            ProviderFailure(
                "processing", "The worker could not save the translation", retryable=True
            ),
        )


def record_failure(db: Session, job_id: UUID, token: UUID, error: ProviderFailure) -> None:
    with db.begin():
        work = locked_work(db, job_id, token)
        if work is None:
            return
        job, _ = work
        job.last_error = str(error)
        job.failure_code = error.code
        job.claim_token = job.claim_expires_at = None
        if error.retryable and job.attempts < MAX_ATTEMPTS:
            job.status = "queued"
            job.available_at = now_utc() + timedelta(seconds=2**job.attempts * 15)
        else:
            job.status = "failed"
        # Shared billing/key errors apply to all pending requests. Invalid configuration
        # applies only to requests with the same captured configuration fingerprint.
        if error.code in {"billing_limit", "authentication", "configuration"}:
            query = update(TranslationJob).where(
                TranslationJob.status == "queued", TranslationJob.field_type.is_not(None)
            )
            if error.code == "configuration":
                query = query.where(TranslationJob.profile_fingerprint == job.profile_fingerprint)
            db.execute(
                query.values(status="failed", last_error=str(error), failure_code=error.code)
            )


def run_once(
    translate: Callable[..., FieldResult] = translate_field,
    factory: sessionmaker[Session] | None = None,
) -> bool:
    factory = factory or SessionLocal
    engine = cast(Engine, factory.kw["bind"])
    with engine.connect() as connection, factory(bind=connection) as db:
        recover_abandoned(db)
        claim = claim_job(db)
        if claim is None:
            return False
        job_id, token = claim
        try:
            process_job(db, job_id, token, translate)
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
        except Exception:
            logger.exception("Translation worker error")
            sleep(3)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    run_forever()
