"""Fill missing finish coordinates for previously completed tracked hikes."""

from alembic import op

revision = "043_tracked_finish"
down_revision = "042_area_discovery_bounds"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        WITH finishes AS (
            SELECT DISTINCT ON (h.id) h.id, point.longitude, point.latitude
            FROM hikes h
            JOIN garmin_points p ON p.hike_id = h.id AND p.recorded_at = h.actual_end_at
            CROSS JOIN LATERAL (
                SELECT
                    CASE WHEN json_typeof(p.data -> 'coordinates' -> 0) = 'number'
                         THEN (p.data -> 'coordinates' ->> 0)::numeric END AS longitude,
                    CASE WHEN json_typeof(p.data -> 'coordinates' -> 1) = 'number'
                         THEN (p.data -> 'coordinates' ->> 1)::numeric END AS latitude
            ) AS point
            WHERE h.end_latitude IS NULL AND h.end_longitude IS NULL
              AND h.status = 'completed'
              AND h.import_sources ->> 'completion_cutoff' IS NOT NULL
              AND p.data ->> 'valid' = 'true'
              AND point.longitude BETWEEN -180 AND 180
              AND point.latitude BETWEEN -90 AND 90
              AND (COALESCE(h.import_sources ->> 'observations', 'live')
                   NOT IN ('recorded', 'mapshare')
                   OR split_part(p.source_id, ':', 1) = h.import_sources ->> 'observations')
            ORDER BY h.id, p.source_id DESC
        )
        UPDATE hikes SET end_longitude = finishes.longitude,
                         end_latitude = finishes.latitude
        FROM finishes WHERE hikes.id = finishes.id
    """)


def downgrade():
    # Coordinates may have been edited since the backfill.
    pass
