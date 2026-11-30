"""Hike records, localized text, cards, and generated translation history."""

from datetime import datetime
from decimal import Decimal
from typing import TYPE_CHECKING, Any, Literal
from uuid import UUID, uuid4

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    false,
    func,
    text,
    true,
)
from sqlalchemy import (
    Enum as SqlEnum,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, attribute_keyed_dict, mapped_column, relationship

from knut_vandrar_backend.database.base import Base
from knut_vandrar_backend.models.enums import (
    Direction,
    HikeStatus,
    RouteScope,
    TranslationReviewStatus,
)
from knut_vandrar_backend.models.photo import Photo
from knut_vandrar_backend.settings import DEFAULT_HIKE_TIME_ZONE

if TYPE_CHECKING:
    from knut_vandrar_backend.models.location import HikingLocation

JsonType = JSON().with_variant(JSONB(), "postgresql")


class Hike(Base):
    __tablename__ = "hikes"
    __table_args__ = (
        Index(
            "uq_hikes_one_ongoing",
            "status",
            unique=True,
            postgresql_where=text("status = 'ongoing'"),
            sqlite_where=text("status = 'ongoing'"),
        ),
        CheckConstraint(
            "(start_latitude IS NULL) = (start_longitude IS NULL)", name="ck_start_coordinates_pair"
        ),
        CheckConstraint(
            "start_latitude BETWEEN -90 AND 90 AND start_longitude BETWEEN -180 AND 180",
            name="ck_start_coordinates_range",
        ),
        CheckConstraint(
            "(end_latitude IS NULL) = (end_longitude IS NULL)", name="ck_end_coordinates_pair"
        ),
        CheckConstraint(
            "end_latitude BETWEEN -90 AND 90 AND end_longitude BETWEEN -180 AND 180",
            name="ck_end_coordinates_range",
        ),
        CheckConstraint(
            "(stop_latitude IS NULL) = (stop_longitude IS NULL)", name="ck_stop_coordinates_pair"
        ),
        CheckConstraint(
            "stop_latitude BETWEEN -90 AND 90 AND stop_longitude BETWEEN -180 AND 180",
            name="ck_stop_coordinates_range",
        ),
        CheckConstraint(
            "stop_stage IS NULL OR stop_latitude IS NOT NULL", name="ck_stop_stage_coordinates"
        ),
        CheckConstraint("(start_stage IS NULL) = (end_stage IS NULL)", name="ck_stages_pair"),
        CheckConstraint("start_stage > 0 AND end_stage > 0", name="ck_stages_positive"),
        CheckConstraint("distance_km IS NULL OR distance_km >= 0", name="ck_hike_distance"),
        CheckConstraint("ascent_m IS NULL OR ascent_m >= 0", name="ck_hike_ascent"),
        CheckConstraint(
            "planned_start_at IS NULL OR planned_end_at IS NULL OR planned_end_at > planned_start_at",
            name="ck_hike_planned_time_order",
        ),
        CheckConstraint(
            "actual_start_at IS NULL OR actual_end_at IS NULL OR actual_end_at >= actual_start_at",
            name="ck_hike_actual_time_order",
        ),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    published: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=true())
    import_sources: Mapped[dict[str, Any]] = mapped_column(
        JsonType, default=dict, server_default="{}"
    )
    location_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("hiking_locations.id", ondelete="SET NULL"), nullable=True
    )
    track_collection_id: Mapped[UUID | None] = mapped_column(
        ForeignKey(
            "track_collections.id",
            ondelete="SET NULL",
            use_alter=True,
            name="fk_hike_track_collection",
        ),
        nullable=True,
        index=True,
    )
    status: Mapped[HikeStatus] = mapped_column(
        SqlEnum(
            HikeStatus,
            name="hike_status",
            values_callable=lambda values: [value.value for value in values],
            validate_strings=True,
        ),
        nullable=False,
        default=HikeStatus.PLANNED,
    )
    planned_start_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    planned_end_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    actual_start_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    actual_end_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    time_zone: Mapped[str] = mapped_column(String(64), server_default=DEFAULT_HIKE_TIME_ZONE)
    overnight_stays_recorded: Mapped[bool] = mapped_column(server_default=false(), default=False)
    distance_km: Mapped[Decimal | None] = mapped_column(Numeric(8, 2))
    ascent_m: Mapped[int | None] = mapped_column(Integer)
    start_point: Mapped[str | None] = mapped_column(String(300))
    end_point: Mapped[str | None] = mapped_column(String(300))
    start_latitude: Mapped[Decimal | None] = mapped_column(Numeric(9, 6))
    end_latitude: Mapped[Decimal | None] = mapped_column(Numeric(9, 6))
    start_longitude: Mapped[Decimal | None] = mapped_column(Numeric(9, 6))
    end_longitude: Mapped[Decimal | None] = mapped_column(Numeric(9, 6))
    stop_latitude: Mapped[Decimal | None] = mapped_column(Numeric(9, 6))
    stop_longitude: Mapped[Decimal | None] = mapped_column(Numeric(9, 6))
    stop_stage: Mapped[str | None] = mapped_column(String(40))
    direction: Mapped[Direction | None] = mapped_column(
        SqlEnum(
            Direction, name="direction", values_callable=lambda values: [v.value for v in values]
        )
    )
    route_scope: Mapped[RouteScope | None] = mapped_column(
        SqlEnum(
            RouteScope, name="route_scope", values_callable=lambda values: [v.value for v in values]
        )
    )
    is_loop: Mapped[bool | None] = mapped_column(Boolean)
    named_route_name: Mapped[str | None] = mapped_column(String(200))
    named_route_url: Mapped[str | None] = mapped_column(String(2048))
    start_stage: Mapped[int | None] = mapped_column(Integer)
    end_stage: Mapped[int | None] = mapped_column(Integer)
    overnights_recorded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    source_revision: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    location: Mapped["HikingLocation | None"] = relationship()
    translations: Mapped[list["HikeTranslation"]] = relationship(
        back_populates="hike", cascade="all, delete-orphan"
    )
    cards: Mapped[list["HikeInfoCard"]] = relationship(
        back_populates="hike", cascade="all, delete-orphan", order_by="HikeInfoCard.sort_order"
    )
    photos: Mapped[list["Photo"]] = relationship(cascade="all, delete-orphan")
    cover_image: Mapped["HikeCoverImage | None"] = relationship(
        back_populates="hike", cascade="all, delete-orphan", uselist=False
    )


