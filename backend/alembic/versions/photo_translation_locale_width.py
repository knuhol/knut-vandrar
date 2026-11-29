"""Match the photo translation locale width to the language code."""

import sqlalchemy as sa

from alembic import op

revision = "038_photo_translation_locale"
down_revision = "037_stage_override_timestamp"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column(
        "photo_translations",
        "locale_code",
        existing_type=sa.String(10),
        type_=sa.String(12),
        existing_nullable=False,
    )


def downgrade() -> None:
    # Let PostgreSQL reject values that cannot fit instead of truncating locale codes.
    op.alter_column(
        "photo_translations",
        "locale_code",
        existing_type=sa.String(12),
        type_=sa.String(10),
        existing_nullable=False,
    )
