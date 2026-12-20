"""Hike records, localized text, cards, and generated translation history."""

from datetime import UTC, datetime
from decimal import Decimal
from typing import TYPE_CHECKING, Any, Literal
from uuid import UUID, uuid4

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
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
from sqlalchemy.engine import Dialect
from sqlalchemy.orm import Mapped, attribute_keyed_dict, mapped_column, relationship
from sqlalchemy.types import TypeDecorator

from knut_vandrar_backend.database.base import Base
from knut_vandrar_backend.models.enums import (
    HikeStatus,
    RouteDirection,
)
from knut_vandrar_backend.models.photo import Photo
from knut_vandrar_backend.settings import DEFAULT_HIKE_TIME_ZONE

if TYPE_CHECKING:
    from knut_vandrar_backend.models.location import HikingLocation

json_type = JSON().with_variant(JSONB(), "postgresql")


class _SQLiteHikeInstant(TypeDecorator[datetime]):
    """SQLite stores datetimes without offsets. Write and read hike clock values in UTC."""

    impl = DateTime
    cache_ok = True

    def process_bind_param(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        if value is None or value.tzinfo is None:
            return value

        return value.astimezone(UTC)

    def process_result_value(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        if value is None or value.tzinfo is not None:
            return value

        return value.replace(tzinfo=UTC)


_hike_instant = DateTime(timezone=True).with_variant(_SQLiteHikeInstant(), "sqlite")


class Hike(Base):
    """The initial status limits later transitions, including for imported hikes."""

    __tablename__ = "hikes"
    __table_args__ = (
        # Only one published hike may be ongoing across the entire catalogue.
        Index(
            "uq_hikes_one_ongoing",
            "status",
            unique=True,
            postgresql_where=text("status = 'ongoing'"),
            sqlite_where=text("status = 'ongoing'"),
        ),
        # Each endpoint and the optional stop require a complete coordinate pair.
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
        # The stage range can narrow a selected template.
        CheckConstraint("(start_stage IS NULL) = (end_stage IS NULL)", name="ck_stages_pair"),
        CheckConstraint(
            "(track_collection_id IS NULL) = (route_direction IS NULL)",
            name="ck_hike_route_direction",
        ),
        CheckConstraint(
            "track_collection_id IS NOT NULL OR start_stage IS NULL", name="ck_hike_route_scope"
        ),
        # Publication and lifecycle
        CheckConstraint("status <> 'ongoing' OR published", name="ck_hike_ongoing_published"),
        CheckConstraint(
            "initial_status = 'planned' OR (initial_status = 'ongoing' AND status <> 'planned') "
            "OR (initial_status IN ('completed', 'aborted') AND status IN ('completed', 'aborted'))",
            name="ck_hike_lifecycle_floor",
        ),
        # Tracking allows coincident fixes. Planned and actual intervals must be positive.
        CheckConstraint(
            "tracking_start_at IS NULL OR tracking_end_at IS NULL OR tracking_end_at >= tracking_start_at",
            name="ck_hike_tracking_time_order",
        ),
        CheckConstraint("distance_km IS NULL OR distance_km >= 0", name="ck_hike_distance"),
        CheckConstraint("ascent_m IS NULL OR ascent_m >= 0", name="ck_hike_ascent"),
        CheckConstraint(
            "planned_start_at IS NULL OR planned_end_at IS NULL OR planned_end_at > planned_start_at",
            name="ck_hike_planned_time_order",
        ),
        CheckConstraint(
            "actual_start_at IS NULL OR actual_end_at IS NULL OR actual_end_at > actual_start_at",
            name="ck_hike_actual_time_order",
        ),
    )

    # Identity and visibility
    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    published: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=true())
    private: Mapped[bool] = mapped_column(default=False, server_default=false())

    # Discovery and imported suggestions
    discovery_naming: Mapped[dict[str, Any]] = mapped_column(
        json_type, default=dict, server_default="{}"
    )
    automation: Mapped[dict[str, Any]] = mapped_column(json_type, default=dict, server_default="{}")
    imported_candidates: Mapped[dict[str, Any]] = mapped_column(
        json_type, default=dict, server_default="{}"
    )

    # Location and route template
    location_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("hiking_locations.id", ondelete="RESTRICT"), nullable=True
    )
    track_collection_id: Mapped[UUID | None] = mapped_column(
        ForeignKey(
            "track_collections.id",
            ondelete="RESTRICT",
            use_alter=True,
            name="fk_hike_track_collection",
        ),
        nullable=True,
        index=True,
    )

    # Lifecycle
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
    initial_status: Mapped[HikeStatus] = mapped_column(
        SqlEnum(
            HikeStatus,
            name="hike_status",
            values_callable=lambda values: [value.value for value in values],
            validate_strings=True,
        ),
        default=lambda context: (
            context.get_current_parameters().get("status") or HikeStatus.PLANNED
        ),
    )
    provisional: Mapped[bool] = mapped_column(default=False, server_default=false())

    # Tracking window, independent of planned and actual hiking times
    tracking_start_at: Mapped[datetime | None] = mapped_column(_hike_instant)
    tracking_end_at: Mapped[datetime | None] = mapped_column(_hike_instant)

    # Traversal of the selected template, scoped by start_stage and end_stage below
    route_direction: Mapped[RouteDirection | None] = mapped_column(
        SqlEnum(
            RouteDirection,
            name="route_direction",
            values_callable=lambda values: [value.value for value in values],
            validate_strings=True,
        )
    )

    # Schedule and actual journey
    planned_start_at: Mapped[datetime | None] = mapped_column(_hike_instant)
    planned_end_at: Mapped[datetime | None] = mapped_column(_hike_instant)

    actual_start_at: Mapped[datetime | None] = mapped_column(_hike_instant)
    actual_end_at: Mapped[datetime | None] = mapped_column(_hike_instant)

    # Omission uses the server default. Explicit None must be stored as SQL NULL.
    time_zone: Mapped[str | None] = mapped_column(
        String(64).evaluates_none(), server_default=DEFAULT_HIKE_TIME_ZONE
    )

    # Route measurements
    distance_km: Mapped[Decimal | None] = mapped_column(Numeric(8, 2))
    ascent_m: Mapped[int | None] = mapped_column(Integer)

    # Endpoints
    start_point: Mapped[str | None] = mapped_column(String(300))
    end_point: Mapped[str | None] = mapped_column(String(300))

    start_latitude: Mapped[Decimal | None] = mapped_column(Numeric(9, 6))
    end_latitude: Mapped[Decimal | None] = mapped_column(Numeric(9, 6))
    start_longitude: Mapped[Decimal | None] = mapped_column(Numeric(9, 6))
    end_longitude: Mapped[Decimal | None] = mapped_column(Numeric(9, 6))

    # Where the hike stopped, distinct from its planned finish
    stop_latitude: Mapped[Decimal | None] = mapped_column(Numeric(9, 6))
    stop_longitude: Mapped[Decimal | None] = mapped_column(Numeric(9, 6))
    stop_stage: Mapped[UUID | None] = mapped_column(
        ForeignKey(
            "track_routes.id", ondelete="RESTRICT", use_alter=True, name="fk_hike_stop_stage"
        )
    )

    # Named route reference
    named_route_name: Mapped[str | None] = mapped_column(String(200))
    named_route_url: Mapped[str | None] = mapped_column(String(2048))

    # Inclusive stage boundaries
    start_stage: Mapped[UUID | None] = mapped_column(
        ForeignKey(
            "track_routes.id", ondelete="RESTRICT", use_alter=True, name="fk_hike_start_stage"
        )
    )
    end_stage: Mapped[UUID | None] = mapped_column(
        ForeignKey("track_routes.id", ondelete="RESTRICT", use_alter=True, name="fk_hike_end_stage")
    )

    # Record timestamps
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    # The location is shared. The hike owns its editorial content and media.
    location: Mapped["HikingLocation | None"] = relationship()

    translations: Mapped[list["HikeTranslation"]] = relationship(
        back_populates="hike", cascade="all, delete-orphan"
    )
    cards: Mapped[list["HikeInfoCard"]] = relationship(
        back_populates="hike", cascade="all, delete-orphan", order_by="HikeInfoCard.sort_order"
    )

    photos: Mapped[list["Photo"]] = relationship(cascade="all, delete-orphan")
    cover_image: Mapped["HikeCover | None"] = relationship(
        back_populates="hike", cascade="all, delete-orphan", uselist=False
    )


