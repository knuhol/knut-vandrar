"""Prevent any application from writing imported observations after the verified cutover."""

from alembic import op

revision = "063_live_tracking_only"
down_revision = "062_file_tracking_evidence"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        DO $$ BEGIN
            LOCK TABLE garmin_points IN ACCESS EXCLUSIVE MODE;
            IF EXISTS (SELECT 1 FROM garmin_points WHERE source <> 'live') THEN
                RAISE EXCEPTION 'Imported observations require verified migration with migrate_tracking_evidence.py';
            END IF;
        END $$;
    """)
    op.create_check_constraint("ck_garmin_points_live_only", "garmin_points", "source = 'live'")


def downgrade() -> None:
    raise RuntimeError(
        "Restore the matched pre-migration application, database and media snapshot."
    )