CoverVariant = Literal["card", "mobile", "desktop", "wide"]
COVER_ASSET_NAMES = frozenset({"original", "card", "mobile", "desktop", "wide"})


class HikeCoverImage(Base):
    __tablename__ = "hike_cover_images"

    hike_id: Mapped[UUID] = mapped_column(
        ForeignKey("hikes.id", ondelete="CASCADE"), primary_key=True
    )
    content_type: Mapped[str] = mapped_column(String(100), nullable=False)
    content: Mapped[bytes] = mapped_column(LargeBinary, nullable=False, deferred=True)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    hike: Mapped[Hike] = relationship(back_populates="cover_image")
    assets: Mapped[dict[str, "HikeCoverAsset"]] = relationship(
        collection_class=attribute_keyed_dict("kind"), cascade="all, delete-orphan"
    )

    def set_asset(self, kind: str, content: bytes, sha256: str) -> None:
        asset = self.assets.get(kind)
        if asset is None:
            asset = HikeCoverAsset(kind=kind)
            self.assets[kind] = asset
        asset.content = content
        asset.sha256 = sha256


class HikeCoverAsset(Base):
    __tablename__ = "hike_cover_assets"
    __table_args__ = (
        CheckConstraint(
            "kind IN ('original', 'card', 'mobile', 'desktop', 'wide')",
            name="ck_hike_cover_asset_kind",
        ),
    )

    hike_id: Mapped[UUID] = mapped_column(
        ForeignKey("hike_cover_images.hike_id", ondelete="CASCADE"), primary_key=True
    )
    kind: Mapped[str] = mapped_column(String(16), primary_key=True)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    content: Mapped[bytes] = mapped_column(LargeBinary, nullable=False, deferred=True)


