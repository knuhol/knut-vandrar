"""Human-session credential management, reached through the authenticated admin proxy."""

from datetime import datetime
from hmac import compare_digest
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
)
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.auth import require_admin_auth
from knut_vandrar_backend.database.dependencies import get_db
from knut_vandrar_backend.editorial.access import (
    RETENTION,
    deployment,
    event,
    now,
    permissions,
    utc,
)
from knut_vandrar_backend.editorial.credentials import Permission, Token, validate_grants
from knut_vandrar_backend.models.editorial import EditorialCredential, EditorialEvent
from knut_vandrar_backend.settings import settings


def require_proxy(proof: Annotated[str | None, Header(alias="X-API-Access-Proof")] = None) -> None:
    deployment()
    secret = settings.api_access_proxy_secret
    if (
        not secret
        or not proof
        or not compare_digest(proof.encode(), secret.get_secret_value().encode())
    ):
        raise HTTPException(403, "Use an authenticated admin session.")


router = APIRouter(
    prefix="/api/admin/api-access",
    tags=["API access"],
    dependencies=[Depends(require_admin_auth), Depends(require_proxy)],
)
Db = Annotated[Session, Depends(get_db)]


class CredentialCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    permissions: list[Permission] = Field(min_length=1, max_length=6)
    expires_at: AwareDatetime | None = None

    @field_validator("permissions")
    @classmethod
    def check_permissions(cls, value: list[Permission]) -> list[Permission]:
        validate_grants(value)
        return value


UtcInstant = Annotated[datetime, AfterValidator(utc)]


class CredentialRead(BaseModel):
    id: UUID
    name: str
    permissions: list[Permission]
    expires_at: UtcInstant | None
    created_at: UtcInstant
    last_used_at: UtcInstant | None
    revoked_at: UtcInstant | None


class IssuedCredential(BaseModel):
    credential: CredentialRead
    token: str


def describe(row: EditorialCredential) -> CredentialRead:
    return CredentialRead(
        id=row.id,
        name=row.name,
        permissions=permissions(row),
        expires_at=row.expires_at,
        created_at=row.created_at,
        last_used_at=row.last_used_at,
        revoked_at=row.revoked_at,
    )


@router.get("/credentials", openapi_extra={"x-admin-only": True})
def list_credentials(db: Db) -> list[CredentialRead]:
    target = deployment()
    rows = db.scalars(
        select(EditorialCredential)
        .where(
            EditorialCredential.issuer == target.issuer,
            EditorialCredential.environment == target.environment,
        )
        .order_by(EditorialCredential.created_at.desc(), EditorialCredential.id)
    )

    return [describe(row) for row in rows]


@router.post("/credentials", status_code=201)
def create_credential(body: CredentialCreate, db: Db) -> IssuedCredential:
    target = deployment()
    instant = now(db)
    expires = body.expires_at
    if expires is not None:
        expires = utc(expires)
        if expires <= instant:
            raise HTTPException(422, "Choose an expiry in the future.")

    token = Token.create()
    row = EditorialCredential(
        id=token.id,
        name=body.name,
        issuer=target.issuer,
        environment=target.environment,
        verifier=token.verifier(target),
        can_read=Permission.READ in body.permissions,
        read_locations=Permission.READ_LOCATIONS in body.permissions,
        write_draft_locations=Permission.DRAFT_LOCATIONS in body.permissions,
        write_published_locations=Permission.PUBLISHED_LOCATIONS in body.permissions,
        write_draft=Permission.DRAFT in body.permissions,
        write_published=Permission.PUBLISHED in body.permissions,
        created_at=instant,
        expires_at=expires,
    )
    db.add(row)
    db.flush()
    db.add(event(target, "create_credential", "successful", row))
    result = IssuedCredential(credential=describe(row), token=token.reveal())
    db.commit()

    return result


@router.post("/credentials/{credential_id}/revoke")
def revoke(credential_id: UUID, db: Db) -> CredentialRead:
    target = deployment()
    row = db.get(EditorialCredential, credential_id, with_for_update=True)
    if row is None or row.issuer != target.issuer or row.environment != target.environment:
        raise HTTPException(404, "Credential not found.")
    if row.revoked_at is None:
        row.revoked_at = now(db)
        db.add(event(target, "revoke_credential", "successful", row))
    result = describe(row)
    db.commit()

    return result


class EventRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    occurred_at: UtcInstant
    environment: str
    credential_id: UUID | None
    credential_name: str | None
    hike_id: UUID | None
    hike_name: str | None
    location_id: UUID | None
    location_name: str | None
    location_kind: str | None
    item_id: UUID | None
    operation: str
    operation_id: str | None
    field: str | None
    locales: str | None
    outcome: str
    reason: str | None


class EventPage(BaseModel):
    items: list[EventRead]
    total: int


@router.get("/events", openapi_extra={"x-admin-only": True})
def list_events(
    db: Db,
    credential_id: UUID | None = None,
    outcome: Literal["successful", "failed", "denied"] | None = None,
    start: AwareDatetime | None = None,
    end: AwareDatetime | None = None,
    page: Annotated[int, Query(ge=1, le=1000000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 10,
) -> EventPage:
    target = deployment()
    query = select(EditorialEvent).where(
        EditorialEvent.environment == target.environment,
        EditorialEvent.issuer == target.issuer,
        EditorialEvent.occurred_at > now(db) - RETENTION,
    )
    if credential_id:
        query = query.where(EditorialEvent.credential_id == credential_id)
    if outcome:
        query = query.where(EditorialEvent.outcome == outcome)
    if start and end and start >= end:
        raise HTTPException(422, "The end of the range must follow its start.")
    if start:
        query = query.where(EditorialEvent.occurred_at >= start)
    if end:
        query = query.where(EditorialEvent.occurred_at < end)
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = db.scalars(
        query.order_by(EditorialEvent.occurred_at.desc(), EditorialEvent.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )

    return EventPage(items=[EventRead.model_validate(row) for row in rows], total=total)