CoverVariant = Literal["card", "mobile", "desktop", "wide"]


class HikeCover(Base):
    """A cover must reference a photo owned by this same hike."""

    __tablename__ = "hike_covers"
    __table_args__ = (
        ForeignKeyConstraint(
            ("hike_id", "photo_id"),
            ("hike_photos.hike_id", "hike_photos.id"),
            ondelete="CASCADE",
            name="fk_hike_covers_owned_photo",
        ),
    )

    hike_id: Mapped[UUID] = mapped_column(
        ForeignKey("hikes.id", ondelete="CASCADE"), primary_key=True
    )
    photo_id: Mapped[UUID]

    content_type: Mapped[str] = mapped_column(String(100))
    sha256: Mapped[str] = mapped_column(String(64))

    hike: Mapped[Hike] = relationship(back_populates="cover_image")
    photo: Mapped[Photo] = relationship(lazy="joined", viewonly=True)
    assets: Mapped[dict[str, "HikeCoverDerivative"]] = relationship(
        collection_class=attribute_keyed_dict("kind"), cascade="all, delete-orphan"
    )


class HikeCoverDerivative(Base):
    __tablename__ = "hike_cover_derivatives"
    __table_args__ = (
        CheckConstraint(
            "kind IN ('card', 'mobile', 'desktop', 'wide')",
            name="ck_hike_cover_derivative_kind",
        ),
    )

    hike_id: Mapped[UUID] = mapped_column(
        ForeignKey("hike_covers.hike_id", ondelete="CASCADE"), primary_key=True
    )
    kind: Mapped[str] = mapped_column(String(16), primary_key=True)

    sha256: Mapped[str] = mapped_column(String(64))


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
    hiking_locality: Mapped[str | None] = mapped_column(String(160))
    tagline: Mapped[str | None] = mapped_column(String(500))
    summary_markdown: Mapped[str] = mapped_column(Text, nullable=False)
    description_markdown: Mapped[str | None] = mapped_column(Text)
    article_source_locale: Mapped[str | None] = mapped_column(String(12))

    slug: Mapped[str] = mapped_column(String(260), nullable=False)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    hike: Mapped[Hike] = relationship(back_populates="translations")


class HikeSlugAlias(Base):
    """Keep earlier URLs resolvable within their original locale."""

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
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    data: Mapped[dict[str, Any]] = mapped_column(json_type, nullable=False)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    hike: Mapped[Hike] = relationship(back_populates="cards")


class HikeRouteCountries(Base):
    """A replaceable projection of observed country codes from current route evidence."""

    __tablename__ = "hike_route_countries"

    hike_id: Mapped[UUID] = mapped_column(
        ForeignKey("hikes.id", ondelete="CASCADE"), primary_key=True
    )

    status: Mapped[str] = mapped_column(String(12))
    country_codes: Mapped[list[str]] = mapped_column(JSON)

    hike_updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    checked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
