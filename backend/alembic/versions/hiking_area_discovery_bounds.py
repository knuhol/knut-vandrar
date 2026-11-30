"""Add area bounds to installations already running hike discovery."""

import sqlalchemy as sa

from alembic import op

revision = "042_area_discovery_bounds"
down_revision = "041_hike_discovery"
branch_labels = None
depends_on = None


def upgrade():
    # Early dev installations included this column in revision 041.
    columns = sa.inspect(op.get_bind()).get_columns("hiking_locations")
    if not any(column["name"] == "discovery_bounds" for column in columns):
        op.add_column("hiking_locations", sa.Column("discovery_bounds", sa.JSON()))


def downgrade():
    op.drop_column("hiking_locations", "discovery_bounds")
