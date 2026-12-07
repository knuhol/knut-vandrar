"""Automatic completion and independent editorial overrides per hike and GPX stage."""

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, String, false
from sqlalchemy.orm import Mapped, mapped_column

from knut_vandrar_backend.database.base import Base

StageState = Literal["pending", "completed"]


class StageCompletion(Base):
    __tablename__ = "stage_completions"
    __table_args__ = (
        CheckConstraint(
            "override_status IN ('pending', 'completed')",
            name="ck_stage_override_status",
        ),
        CheckConstraint(
            "override_date IS NULL OR (override_status IS NOT NULL AND override_status = 'completed')",
            name="ck_stage_override_date",
        ),
        CheckConstraint(
            "override_at IS NULL OR (override_status IS NOT NULL "
            "AND override_status = 'completed' AND override_date IS NULL)",
            name="ck_stage_override_at",
        ),
    )

    hike_id: Mapped[UUID] = mapped_column(
        ForeignKey("hikes.id", ondelete="CASCADE"), primary_key=True
    )
    track_id: Mapped[UUID] = mapped_column(
        ForeignKey("track_routes.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    automatic_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_without_crossing: Mapped[bool] = mapped_column(default=False, server_default=false())
    recorded_crossing_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    inreach_crossing_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    inreach_source: Mapped[str | None] = mapped_column(String(10))
    override_status: Mapped[StageState | None] = mapped_column(String(12))
    override_date: Mapped[date | None]
    override_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
