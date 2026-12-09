"""Retain the original KML of future inReach imports."""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "061_mapshare_import_file"
down_revision: str | Sequence[str] | None = "060_v50_stage_automation"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "hike_mapshare_files",
        sa.Column(
            "hike_id", sa.Uuid(), sa.ForeignKey("hikes.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column("filename", sa.String(255), nullable=False),
        sa.Column("digest", sa.String(64), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("hike_mapshare_files")
