"""Persist discovery activation and enforce one ongoing hike."""

import sqlalchemy as sa

from alembic import op

revision = "041_hike_discovery"
down_revision = "040_shared_track_library"
branch_labels = None
depends_on = None


def time_order(operator):
    with op.batch_alter_table("hikes") as batch:
        batch.drop_constraint("ck_hike_actual_time_order", type_="check")
        batch.create_check_constraint(
            "ck_hike_actual_time_order", f"actual_end_at {operator} actual_start_at"
        )


def upgrade():
    if op.get_bind().scalar(sa.text("SELECT count(*) FROM hikes WHERE status = 'ongoing'")) > 1:
        raise RuntimeError("Resolve concurrent ongoing hikes before applying this migration")
    op.add_column("garmin_settings", sa.Column("armed_at", sa.DateTime(timezone=True)))
    for name in ("discovery_next_poll", "discovery_cursor"):
        op.add_column("garmin_settings", sa.Column(name, sa.DateTime(timezone=True)))
    condition = sa.text("status = 'ongoing'")
    op.create_index(
        "uq_hikes_one_ongoing",
        "hikes",
        ["status"],
        unique=True,
        postgresql_where=condition,
        sqlite_where=condition,
    )
    time_order(">=")


def downgrade():
    time_order(">")
    op.drop_index("uq_hikes_one_ongoing", table_name="hikes")
    for name in ("armed_at", "discovery_next_poll", "discovery_cursor"):
        op.drop_column("garmin_settings", name)
