"""Split stage status protection from date/time documentation."""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "060_v50_stage_automation"
down_revision: str | Sequence[str] | None = "059_v39_stage_metadata"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


# The same canonical bounds apply in both directions. Use UUIDs to find positions.
SELECTED = """
    SELECT h.id AS hike_id, stage.id AS track_id
    FROM hikes h
    JOIN track_routes stage ON stage.collection_id = h.track_collection_id
    LEFT JOIN track_routes a ON a.id = h.start_stage AND a.collection_id = stage.collection_id
    LEFT JOIN track_routes b ON b.id = h.end_stage AND b.collection_id = stage.collection_id
    WHERE h.status = 'completed' AND (
        (h.start_stage IS NULL AND h.end_stage IS NULL)
        OR (a.id IS NOT NULL AND b.id IS NOT NULL AND stage.position BETWEEN
            LEAST(a.position, b.position) AND GREATEST(a.position, b.position))
    )
"""


def upgrade() -> None:
    op.add_column(
        "stage_completions",
        sa.Column("completion_documented", sa.Boolean(), server_default=sa.false(), nullable=False),
    )
    op.execute(
        "UPDATE stage_completions SET completion_documented = true WHERE override_status IS NOT NULL"
    )
    op.drop_constraint("ck_stage_override_at", "stage_completions", type_="check")
    op.drop_constraint("ck_stage_override_date", "stage_completions", type_="check")
    op.create_check_constraint(
        "ck_stage_documented_date",
        "stage_completions",
        "(override_date IS NULL AND override_at IS NULL) OR completion_documented",
    )
    op.create_check_constraint(
        "ck_stage_date_or_at",
        "stage_completions",
        "override_at IS NULL OR override_date IS NULL",
    )
    op.execute(f"""
        WITH selected AS ({SELECTED})
        UPDATE stage_completions AS saved SET override_status = 'completed'
        FROM selected
        WHERE saved.hike_id = selected.hike_id AND saved.track_id = selected.track_id
            AND saved.override_status = 'pending'
    """)
    op.execute(f"""
        WITH selected AS ({SELECTED}), retained AS (
            SELECT h.id, jsonb_object_agg(entry.key, CASE WHEN s.track_id IS NULL
                THEN entry.value ELSE entry.value - 'status' END) AS results
            FROM hikes h
            CROSS JOIN LATERAL jsonb_each(h.automation::jsonb -> 'retained_stage_results') entry
            LEFT JOIN selected s ON s.hike_id = h.id AND s.track_id::text = entry.key
            WHERE h.status = 'completed'
            GROUP BY h.id
        )
        UPDATE hikes h SET automation = jsonb_set(h.automation::jsonb, '{{retained_stage_results}}', retained.results)
        FROM retained WHERE retained.id = h.id
    """)
    op.drop_column("stage_completions", "completed_without_crossing")


def downgrade() -> None:
    raise RuntimeError("Restore the pre-V50 backup to recover the combined stage automation state.")
