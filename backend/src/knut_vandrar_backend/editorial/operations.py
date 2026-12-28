"""Run one conditional editorial change with the credential and owner locked through commit."""

import hashlib
import json
import re
from collections.abc import Callable, Generator
from datetime import timedelta
from typing import Annotated, Any
from uuid import UUID

from fastapi import Depends, Header, HTTPException, Request, Response
from fastapi.encoders import jsonable_encoder
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.editing import require_editorial_completeness
from knut_vandrar_backend.api.locations import require_location
from knut_vandrar_backend.database import dependencies
from knut_vandrar_backend.editorial.access import (
    RETENTION,
    authenticate,
    deployment,
    event,
    now,
    valid_at,
)
from knut_vandrar_backend.hikes.editing import lock_editor
from knut_vandrar_backend.hikes.publication import publication_revision
from knut_vandrar_backend.media.transactions import protect_transaction
from knut_vandrar_backend.models.editorial import EditorialCredential, EditorialEvent
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import HikeAchievement, HikingLocation
from knut_vandrar_backend.models.photo import Photo
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking.discovery import lock_tracking
from knut_vandrar_backend.translations.fields import STORES
from knut_vandrar_backend.translations.public import (
    publication_translation_blockers,
)

bearer = HTTPBearer(scheme_name="EditorialBearer")


def editorial_db(
    request: Request, credentials: Annotated[HTTPAuthorizationCredentials, Depends(bearer)]
) -> Generator[Session]:
    with dependencies.SessionLocal() as db:
        if request.method == "GET" and db.get_bind().dialect.name == "postgresql":
            db.connection(execution_options={"isolation_level": "REPEATABLE READ"})
        authenticate(db, deployment(), credentials.credentials, lock=False)
        yield db


AccessDb = Annotated[Session, Depends(editorial_db)]


def hike_db(db: AccessDb, request: Request) -> Session:
    if not db.get_one(EditorialCredential, request.state.credential_id).can_read:
        raise HTTPException(403, "Read hikes is required.")
    return db


def location_db(db: AccessDb, request: Request) -> Session:
    if not db.get_one(EditorialCredential, request.state.credential_id).read_locations:
        raise HTTPException(403, "Read locations is required.")
    return db


Db = Annotated[Session, Depends(hike_db)]
LocationDb = Annotated[Session, Depends(location_db)]


def canonical(value: object) -> bytes:
    return json.dumps(
        jsonable_encoder(value), ensure_ascii=False, sort_keys=True, separators=(",", ":")
    ).encode()


def revision(owner: Hike | HikingLocation, item: dict[str, Any]) -> str:
    if isinstance(owner, Hike):
        signature = canonical([owner.id, publication_revision(owner), owner.provisional, item])
    else:
        signature = canonical(["location", owner.id, owner.updated_at, owner.published, item])
    return '"' + hashlib.sha256(signature).hexdigest() + '"'


def read_item(
    response: Response, owner: Hike | HikingLocation, item: dict[str, Any]
) -> dict[str, Any]:
    response.headers["ETag"] = revision(owner, item)
    return item


class Preconditions:
    def __init__(
        self,
        request: Request,
        if_match: Annotated[str | None, Header()] = None,
        idempotency_key: Annotated[str | None, Header()] = None,
    ):
        if not if_match:
            raise HTTPException(428, "Read this item and send its ETag in If-Match.")
        if not re.fullmatch(r'"[a-f0-9]{64}"', if_match):
            raise HTTPException(412, "Supply the exact strong ETag returned for this item.")
        if not idempotency_key or not re.fullmatch(r"[0-9]{10}\.[0-9a-f]{32}", idempotency_key):
            raise HTTPException(
                422, "Use a UTC Unix timestamp and random UUID hex separated by a period."
            )
        self.etag = if_match
        self.key = idempotency_key
        self.request = request


Condition = Annotated[Preconditions, Depends()]


def receipt(db: Session, credential_id: UUID, key: str) -> EditorialEvent | None:
    return db.scalar(
        select(EditorialEvent).where(
            EditorialEvent.credential_id == credential_id,
            EditorialEvent.operation_id == key,
            EditorialEvent.occurred_at > now(db) - RETENTION,
        )
    )


def lock_hike(db: Session, owner_id: UUID, row: EditorialCredential) -> Hike:
    hike = lock_editor(db, owner_id)
    if hike.published and not row.write_published:
        raise HTTPException(403, "Write published hikes is required for this hike.")
    if not hike.published and not row.write_draft:
        raise HTTPException(403, "Write draft hikes is required for this hike.")

    return hike


def lock_location(db: Session, owner_id: UUID, row: EditorialCredential) -> HikingLocation:
    lock_tracking(db)
    location = require_location(db, owner_id, for_update=True)
    if location.published and not row.write_published_locations:
        raise HTTPException(403, "Write published locations is required for this location.")
    if not location.published and not row.write_draft_locations:
        raise HTTPException(403, "Write draft locations is required for this location.")

    return location


