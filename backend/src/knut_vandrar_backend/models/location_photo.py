"""Location editorial choices and storage for direct uploads."""

from uuid import UUID

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, attribute_keyed_dict, mapped_column, relationship

from knut_vandrar_backend.database.base import Base
from knut_vandrar_backend.models.location import Authored, Localized
from knut_vandrar_backend.models.photo import Photo


class LocationPhotoPosition(Base):
    """Linked photos have a slot even while their text is still inherited."""

    __tablename__ = "location_photo_positions"
    location_id: Mapped[UUID] = mapped_column(
        ForeignKey("hiking_locations.id", ondelete="CASCADE"), primary_key=True
    )
    source_id: Mapped[UUID] = mapped_column(
        ForeignKey("hike_photos.id", ondelete="CASCADE"), primary_key=True
    )
    sort_order: Mapped[int]


class LocationPhoto(Authored, Base):
    __tablename__ = "location_photos"
    __table_args__ = (
        UniqueConstraint("location_id", "id", name="uq_location_photo_owner"),
        UniqueConstraint("location_id", "featured_slot", name="uq_location_featured"),
        CheckConstraint(
            "featured_slot BETWEEN 1 AND 3 AND visible OR featured_slot IS NULL",
            name="ck_location_featured",
        ),
        CheckConstraint(
            "(source_id IS NULL AND digest IS NOT NULL AND original_type IS NOT NULL AND width IS NOT NULL AND height IS NOT NULL) OR "
            "(source_id IS NOT NULL AND digest IS NULL AND original_type IS NULL AND width IS NULL AND height IS NULL)",
            name="ck_location_photo_storage",
        ),
    )
    location_id: Mapped[UUID] = mapped_column(ForeignKey("hiking_locations.id", ondelete="CASCADE"))
    source_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("hike_photos.id", ondelete="CASCADE"), unique=True
    )
    source: Mapped[Photo | None] = relationship(viewonly=True)
    visible: Mapped[bool] = mapped_column(default=False)
    featured_slot: Mapped[int | None]
    sort_order: Mapped[int] = mapped_column(default=0)
    original_type: Mapped[str | None] = mapped_column(String(100))
    digest: Mapped[str | None] = mapped_column(String(64))
    width: Mapped[int | None]
    height: Mapped[int | None]
    derivatives: Mapped[dict[str, "LocationPhotoDerivative"]] = relationship(
        collection_class=attribute_keyed_dict("kind"), cascade="all, delete-orphan", lazy="selectin"
    )


class LocationPhotoDerivative(Base):
    __tablename__ = "location_photo_derivatives"
    photo_id: Mapped[UUID] = mapped_column(
        ForeignKey("location_photos.id", ondelete="CASCADE"), primary_key=True
    )
    kind: Mapped[str] = mapped_column(String(24), primary_key=True)
    sha256: Mapped[str] = mapped_column(String(64))
    width: Mapped[int]


class LocationPhotoTranslation(Localized, Base):
    __tablename__ = "location_photo_translations"
    photo_id: Mapped[UUID] = mapped_column(
        ForeignKey("location_photos.id", ondelete="CASCADE"), primary_key=True
    )
    caption: Mapped[str | None] = mapped_column(Text)
    alt: Mapped[str] = mapped_column(String(1000), default="")


class LocationCover(Base):
    __tablename__ = "location_covers"
    __table_args__ = (
        ForeignKeyConstraint(
            ("location_id", "photo_id"),
            ("location_photos.location_id", "location_photos.id"),
            ondelete="CASCADE",
            name="fk_location_cover_owned_photo",
        ),
    )
    location_id: Mapped[UUID] = mapped_column(
        ForeignKey("hiking_locations.id", ondelete="CASCADE"), primary_key=True
    )
    photo_id: Mapped[UUID]
    sha256: Mapped[str] = mapped_column(String(64))
    assets: Mapped[dict[str, "LocationCoverDerivative"]] = relationship(
        collection_class=attribute_keyed_dict("kind"), cascade="all, delete-orphan"
    )


class LocationCoverDerivative(Base):
    __tablename__ = "location_cover_derivatives"
    location_id: Mapped[UUID] = mapped_column(
        ForeignKey("location_covers.location_id", ondelete="CASCADE"), primary_key=True
    )
    kind: Mapped[str] = mapped_column(String(16), primary_key=True)
    sha256: Mapped[str] = mapped_column(String(64))
