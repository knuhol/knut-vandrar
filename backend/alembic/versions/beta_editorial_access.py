"""Add deployment-bound editorial credentials and the access log."""

from alembic import op

revision = "beta_006_editorial_access"
down_revision = "beta_005_about_copy"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        CREATE TABLE editorial_credentials (
            id uuid PRIMARY KEY, name varchar(100) NOT NULL,
            environment varchar(16) NOT NULL, issuer varchar(64) NOT NULL, verifier bytea NOT NULL,
            can_read boolean NOT NULL, write_draft boolean NOT NULL, write_published boolean NOT NULL,
            created_at timestamptz NOT NULL, expires_at timestamptz,
            revoked_at timestamptz, last_used_at timestamptz,
            CONSTRAINT ck_editorial_read_required CHECK (can_read),
            CONSTRAINT ck_editorial_expiry CHECK (expires_at > created_at)
        )
    """)
    op.execute("""
        CREATE TABLE editorial_access_events (
            id uuid PRIMARY KEY, occurred_at timestamptz NOT NULL,
            environment varchar(16) NOT NULL, issuer varchar(64) NOT NULL,
            credential_id uuid REFERENCES editorial_credentials(id), credential_name varchar(100),
            hike_id uuid, hike_name varchar(200), item_id uuid, operation varchar(64) NOT NULL,
            field varchar(64), locales varchar(8), outcome varchar(16) NOT NULL, reason varchar(240),
            operation_id varchar(64), fingerprint bytea, receipt json,
            CONSTRAINT uq_editorial_receipt UNIQUE (credential_id, operation_id)
        )
    """)
    op.create_index("ix_editorial_time", "editorial_access_events", ["occurred_at", "id"])
    op.create_index(
        "ix_editorial_credential_time", "editorial_access_events", ["credential_id", "occurred_at"]
    )
    op.create_index(
        "ix_editorial_outcome_time", "editorial_access_events", ["outcome", "occurred_at"]
    )


def downgrade():
    raise RuntimeError("Restore a matched backup to reverse the editorial credential migration.")
