"""Track provider outcomes independently of translation writeback."""

import sqlalchemy as sa

from alembic import op

revision = "054_translation_provider_outcome"
down_revision = "053_repair_translation_jobs"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "translation_jobs",
        sa.Column("provider_outcome", sa.String(12)),
        if_not_exists=True,
    )
    op.execute(
        """
        UPDATE translation_jobs
        SET provider_outcome = CASE
            WHEN failure_code = 'provider_outcome_uncertain' THEN 'uncertain'
            WHEN status = 'running' THEN 'pending'
            WHEN status = 'succeeded' THEN 'succeeded'
            WHEN status = 'superseded' THEN 'uncertain'
            ELSE 'failed'
        END
        WHERE field_type IS NOT NULL AND provider_outcome IS NULL
          AND (dispatched_at IS NOT NULL OR failure_code = 'provider_outcome_uncertain')
        """
    )
    op.create_check_constraint(
        "translation_job_provider_outcome",
        "translation_jobs",
        "provider_outcome IN ('pending', 'uncertain', 'succeeded', 'failed')",
    )


def downgrade() -> None:
    raise RuntimeError("Restore the pre-migration backup to return to the previous release")
