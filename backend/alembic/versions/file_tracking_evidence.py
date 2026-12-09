"""Prepare immutable imported evidence references and compact derived candidates."""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "062_file_tracking_evidence"
down_revision = "061_mapshare_import_file"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "hikes",
        sa.Column("imported_candidates", postgresql.JSONB(), nullable=False, server_default="{}"),
    )
    op.add_column("hike_recorded_files", sa.Column("first_at", sa.DateTime(timezone=True)))
    op.add_column("hike_recorded_files", sa.Column("point_count", sa.Integer()))
    op.add_column("hike_mapshare_files", sa.Column("retrieved_at", sa.DateTime(timezone=True)))
    op.add_column(
        "hike_mapshare_files",
        sa.Column("duplicates", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_table(
        "hike_legacy_evidence",
        sa.Column(
            "hike_id", sa.Uuid(), sa.ForeignKey("hikes.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column("source", sa.String(10), primary_key=True),
        sa.Column("digest", sa.String(64), nullable=False),
        sa.CheckConstraint("source IN ('recorded', 'mapshare')", name="ck_legacy_evidence_source"),
    )


def downgrade() -> None:
    raise RuntimeError(
        "Restore the matched pre-migration application, database and media snapshot."
    )
