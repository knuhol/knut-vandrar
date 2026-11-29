"""Add per-hike timezones and overnight accommodation records."""

import sqlalchemy as sa

from alembic import op

revision = "033_overnight_stays"
down_revision = "032_garmin_tracking_interval"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "hikes",
        sa.Column("time_zone", sa.String(64), nullable=False, server_default="Europe/Stockholm"),
    )
    op.add_column(
        "hikes",
        sa.Column(
            "overnight_stays_recorded", sa.Boolean(), nullable=False, server_default=sa.false()
        ),
    )
    op.create_table(
        "overnight_stays",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "hike_id", sa.Uuid(), sa.ForeignKey("hikes.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("latitude", sa.Float(), nullable=False),
        sa.Column("longitude", sa.Float(), nullable=False),
        sa.Column("accommodation_type", sa.String(40), nullable=False),
        sa.Column("name", sa.String(300)),
        sa.Column("arrival_at", sa.DateTime(timezone=True)),
        sa.Column("departure_at", sa.DateTime(timezone=True)),
        sa.Column("overnight_dates", sa.JSON(), nullable=False),
        sa.Column("provisional_date", sa.String(10)),
        sa.Column("stationary_since", sa.DateTime(timezone=True)),
        sa.Column("manual_dates", sa.JSON()),
        sa.Column("manual", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("deleted", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("suppressed_dates", sa.JSON(), nullable=False),
        sa.Column("enrichment_key", sa.String(50)),
    )
    op.create_index("ix_overnight_stays_hike", "overnight_stays", ["hike_id"])
    op.create_index("ix_overnight_stays_enrichment", "overnight_stays", ["enrichment_key"])
    op.create_table(
        "overnight_osm_lookups",
        sa.Column("key", sa.String(50), primary_key=True),
        sa.Column("checked_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("failed", sa.Boolean(), nullable=False),
        sa.Column("accommodation_type", sa.String(40), nullable=False),
        sa.Column("name", sa.String(300)),
    )
    op.create_index("ix_overnight_osm_lookups_checked_at", "overnight_osm_lookups", ["checked_at"])


def downgrade() -> None:
    op.drop_table("overnight_osm_lookups")
    op.drop_table("overnight_stays")
    op.drop_column("hikes", "overnight_stays_recorded")
    op.drop_column("hikes", "time_zone")
