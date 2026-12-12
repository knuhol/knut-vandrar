"""Durable Garmin fixes and per-hike synchronization state."""

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from sqlalchemy import JSON, CheckConstraint, DateTime, ForeignKey, Index, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from knut_vandrar_backend.database.base import Base
from knut_vandrar_backend.tracking.credentials import decrypt_password, encrypt_password

DEFAULT_TRACKING_INTERVAL_MINUTES = 10


ImportedSource = Literal["recorded", "mapshare"]
ObservationSource = Literal["recorded", "mapshare", "live"]


class HikeRecordedFile(Base):
    """The immutable parts of a hike's one current actual GPX dataset."""

    __tablename__ = "hike_recorded_files"

    hike_id: Mapped[UUID] = mapped_column(
        ForeignKey("hikes.id", ondelete="CASCADE"), primary_key=True
    )
    position: Mapped[int] = mapped_column(primary_key=True)
    filename: Mapped[str] = mapped_column(String(255))
    digest: Mapped[str] = mapped_column(String(64))
    first_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    point_count: Mapped[int | None]


class HikeMapShareFile(Base):
    """The stored KML and its provenance for the current imported inReach dataset."""

    __tablename__ = "hike_mapshare_files"
    __table_args__ = (
        CheckConstraint(
            "evidence_origin IN ('original-kml', 'recovered-kml')",
            name="ck_hike_mapshare_files_evidence_origin",
        ),
    )

    hike_id: Mapped[UUID] = mapped_column(
        ForeignKey("hikes.id", ondelete="CASCADE"), primary_key=True
    )
    filename: Mapped[str] = mapped_column(String(255))
    digest: Mapped[str] = mapped_column(String(64))
    evidence_origin: Mapped[Literal["original-kml", "recovered-kml"]] = mapped_column(String(16))
    retrieved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    duplicates: Mapped[int] = mapped_column(default=0, server_default="0")


class HikeNormalizedEvidence(Base):
    """Private lossless evidence when an original cannot reproduce historical fixes."""

    __tablename__ = "hike_normalized_evidence"
    __table_args__ = (
        CheckConstraint("source IN ('recorded', 'mapshare')", name="ck_normalized_evidence_source"),
    )

    hike_id: Mapped[UUID] = mapped_column(
        ForeignKey("hikes.id", ondelete="CASCADE"), primary_key=True
    )
    source: Mapped[ImportedSource] = mapped_column(String(10), primary_key=True)
    digest: Mapped[str] = mapped_column(String(64))


class HikeImportOperation(Base):
    """Receipts for retrying the same explicit creation or import."""

    __tablename__ = "hike_import_operations"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    hike_id: Mapped[UUID] = mapped_column(ForeignKey("hikes.id", ondelete="CASCADE"), index=True)
    fingerprint: Mapped[str] = mapped_column(String(64))
    outcome: Mapped[dict[str, Any]] = mapped_column(JSON)


class GarminPoint(Base):
    __tablename__ = "garmin_points"
    __table_args__ = (
        Index("ix_garmin_points_hike_time", "hike_id", "source", "recorded_at"),
        CheckConstraint("source = 'live'", name="ck_garmin_points_live_only"),
    )

    hike_id: Mapped[UUID] = mapped_column(
        ForeignKey("hikes.id", ondelete="CASCADE"), primary_key=True
    )
    source_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    source: Mapped[ObservationSource] = mapped_column(
        String(10), default="live", server_default="live"
    )
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    retrieved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    data: Mapped[dict[str, Any]] = mapped_column(JSON)


class GarminSync(Base):
    __tablename__ = "garmin_sync"

    hike_id: Mapped[UUID] = mapped_column(
        ForeignKey("hikes.id", ondelete="CASCADE"), primary_key=True
    )
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    attempted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    succeeded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    covered_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    retry_after: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class GarminSettings(Base):
    __tablename__ = "garmin_settings"
    __table_args__ = (CheckConstraint("id = 1", name="ck_garmin_settings_singleton"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    password_ciphertext: Mapped[str | None] = mapped_column(Text)
    discovery_next_poll: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    discovery_cursor: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    armed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    tracking_interval_minutes: Mapped[int] = mapped_column(
        server_default=text(str(DEFAULT_TRACKING_INTERVAL_MINUTES))
    )
    verification: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    poll_target: Mapped[str | None] = mapped_column(String(64))
    poll_attempted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    poll_succeeded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    poll_error: Mapped[str | None] = mapped_column(String(256))

    @property
    def password(self) -> str:
        return decrypt_password(self.password_ciphertext)

    @password.setter
    def password(self, value: str) -> None:
        self.password_ciphertext = encrypt_password(value)


class HikeReplay(Base):
    """Fixture association and the last committed position of an operational replay."""

    __tablename__ = "hike_replays"

    hike_id: Mapped[UUID] = mapped_column(
        ForeignKey("hikes.id", ondelete="CASCADE"), primary_key=True
    )
    fixture_id: Mapped[UUID] = mapped_column()
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    fixture_revision: Mapped[str | None] = mapped_column(String(64))
    position: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    end_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    running_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    speed: Mapped[int] = mapped_column(server_default=text("60"), default=60)
