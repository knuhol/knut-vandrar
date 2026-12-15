"""Translation configuration and durable work queue."""

from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import (
    JSON,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from knut_vandrar_backend.database.base import Base

json_type = JSON().with_variant(JSONB(), "postgresql")


class TranslationJob(Base):
    __tablename__ = "translation_jobs"
    __table_args__ = (
        CheckConstraint(
            "provider_outcome IN ('pending', 'uncertain', 'succeeded', 'failed')",
            name="translation_job_provider_outcome",
        ),
        Index("ix_translation_jobs_ready", "status", "available_at", "created_at"),
        Index("ix_translation_jobs_model_status", "model", "status"),
        Index("ix_translation_jobs_configuration_status", "configuration_id", "status"),
        Index("ix_translation_jobs_submission_id", "submission_id"),
        Index(
            "uq_translation_jobs_active_field",
            "field_type",
            "entity_id",
            "target_locale",
            unique=True,
            postgresql_where=text("field_type IS NOT NULL AND status IN ('queued', 'running')"),
            sqlite_where=text("field_type IS NOT NULL AND status IN ('queued', 'running')"),
        ),
        Index(
            "ix_translation_jobs_target",
            "entity_type",
            "entity_id",
            "target_locale",
            "source_revision",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    field_type: Mapped[str | None] = mapped_column(String(100))
    entity_type: Mapped[str] = mapped_column(String(60), nullable=False)
    entity_id: Mapped[UUID] = mapped_column(nullable=False)
    target_locale: Mapped[str] = mapped_column(
        ForeignKey("languages.code", ondelete="RESTRICT"), nullable=False
    )
    source_locale: Mapped[str] = mapped_column(String(12), nullable=False, default="cs")
    source_revision: Mapped[int | None] = mapped_column(Integer)
    source_token: Mapped[UUID | None] = mapped_column()
    source_fingerprint: Mapped[str | None] = mapped_column(String(64))
    target_token: Mapped[UUID | None] = mapped_column()
    target_content_token: Mapped[UUID | None] = mapped_column()
    configuration: Mapped[dict[str, Any] | None] = mapped_column(json_type)
    configuration_id: Mapped[UUID | None] = mapped_column()
    submission_id: Mapped[UUID | None] = mapped_column()
    model: Mapped[str | None] = mapped_column(String(120))
    claim_token: Mapped[UUID | None] = mapped_column()
    claim_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    dispatched_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    provider_outcome: Mapped[str | None] = mapped_column(String(12))
    failure_code: Mapped[str | None] = mapped_column(String(40))
    retry_of: Mapped[UUID | None] = mapped_column()
    profile_fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)
    reason: Mapped[str] = mapped_column(String(40), nullable=False)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="queued", server_default="queued"
    )
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    available_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    last_error: Mapped[str | None] = mapped_column(Text)
    usage: Mapped[dict[str, Any] | None] = mapped_column(json_type)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )


class FieldSourceRevision(Base):
    """Independent write context for one Czech field, retained across clears."""

    __tablename__ = "translation_source_revisions"

    field_type: Mapped[str] = mapped_column(String(100), primary_key=True)
    owner_id: Mapped[UUID] = mapped_column(primary_key=True)
    revision: Mapped[UUID] = mapped_column(default=uuid4)
    changed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class FieldTranslation(Base):
    """Lifecycle of one target field. Text lives in the owner's localized content row."""

    __tablename__ = "field_translations"

    field_type: Mapped[str] = mapped_column(String(100), primary_key=True)
    owner_id: Mapped[UUID] = mapped_column(primary_key=True)
    target_locale: Mapped[str] = mapped_column(
        ForeignKey("languages.code", ondelete="RESTRICT"), primary_key=True
    )
    revision: Mapped[UUID] = mapped_column(default=uuid4)
    content_revision: Mapped[UUID] = mapped_column(default=uuid4)
    text_changed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    source_fingerprint: Mapped[str | None] = mapped_column(String(64))
    protected: Mapped[bool] = mapped_column(default=False)
    approved: Mapped[bool] = mapped_column(default=False)
    retranslation_requested: Mapped[bool] = mapped_column(
        default=False, server_default=text("false")
    )
    provider: Mapped[str | None] = mapped_column(String(60))
    model: Mapped[str | None] = mapped_column(String(120))
    configuration_fingerprint: Mapped[str | None] = mapped_column(String(64))
    generated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    source_review_required: Mapped[bool] = mapped_column(
        default=False, server_default=text("false")
    )


class FieldTranslationHistory(Base):
    """Immutable snapshots with identities that survive owner deletion."""

    __tablename__ = "field_translation_history"
    __table_args__ = (
        Index("ix_field_translation_history_owner", "field_type", "owner_id", "target_locale"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    field_type: Mapped[str] = mapped_column(String(100))
    owner_id: Mapped[UUID] = mapped_column()
    target_locale: Mapped[str] = mapped_column(String(10))
    action: Mapped[str] = mapped_column(String(40))
    source_locale: Mapped[str] = mapped_column(String(12), nullable=False, default="cs")
    snapshot: Mapped[dict[str, Any]] = mapped_column(json_type)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class TranslationConfiguration(Base):
    __tablename__ = "translation_configurations"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    name: Mapped[str] = mapped_column(String(120), unique=True)
    model: Mapped[str] = mapped_column(String(120))
    reasoning_effort: Mapped[str] = mapped_column(String(20))
    instructions: Mapped[str] = mapped_column(Text)
    swedish: Mapped[dict[str, Any]] = mapped_column(json_type)
    english: Mapped[dict[str, Any]] = mapped_column(json_type)


class TranslationConfigurationHistory(Base):
    """The original profile and ordered glossaries retained at the source cutover."""

    __tablename__ = "translation_configuration_history"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    source_locale: Mapped[str] = mapped_column(String(12))
    snapshot: Mapped[dict[str, Any]] = mapped_column(json_type)


class TranslationFieldPolicy(Base):
    __tablename__ = "translation_field_policies"
    field_type: Mapped[str] = mapped_column(String(100), primary_key=True)
    configuration_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("translation_configurations.id", ondelete="RESTRICT"),
        index=True,
    )
