"""Shared tag definitions, ordered groups and entity-owned assignments."""

from enum import StrEnum
from uuid import UUID

from sqlalchemy import JSON, CheckConstraint, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from knut_vandrar_backend.database.base import Base
from knut_vandrar_backend.models.location import Authored, Localized


class TagEntity(StrEnum):
    HIKE = "hike"
    TRAIL = "trail"
    HIKING_AREA = "hiking_area"


class TagGroup(Authored, Base):
    __tablename__ = "tag_groups"

    name: Mapped[str] = mapped_column(String(200))
    applies_to: Mapped[list[TagEntity] | None] = mapped_column(JSON(none_as_null=True))
    position: Mapped[int] = mapped_column(Integer)
    __table_args__ = (CheckConstraint("position >= 0", name="ck_tag_group_position"),)


class Tag(Authored, Base):
    __tablename__ = "tags"

    name_key: Mapped[str] = mapped_column(Text, unique=True)
    icon: Mapped[str] = mapped_column(String(80))
    applies_to: Mapped[list[TagEntity] | None] = mapped_column(JSON(none_as_null=True))
    group_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("tag_groups.id", ondelete="RESTRICT"), index=True
    )
    position: Mapped[int] = mapped_column(Integer)
    __table_args__ = (
        CheckConstraint("position >= 0", name="ck_tag_position"),
        CheckConstraint("group_id IS NULL OR applies_to IS NULL", name="ck_tag_inherited_scope"),
    )


class TagTranslation(Localized, Base):
    __tablename__ = "tag_translations"

    tag_id: Mapped[UUID] = mapped_column(
        ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True
    )
    name: Mapped[str] = mapped_column(String(200))


class HikeTag(Base):
    __tablename__ = "hike_tags"

    hike_id: Mapped[UUID] = mapped_column(
        ForeignKey("hikes.id", ondelete="CASCADE"), primary_key=True
    )
    tag_id: Mapped[UUID] = mapped_column(
        ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True, index=True
    )


class LocationTag(Base):
    __tablename__ = "location_tags"

    location_id: Mapped[UUID] = mapped_column(
        ForeignKey("hiking_locations.id", ondelete="CASCADE"), primary_key=True
    )
    tag_id: Mapped[UUID] = mapped_column(
        ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True, index=True
    )