class HikeTranslation(Base):
    __tablename__ = "hike_translations"
    __table_args__ = (
        UniqueConstraint("hike_id", "locale_code", name="uq_hike_translation_locale"),
        UniqueConstraint("locale_code", "slug", name="uq_hike_translation_slug"),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    hike_id: Mapped[UUID] = mapped_column(ForeignKey("hikes.id", ondelete="CASCADE"))
    locale_code: Mapped[str] = mapped_column(ForeignKey("languages.code", ondelete="RESTRICT"))
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    tagline: Mapped[str | None] = mapped_column(String(500))
    summary_markdown: Mapped[str] = mapped_column(Text, nullable=False)
    description_markdown: Mapped[str | None] = mapped_column(Text)
    slug: Mapped[str] = mapped_column(String(260), nullable=False)
    source_revision: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    profile_fingerprint: Mapped[str | None] = mapped_column(String(64))
    review_status: Mapped[TranslationReviewStatus] = mapped_column(
        SqlEnum(
            TranslationReviewStatus,
            name="translation_review_status",
            values_callable=lambda values: [value.value for value in values],
            validate_strings=True,
        ),
        nullable=False,
        default=TranslationReviewStatus.UNREVIEWED,
    )
    provider: Mapped[str | None] = mapped_column(String(60))
    model: Mapped[str | None] = mapped_column(String(120))
    generated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    hike: Mapped[Hike] = relationship(back_populates="translations")
    versions: Mapped[list["HikeTranslationVersion"]] = relationship(
        back_populates="translation",
        cascade="all, delete-orphan",
        order_by="HikeTranslationVersion.version",
    )


class HikeTranslationVersion(Base):
    __tablename__ = "hike_translation_versions"
    __table_args__ = (UniqueConstraint("translation_id", "version"),)

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    translation_id: Mapped[UUID] = mapped_column(
        ForeignKey("hike_translations.id", ondelete="CASCADE")
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    tagline: Mapped[str | None] = mapped_column(String(500))
    summary_markdown: Mapped[str] = mapped_column(Text, nullable=False)
    description_markdown: Mapped[str | None] = mapped_column(Text)
    slug: Mapped[str] = mapped_column(String(260), nullable=False)
    source_revision: Mapped[int] = mapped_column(Integer, nullable=False)
    profile_fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)
    provider: Mapped[str] = mapped_column(String(60), nullable=False)
    model: Mapped[str] = mapped_column(String(120), nullable=False)
    input_tokens: Mapped[int | None] = mapped_column(Integer)
    output_tokens: Mapped[int | None] = mapped_column(Integer)
    generated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    translation: Mapped[HikeTranslation] = relationship(back_populates="versions")


class HikeSlugAlias(Base):
    __tablename__ = "hike_slug_aliases"
    __table_args__ = (UniqueConstraint("locale_code", "slug", name="uq_hike_alias_slug"),)

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    hike_id: Mapped[UUID] = mapped_column(ForeignKey("hikes.id", ondelete="CASCADE"))
    locale_code: Mapped[str] = mapped_column(ForeignKey("languages.code", ondelete="RESTRICT"))
    slug: Mapped[str] = mapped_column(String(260), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class HikeInfoCard(Base):
    __tablename__ = "hike_info_cards"
    __table_args__ = (
        CheckConstraint("sort_order >= 0", name="ck_hike_info_card_sort_order"),
        UniqueConstraint("hike_id", "type", name="uq_hike_info_card_type"),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    hike_id: Mapped[UUID] = mapped_column(ForeignKey("hikes.id", ondelete="CASCADE"))
    type: Mapped[str] = mapped_column(
        String(50), ForeignKey("info_card_types.type", ondelete="RESTRICT"), nullable=False
    )
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    data: Mapped[dict[str, Any]] = mapped_column(JsonType, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    hike: Mapped[Hike] = relationship(back_populates="cards")