def mutate[T: (Hike, HikingLocation)](
    db: Session,
    condition: Preconditions,
    owner_id: UUID,
    *,
    lock: Callable[[Session, UUID, EditorialCredential], T],
    operation: str,
    payload: object,
    inspect: Callable[[T], dict[str, Any]],
    apply: Callable[[T], UUID | None],
    item_id: UUID | None = None,
    child: type[Photo] | type[HikeAchievement] | None = None,
    field: str | None = None,
    locales: tuple[str, ...] = (),
    media: bool = False,
) -> dict[str, Any]:
    request = condition.request
    request.state.editorial_operation = operation
    request.state.field_name = field
    request.state.locales = ",".join(locales) or None
    target = deployment()
    row = authenticate(db, target, request.headers["authorization"][7:], lock=True)
    if media:
        protect_transaction(db, settings.media_root)
    owner = lock(db, owner_id, row)
    age = now(db).timestamp() - int(condition.key.split(".")[0])
    if isinstance(payload, BaseModel):
        payload = payload.model_dump(exclude_unset=True)
    signature = target.digest(
        "operation",
        canonical([request.method, request.url.path, operation, condition.etag, payload]),
    )
    previous = receipt(db, row.id, condition.key)
    if previous:
        if previous.fingerprint != signature or not previous.receipt:
            raise HTTPException(409, "This operation key belongs to a different request.")
        replay = event(target, operation, "successful", row)
        replay.id = request.state.correlation
        replay.hike_id = previous.hike_id
        replay.location_id = previous.location_id
        replay.location_name = previous.location_name
        replay.location_kind = previous.location_kind
        replay.hike_name = previous.hike_name
        replay.item_id = previous.item_id
        replay.field = previous.field
        replay.locales = previous.locales
        replay.reason = f"Confirmed committed request {previous.id}."
        db.add(replay)
        db.commit()

        return {**previous.receipt, "replayed": True}
    if age < -60 or age >= timedelta(days=1).total_seconds():
        raise HTTPException(409, "This operation key is outside its 24-hour retry window.")
    if item_id is not None and child is not None:
        owned = (
            select(child.id).where(child.id == item_id, child.hike_id == owner_id).with_for_update()
        )
        if db.scalar(owned) is None:
            raise HTTPException(404, "Content item not found in this hike.")
    if revision(owner, inspect(owner)) != condition.etag:
        raise HTTPException(412, "The saved item changed. Read it again and resolve the conflict.")
    result_id = apply(owner)
    db.flush()
    db.refresh(owner)
    if isinstance(owner, HikingLocation):
        require_editorial_completeness(db, "location", owner.id)
    elif owner.published and publication_translation_blockers(db, owner):
        raise HTTPException(
            422, "Supply complete published editions and preserve their current visibility."
        )
    result_revision = None
    if request.method != "DELETE":
        result_revision = revision(owner, inspect(owner))
    log = event(target, operation, "successful", row)
    log.id = request.state.correlation
    if isinstance(owner, HikingLocation):
        log.location_id = owner.id
        log.location_kind = owner.kind
        log.location_name = STORES["location"].title(db, owner.id, str(owner.id))[:200]
    else:
        log.hike_id = owner.id
        log.hike_name = STORES["hike"].title(db, owner.id, str(owner.id))[:200]
    log.item_id = result_id or item_id
    log.field = field
    log.locales = request.state.locales
    log.operation_id = condition.key
    log.fingerprint = signature
    result: dict[str, Any] = jsonable_encoder(
        dict(
            environment=target.environment,
            issuer=target.issuer,
            hike_id=log.hike_id,
            location_id=log.location_id,
            item_id=log.item_id,
            field=field,
            locales=locales,
            operation=operation,
            operation_id=condition.key,
            request_id=log.id,
            outcome="committed",
            revision=result_revision,
            replayed=False,
        )
    )
    log.receipt = result
    db.add(log)
    db.flush()
    if not valid_at(row, now(db)):
        raise HTTPException(401, "The credential expired before commit.")
    credential_id = row.id
    try:
        db.commit()
    except SQLAlchemyError:
        # COMMIT may have reached PostgreSQL even if the response connection was lost.
        db.close()
        with dependencies.SessionLocal() as verify:
            saved = receipt(verify, credential_id, condition.key)
            if saved and saved.fingerprint == signature and saved.receipt:
                return saved.receipt
        raise

    return result


def hike_record(db: Session, hike_id: UUID) -> Hike:
    hike = db.get(Hike, hike_id)
    if hike is None:
        raise HTTPException(404, "Hike not found.")

    return hike
