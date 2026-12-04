"""Repair databases that ran the original revision 050 before its corrections."""

import sqlalchemy as sa

from alembic import op

revision = "053_repair_translation_jobs"
down_revision = "052_retranslation_requests"
branch_labels = None
depends_on = None


def upgrade() -> None:
    jobs = "translation_jobs"
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns(jobs)}
    for name, kind in (
        ("configuration_id", sa.Uuid()),
        ("submission_id", sa.Uuid()),
        ("dispatched_at", sa.DateTime(timezone=True)),
    ):
        op.add_column(jobs, sa.Column(name, kind), if_not_exists=True)

    if "dispatched_at" not in columns:
        # The earlier worker kept no durable evidence of whether a running request was sent.
        op.execute(
            """
            UPDATE translation_jobs
            SET status = 'failed',
                failure_code = 'provider_outcome_uncertain',
                last_error = 'Provider outcome unknown. Retrying may incur an additional charge.',
                claim_token = NULL,
                claim_expires_at = NULL,
                updated_at = CURRENT_TIMESTAMP
            WHERE field_type IS NOT NULL AND status = 'running'
            """
        )
    op.create_index(
        "ix_translation_jobs_configuration_status",
        jobs,
        ["configuration_id", "status"],
        if_not_exists=True,
    )
    op.create_index(
        "ix_translation_jobs_submission_id", jobs, ["submission_id"], if_not_exists=True
    )


def downgrade() -> None:
    raise RuntimeError("Restore the pre-migration backup to return to the previous release")
