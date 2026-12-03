"""Persist the fixture association and operational replay checkpoint."""

import sqlalchemy as sa

from alembic import op

revision = "047_operational_replay"
down_revision = "046_field_overnight_nights"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "hike_replays",
        sa.Column(
            "hike_id", sa.Uuid(), sa.ForeignKey("hikes.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column("fixture_id", sa.Uuid(), nullable=False),
        sa.Column("verified_at", sa.DateTime(timezone=True)),
        sa.Column("fixture_revision", sa.String(64)),
        sa.Column("position", sa.DateTime(timezone=True)),
        sa.Column("end_at", sa.DateTime(timezone=True)),
        sa.Column("running_since", sa.DateTime(timezone=True)),
        sa.Column("speed", sa.Integer(), nullable=False, server_default="60"),
    )


def downgrade():
    op.drop_table("hike_replays")
