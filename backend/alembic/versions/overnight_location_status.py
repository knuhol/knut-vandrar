"""Track water validation separately from overnight confirmation."""

import sqlalchemy as sa

from alembic import op

revision = "034_overnight_location_status"
down_revision = "033_overnight_stays"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "overnight_stays",
        sa.Column("location_status", sa.String(12), nullable=False, server_default="unverified"),
    )
    op.add_column("overnight_stays", sa.Column("location_checked_at", sa.DateTime(timezone=True)))
    op.create_index(
        "ix_overnight_stays_location_check",
        "overnight_stays",
        ["location_status", "location_checked_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_overnight_stays_location_check", table_name="overnight_stays")
    op.drop_column("overnight_stays", "location_checked_at")
    op.drop_column("overnight_stays", "location_status")
