"""Idempotency receipts for explicit hike import operations."""

import hashlib
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy.orm import Session

from knut_vandrar_backend.hikes.errors import HikeConflict
from knut_vandrar_backend.models.tracking import HikeImportOperation


class ImportedHike(BaseModel):
    id: UUID
    template_id: UUID | None = None
    points: int | None = None
    duplicates: int | None = None
    excluded: int | None = None


def fingerprint(body: BaseModel, operation: str, *, exclude_unset: bool = False) -> str:
    return hashlib.sha256(
        f"{operation}:{body.model_dump_json(exclude_unset=exclude_unset)}".encode()
    ).hexdigest()


def saved_operation(db: Session, request_id: UUID, digest: str) -> HikeImportOperation | None:
    saved = db.get(HikeImportOperation, request_id)
    if saved is None:
        return None
    if saved.fingerprint != digest:
        raise HikeConflict("This operation ID was already used with different inputs.")

    return saved


def receipt(db: Session, request_id: UUID, digest: str) -> ImportedHike | None:
    saved = saved_operation(db, request_id, digest)

    if saved is not None:
        return ImportedHike.model_validate(saved.outcome)

    return None


def record_operation(db: Session, request_id: UUID, digest: str, result: ImportedHike) -> None:
    db.add(
        HikeImportOperation(
            id=request_id,
            hike_id=result.id,
            fingerprint=digest,
            outcome=result.model_dump(mode="json"),
        )
    )


def commit_operation(
    db: Session, request_id: UUID, digest: str, result: ImportedHike
) -> ImportedHike:
    record_operation(db, request_id, digest, result)
    db.commit()

    return result
