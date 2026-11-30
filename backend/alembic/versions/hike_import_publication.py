"""Preserve existing publications and store provenance for imported hike values."""

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

from alembic import op

revision = "039_hike_import_publication"
down_revision = "038_photo_translation_locale"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "hikes", sa.Column("published", sa.Boolean(), nullable=False, server_default=sa.true())
    )
    op.add_column(
        "hikes",
        sa.Column(
            "import_sources",
            sa.JSON().with_variant(JSONB(), "postgresql"),
            nullable=False,
            server_default="{}",
        ),
    )


def downgrade() -> None:
    op.drop_column("hikes", "import_sources")
    op.drop_column("hikes", "published")
