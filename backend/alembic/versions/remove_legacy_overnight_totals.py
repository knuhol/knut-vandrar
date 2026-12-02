"""Remove manual overnight totals in favour of individual overnight stays."""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "044_drop_overnight_totals"
down_revision = "043_tracked_finish"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_table("hike_overnights")
    op.drop_column("hikes", "overnights_recorded_at")
    op.drop_column("hikes", "overnight_stays_recorded")


def downgrade() -> None:
    # The legacy table can be recreated, but discarded totals cannot be recovered.
    op.add_column(
        "hikes",
        sa.Column(
            "overnight_stays_recorded", sa.Boolean(), nullable=False, server_default=sa.false()
        ),
    )
    op.add_column("hikes", sa.Column("overnights_recorded_at", sa.DateTime(timezone=True)))
    op.execute(
        """
        UPDATE hikes
        SET overnight_stays_recorded = true, overnights_recorded_at = CURRENT_TIMESTAMP
        WHERE EXISTS (SELECT 1 FROM overnight_stays WHERE overnight_stays.hike_id = hikes.id)
        """
    )
    op.create_table(
        "hike_overnights",
        sa.Column("hike_id", sa.Uuid(), nullable=False),
        sa.Column(
            "accommodation_type",
            postgresql.ENUM(name="accommodation_type", create_type=False),
            nullable=False,
        ),
        sa.Column("night_count", sa.Integer(), nullable=False),
        sa.CheckConstraint("night_count > 0", name="ck_hike_overnights"),
        sa.ForeignKeyConstraint(["hike_id"], ["hikes.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("hike_id", "accommodation_type"),
    )
