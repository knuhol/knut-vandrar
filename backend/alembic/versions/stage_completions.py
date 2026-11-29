"""Persist automatic stage completion and manual corrections."""

import sqlalchemy as sa

from alembic import op

revision = "036_stage_completions"
down_revision = "035_accommodation_taxonomy"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "stage_completions",
        sa.Column(
            "hike_id", sa.Uuid(), sa.ForeignKey("hikes.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column(
            "track_id",
            sa.Uuid(),
            sa.ForeignKey("track_routes.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("automatic_at", sa.DateTime(timezone=True)),
        sa.Column("override_status", sa.String(12)),
        sa.Column("override_date", sa.Date()),
        sa.CheckConstraint(
            "override_status IN ('pending', 'completed', 'skipped')",
            name="ck_stage_override_status",
        ),
        sa.CheckConstraint(
            "override_date IS NULL OR (override_status IS NOT NULL AND override_status = 'completed')",
            name="ck_stage_override_date",
        ),
    )
    op.create_index("ix_stage_completions_track_id", "stage_completions", ["track_id"])


def downgrade() -> None:
    op.drop_table("stage_completions")
