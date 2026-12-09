"""Owned route templates and their canonical stages."""

from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import JSON, CheckConstraint, ForeignKey, String, UniqueConstraint, false
from sqlalchemy.orm import Mapped, mapped_column

from knut_vandrar_backend.database.base import Base


class TrackCollection(Base):
    __tablename__ = "track_collections"
    __table_args__ = (
        CheckConstraint(
            "(location_id IS NULL) <> (hike_id IS NULL)", name="ck_track_collection_owner"
        ),
        UniqueConstraint("hike_id", name="uq_track_collection_hike_owner"),
    )
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    location_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("hiking_locations.id", ondelete="RESTRICT")
    )
    hike_id: Mapped[UUID | None] = mapped_column(ForeignKey("hikes.id", ondelete="CASCADE"))
    source_id: Mapped[str] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(300))
    published: Mapped[bool] = mapped_column(default=False, server_default=false())
    details: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)


class TrackRoute(Base):
    __tablename__ = "track_routes"
    __table_args__ = (
        UniqueConstraint("collection_id", "source_id"),
        UniqueConstraint("collection_id", "position"),
        CheckConstraint("position >= 0", name="ck_track_route_position"),
    )
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    collection_id: Mapped[UUID] = mapped_column(
        ForeignKey("track_collections.id", ondelete="CASCADE")
    )
    source_id: Mapped[str] = mapped_column(String(40))
    details: Mapped[dict[str, Any]] = mapped_column(JSON)
    overrides: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    digest: Mapped[str] = mapped_column(String(64))
    position: Mapped[int]
    reverse_geometry: Mapped[bool] = mapped_column(default=False, server_default=false())
