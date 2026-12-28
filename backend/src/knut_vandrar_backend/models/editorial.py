"""Deployment-bound credentials and minimal editorial operation receipts."""

from datetime import datetime
from uuid import UUID

from sqlalchemy import (
    JSON,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    UniqueConstraint,
    false,
)
from sqlalchemy.orm import Mapped, mapped_column

from knut_vandrar_backend.database.base import Base


class EditorialCredential(Base):
    __tablename__ = "editorial_credentials"
    __table_args__ = (
        CheckConstraint("can_read OR read_locations", name="ck_editorial_any_read"),
        CheckConstraint(
            "can_read OR NOT (write_draft OR write_published)", name="ck_editorial_hike_read"
        ),
        CheckConstraint(
            "read_locations OR NOT (write_draft_locations OR write_published_locations)",
            name="ck_editorial_location_read",
        ),
        CheckConstraint("expires_at > created_at", name="ck_editorial_expiry"),
    )
    id: Mapped[UUID] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    environment: Mapped[str] = mapped_column(String(16))
    issuer: Mapped[str] = mapped_column(String(64))
    verifier: Mapped[bytes]
    can_read: Mapped[bool]
    write_draft: Mapped[bool]
    write_published: Mapped[bool]
    read_locations: Mapped[bool] = mapped_column(server_default=false())
    write_draft_locations: Mapped[bool] = mapped_column(server_default=false())
    write_published_locations: Mapped[bool] = mapped_column(server_default=false())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class EditorialEvent(Base):
    __tablename__ = "editorial_access_events"
    __table_args__ = (
        UniqueConstraint("credential_id", "operation_id", name="uq_editorial_receipt"),
        Index("ix_editorial_time", "occurred_at", "id"),
        Index("ix_editorial_credential_time", "credential_id", "occurred_at"),
        Index("ix_editorial_outcome_time", "outcome", "occurred_at"),
    )
    id: Mapped[UUID] = mapped_column(primary_key=True)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    environment: Mapped[str] = mapped_column(String(16))
    issuer: Mapped[str] = mapped_column(String(64))
    credential_id: Mapped[UUID | None] = mapped_column(ForeignKey("editorial_credentials.id"))
    credential_name: Mapped[str | None] = mapped_column(String(100))
    location_id: Mapped[UUID | None]
    location_name: Mapped[str | None] = mapped_column(String(200))
    location_kind: Mapped[str | None] = mapped_column(String(16))
    hike_id: Mapped[UUID | None]
    hike_name: Mapped[str | None] = mapped_column(String(200))
    item_id: Mapped[UUID | None]
    operation: Mapped[str] = mapped_column(String(64))
    field: Mapped[str | None] = mapped_column(String(64))
    locales: Mapped[str | None] = mapped_column(String(8))
    outcome: Mapped[str] = mapped_column(String(16))
    reason: Mapped[str | None] = mapped_column(String(240))
    operation_id: Mapped[str | None] = mapped_column(String(64))
    fingerprint: Mapped[bytes | None]
    receipt: Mapped[dict[str, object] | None] = mapped_column(JSON(none_as_null=True))
