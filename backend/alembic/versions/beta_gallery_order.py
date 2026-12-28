"""Give linked photos independent positions before their first Location text edit."""

from alembic import op

revision = "beta_012_gallery_order"
down_revision = "beta_011_location_access"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        CREATE TABLE location_photo_positions (
            location_id uuid NOT NULL REFERENCES hiking_locations(id) ON DELETE CASCADE,
            source_id uuid NOT NULL REFERENCES hike_photos(id) ON DELETE CASCADE,
            sort_order integer NOT NULL,
            PRIMARY KEY (location_id, source_id)
        )
    """)
    # Keep the previous display order, including hidden candidates, across the upgrade.
    op.execute("""
        INSERT INTO location_photo_positions (location_id, source_id, sort_order)
        SELECT h.location_id, p.id, row_number() OVER (
            PARTITION BY h.location_id ORDER BY h.id, p.sort_order, p.id
        ) - 1
        FROM hike_photos p JOIN hikes h ON h.id = p.hike_id
        WHERE h.location_id IS NOT NULL
    """)
    op.execute("""
        WITH linked AS (
            SELECT location_id, count(*) AS total FROM location_photo_positions GROUP BY location_id
        ), uploads AS (
            SELECT id, coalesce(total, 0) + row_number() OVER (
                PARTITION BY location_id ORDER BY sort_order, id
            ) - 1 AS position
            FROM location_photos LEFT JOIN linked USING (location_id) WHERE source_id IS NULL
        )
        UPDATE location_photos SET sort_order = uploads.position
        FROM uploads WHERE location_photos.id = uploads.id
    """)


def downgrade():
    raise RuntimeError("Restore a matched backup to reverse the gallery order migration.")
