"""Capture immutable requests and claim ownership for independent translation jobs."""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "050_field_translation_jobs"
down_revision = "049_translation_configurations"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for key, type_ in (
        ("source_token", sa.Uuid()),
        ("source_fingerprint", sa.String(64)),
        ("target_token", sa.Uuid()),
        ("configuration", postgresql.JSONB()),
        ("configuration_id", sa.Uuid()),
        ("submission_id", sa.Uuid()),
        ("model", sa.String(120)),
        ("claim_token", sa.Uuid()),
        ("claim_expires_at", sa.DateTime(timezone=True)),
        ("dispatched_at", sa.DateTime(timezone=True)),
        ("failure_code", sa.String(40)),
        ("retry_of", sa.Uuid()),
    ):
        op.add_column("translation_jobs", sa.Column(key, type_))
    op.alter_column("translation_jobs", "source_revision", nullable=True)
    op.create_index("ix_translation_jobs_model_status", "translation_jobs", ["model", "status"])
    op.create_index(
        "ix_translation_jobs_configuration_status",
        "translation_jobs",
        ["configuration_id", "status"],
    )
    op.create_index("ix_translation_jobs_submission_id", "translation_jobs", ["submission_id"])
    op.create_index(
        "uq_translation_jobs_active_field",
        "translation_jobs",
        ["field_type", "entity_id", "target_locale"],
        unique=True,
        postgresql_where=sa.text("field_type IS NOT NULL AND status IN ('queued', 'running')"),
    )


def downgrade() -> None:
    raise RuntimeError("Restore the pre-migration backup to return to bundled translations")
