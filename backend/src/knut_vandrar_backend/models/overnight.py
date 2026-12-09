"""Overnight accommodation records and durable OpenStreetMap lookup results."""

from datetime import datetime
from typing import Any, TypedDict
from uuid import UUID, uuid4

from sqlalchemy import JSON, DateTime, ForeignKey, Index, String, false
from sqlalchemy.orm import Mapped, mapped_column

from knut_vandrar_backend.database.base import Base


class NightEvidence(TypedDict, total=False):
    id: str
    detected: list[float]
    detected_arrival: str
    arrival: str
    departure: str | None
    reviewed_at: str
    follow_departure: bool
    requested: bool
    rejected: bool


class OvernightStay(Base):
    __tablename__ = "overnight_stays"
    __table_args__ = (
        Index("ix_overnight_stays_hike", "hike_id"),
        Index("ix_overnight_stays_enrichment", "enrichment_key"),
        Index("ix_overnight_stays_location_check", "location_status", "location_checked_at"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    hike_id: Mapped[UUID] = mapped_column(ForeignKey("hikes.id", ondelete="CASCADE"))
    latitude: Mapped[float]
    longitude: Mapped[float]
    location_status: Mapped[str] = mapped_column(String(12), server_default="unverified")
    location_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    accommodation_type: Mapped[str] = mapped_column(String(40))
    name: Mapped[str | None] = mapped_column(String(300))
    arrival_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    departure_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    overnight_dates: Mapped[list[str]] = mapped_column(JSON)
    provisional_date: Mapped[str | None] = mapped_column(String(10))
    stationary_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    automation: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, server_default="{}")
    retrospective_dates: Mapped[list[str] | None] = mapped_column(JSON)
    manual_dates: Mapped[list[str] | None] = mapped_column(JSON)
    manual: Mapped[bool] = mapped_column(server_default=false(), default=False)
    deleted: Mapped[bool] = mapped_column(server_default=false(), default=False)
    suppressed_dates: Mapped[list[str]] = mapped_column(JSON, default=list)
    enrichment_key: Mapped[str | None] = mapped_column(String(50))
    field_nights: Mapped[dict[str, NightEvidence] | None] = mapped_column(JSON)

    @property
    def night_count(self) -> int:
        return len(self.overnight_dates)


class OvernightLookup(Base):
    __tablename__ = "overnight_osm_lookups"

    checked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    failed: Mapped[bool]
    key: Mapped[str] = mapped_column(String(50), primary_key=True)
    accommodation_type: Mapped[str] = mapped_column(String(40))
    name: Mapped[str | None] = mapped_column(String(300))
