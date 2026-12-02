"""Persist MapShare verification and polling diagnostics."""

import sqlalchemy as sa

from alembic import op

revision = "045_mapshare_operations"
down_revision = "044_drop_overnight_totals"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("garmin_settings", sa.Column("verification", sa.JSON()))
    op.add_column("garmin_settings", sa.Column("poll_target", sa.String(64)))
    op.add_column("garmin_settings", sa.Column("poll_attempted_at", sa.DateTime(timezone=True)))
    op.add_column("garmin_settings", sa.Column("poll_succeeded_at", sa.DateTime(timezone=True)))
    op.add_column("garmin_settings", sa.Column("poll_error", sa.String(256)))


def downgrade():
    for column in (
        "poll_error",
        "poll_succeeded_at",
        "poll_attempted_at",
        "poll_target",
        "verification",
    ):
        op.drop_column("garmin_settings", column)
