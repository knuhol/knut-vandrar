"""Store optional hiking locality with each hike translation."""

import sqlalchemy as sa

from alembic import op

revision = "beta_008_hiking_locality"
down_revision = "beta_007_hike_privacy"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("hike_translations", sa.Column("hiking_locality", sa.String(160), nullable=True))
    op.execute(
        """
        INSERT INTO translation_field_policies (field_type, configuration_id)
        VALUES (
            'hike.hiking_locality',
            (SELECT configuration_id FROM translation_field_policies WHERE field_type = 'location.name')
        )
        """
    )


def downgrade():
    raise RuntimeError("Restore a matched backup to reverse the hiking locality migration.")
