"""Track explicit retranslation independently of target freshness."""

import sqlalchemy as sa

from alembic import op

revision = "052_retranslation_requests"
down_revision = "051_retire_bundled_translation"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "field_translations",
        sa.Column(
            "retranslation_requested", sa.Boolean(), server_default=sa.false(), nullable=False
        ),
    )
    op.add_column("field_translations", sa.Column("content_revision", sa.Uuid()))
    op.add_column("field_translations", sa.Column("text_changed_at", sa.DateTime(timezone=True)))
    op.add_column(
        "translation_source_revisions", sa.Column("changed_at", sa.DateTime(timezone=True))
    )
    op.execute("UPDATE field_translations SET content_revision = revision")
    op.alter_column("field_translations", "content_revision", nullable=False)
    op.add_column("translation_jobs", sa.Column("target_content_token", sa.Uuid()))
    op.execute(
        "UPDATE translation_jobs SET target_content_token = target_token WHERE target_token IS NOT NULL"
    )


def downgrade() -> None:
    raise RuntimeError("Restore the pre-migration backup to return to the previous release")
