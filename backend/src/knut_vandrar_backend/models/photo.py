"""Gallery metadata; image files live in private persistent storage."""

from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, attribute_keyed_dict, mapped_column, relationship

from knut_vandrar_backend.database.base import Base
from knut_vandrar_backend.models.location import Authored, Localized

FEATURED_PHOTO_LIMIT = 3


class Photo(Authored, Base):
    __tablename__ = "hike_photos"
    __table_args__ = (
        Index("ix_hike_photos_order", "hike_id", "sort_order", "id"),
        UniqueConstraint("hike_id", "id", name="uq_hike_photos_owner_id"),
        UniqueConstraint("hike_id", "featured_slot", name="uq_hike_photos_featured_slot"),
        CheckConstraint(
            f"featured_slot BETWEEN 1 AND {FEATURED_PHOTO_LIMIT}",
            name="ck_hike_photos_featured_slot",
        ),
    )
    hike_id: Mapped[UUID] = mapped_column(ForeignKey("hikes.id", ondelete="CASCADE"))
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    featured_slot: Mapped[int | None] = mapped_column(Integer)
    original_type: Mapped[str] = mapped_column(String(100))
    digest: Mapped[str] = mapped_column(String(64))
    width: Mapped[int] = mapped_column(Integer)
    height: Mapped[int] = mapped_column(Integer)
    derivatives: Mapped[dict[str, "PhotoDerivative"]] = relationship(
        collection_class=attribute_keyed_dict("kind"), cascade="all, delete-orphan", lazy="selectin"
    )


class PhotoDerivative(Base):
    __tablename__ = "hike_photo_derivatives"

    photo_id: Mapped[UUID] = mapped_column(
        ForeignKey("hike_photos.id", ondelete="CASCADE"), primary_key=True
    )
    kind: Mapped[str] = mapped_column(String(24), primary_key=True)
    sha256: Mapped[str] = mapped_column(String(64))
    width: Mapped[int] = mapped_column(Integer)


class PhotoTranslation(Localized, Base):
    __tablename__ = "photo_translations"
    photo_id: Mapped[UUID] = mapped_column(
        ForeignKey("hike_photos.id", ondelete="CASCADE"), primary_key=True
    )
    caption: Mapped[str | None] = mapped_column(Text)
    alt: Mapped[str] = mapped_column(String(1000), default="")
