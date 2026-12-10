"""Store the replaceable route-country projection."""

import sqlalchemy as sa

from alembic import op

revision = "065_hike_route_countries"
down_revision = "064_private_mapshare"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "hike_route_countries",
        sa.Column(
            "hike_id", sa.Uuid(), sa.ForeignKey("hikes.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column("country_codes", sa.JSON(), nullable=False),
        sa.Column("hike_updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("checked_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("hike_route_countries")
