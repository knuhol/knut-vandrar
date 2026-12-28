"""Grant Locations access independently and retain the affected entity in receipts."""

from alembic import op

revision = "beta_011_location_access"
down_revision = "beta_010_polygon"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        ALTER TABLE editorial_credentials
            ADD COLUMN read_locations boolean NOT NULL DEFAULT false,
            ADD COLUMN write_draft_locations boolean NOT NULL DEFAULT false,
            ADD COLUMN write_published_locations boolean NOT NULL DEFAULT false,
            DROP CONSTRAINT ck_editorial_read_required,
            ADD CONSTRAINT ck_editorial_any_read CHECK (can_read OR read_locations),
            ADD CONSTRAINT ck_editorial_hike_read CHECK (can_read OR NOT (write_draft OR write_published)),
            ADD CONSTRAINT ck_editorial_location_read CHECK (read_locations OR NOT (write_draft_locations OR write_published_locations))
    """)
    op.execute("""
        ALTER TABLE editorial_access_events
            ADD COLUMN location_id uuid,
            ADD COLUMN location_name varchar(200),
            ADD COLUMN location_kind varchar(16)
    """)


def downgrade():
    raise RuntimeError("Restore a matched backup to reverse the location access migration.")
