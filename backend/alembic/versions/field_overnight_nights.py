"""Store individual field reviews alongside existing grouped overnight stays."""

import sqlalchemy as sa

from alembic import op

revision = "046_field_overnight_nights"
down_revision = "045_mapshare_operations"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("overnight_stays", sa.Column("field_nights", sa.JSON()))


def downgrade():
    op.drop_column("overnight_stays", "field_nights")
