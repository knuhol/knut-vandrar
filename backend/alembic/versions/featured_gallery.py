"""Add featured photo slots and responsive gallery derivative references."""

import sqlalchemy as sa

from alembic import op

revision = "057_featured_gallery"
down_revision = "056_unified_photo_storage"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("hike_photos", sa.Column("featured_slot", sa.Integer(), nullable=True))
    op.create_check_constraint(
        "ck_hike_photos_featured_slot", "hike_photos", "featured_slot BETWEEN 1 AND 3"
    )
    op.create_unique_constraint(
        "uq_hike_photos_featured_slot", "hike_photos", ["hike_id", "featured_slot"]
    )
    op.create_table(
        "hike_photo_derivatives",
        sa.Column(
            "photo_id",
            sa.Uuid(),
            sa.ForeignKey("hike_photos.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("kind", sa.String(24), primary_key=True),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("width", sa.Integer(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("hike_photo_derivatives")
    op.drop_constraint("uq_hike_photos_featured_slot", "hike_photos", type_="unique")
    op.drop_constraint("ck_hike_photos_featured_slot", "hike_photos", type_="check")
    op.drop_column("hike_photos", "featured_slot")
