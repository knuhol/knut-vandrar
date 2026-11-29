"""Allow a recorded time in a manual stage completion override."""

import sqlalchemy as sa

from alembic import op

revision = "037_stage_override_timestamp"
down_revision = "036_stage_completions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("stage_completions", sa.Column("override_at", sa.DateTime(timezone=True)))
    op.create_check_constraint(
        "ck_stage_override_at",
        "stage_completions",
        "override_at IS NULL OR (override_status IS NOT NULL "
        "AND override_status = 'completed' AND override_date IS NULL)",
    )


def downgrade() -> None:
    op.drop_constraint("ck_stage_override_at", "stage_completions", type_="check")
    op.execute(
        "UPDATE stage_completions SET override_date = "
        "(override_at AT TIME ZONE hikes.time_zone)::date FROM hikes "
        "WHERE hikes.id = stage_completions.hike_id AND override_at IS NOT NULL"
    )
    op.drop_column("stage_completions", "override_at")
