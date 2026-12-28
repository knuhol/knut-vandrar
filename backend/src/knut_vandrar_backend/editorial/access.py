"""Editorial identities, audit retention and minimal public credential metadata."""

from datetime import UTC, datetime, timedelta
from hmac import compare_digest
from uuid import UUID, uuid4

from fastapi import HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.editorial.credentials import Deployment, Permission, Token
from knut_vandrar_backend.models.editorial import EditorialCredential, EditorialEvent
from knut_vandrar_backend.settings import settings as settings

RETENTION = timedelta(days=90)


def deployment() -> Deployment:
    if not settings.editorial_binding_key or not settings.api_access_proxy_secret:
        raise HTTPException(503, "Editorial access requires deployment configuration.")

    return Deployment(
        settings.deployment_environment, settings.editorial_binding_key.get_secret_value().encode()
    )


def permissions(row: EditorialCredential) -> list[Permission]:
    result = []
    if row.can_read:
        result.append(Permission.READ)
    if row.write_draft:
        result.append(Permission.DRAFT)
    if row.write_published:
        result.append(Permission.PUBLISHED)

    if row.read_locations:
        result.append(Permission.READ_LOCATIONS)
    if row.write_draft_locations:
        result.append(Permission.DRAFT_LOCATIONS)
    if row.write_published_locations:
        result.append(Permission.PUBLISHED_LOCATIONS)

    return result


def utc(value: datetime) -> datetime:
    # SQLite test fixtures return naive UTC timestamps.
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)

    return value.astimezone(UTC)


def now(db: Session) -> datetime:
    if db.get_bind().dialect.name == "postgresql":
        return utc(db.execute(select(func.clock_timestamp())).scalar_one())

    return datetime.now(UTC)


def valid_at(row: EditorialCredential, instant: datetime) -> bool:
    return (
        (row.can_read or row.read_locations)
        and row.revoked_at is None
        and (row.expires_at is None or instant < utc(row.expires_at))
    )


class InactiveCredential(HTTPException):
    def __init__(self, identity: UUID) -> None:
        super().__init__(401, "A valid credential for this deployment is required.")
        self.identity = identity


def authenticate(db: Session, target: Deployment, raw: str, *, lock: bool) -> EditorialCredential:
    token = Token.parse(raw)
    if token:
        row = db.get(EditorialCredential, token.id, with_for_update=lock, populate_existing=True)
        if (
            row
            and row.environment == target.environment
            and row.issuer == target.issuer
            and compare_digest(row.verifier, token.verifier(target))
        ):
            if not valid_at(row, now(db)):
                raise InactiveCredential(row.id)

            return row

    raise HTTPException(401, "A valid credential for this deployment is required.")


def event(
    target: Deployment, operation: str, outcome: str, credential: EditorialCredential | None
) -> EditorialEvent:
    result = EditorialEvent(
        id=uuid4(),
        environment=target.environment,
        issuer=target.issuer,
        occurred_at=datetime.now(UTC),
        operation=operation,
        outcome=outcome,
    )
    if credential:
        result.credential_id = credential.id
        result.credential_name = credential.name

    return result


def purge_expired_events(db: Session) -> None:
    cutoff = now(db) - RETENTION
    while True:
        expired = select(EditorialEvent.id).where(EditorialEvent.occurred_at <= cutoff).limit(1000)
        removed = db.execute(
            delete(EditorialEvent)
            .where(EditorialEvent.id.in_(expired))
            .returning(EditorialEvent.id)
        ).all()
        db.commit()
        if len(removed) < 1000:
            return
