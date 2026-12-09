"""Encrypt the saved Garmin credential and retire public MapShare sharing."""

import sqlalchemy as sa

from alembic import context, op
from knut_vandrar_backend.tracking.credentials import encrypt_password, protect_revision

revision = "064_private_mapshare"
down_revision = "063_live_tracking_only"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if context.is_offline_mode():
        raise RuntimeError("The private MapShare migration requires a live database connection.")

    bind = op.get_bind()
    # Serialize credential edits with the conversion and column changes.
    op.add_column("garmin_settings", sa.Column("password_ciphertext", sa.Text()))
    config = sa.table(
        "garmin_settings",
        sa.column("id", sa.Integer()),
        sa.column("password", sa.String()),
        sa.column("password_ciphertext", sa.Text()),
        sa.column("poll_target", sa.String()),
        sa.column("verification", sa.JSON()),
    )
    for row in bind.execute(sa.select(config)).all():
        if not row.password:
            continue
        verification = row.verification
        if verification:
            verification["revision"] = protect_revision(verification["revision"])
            if field_test := verification.get("field_test"):
                field_test["revision"] = protect_revision(field_test["revision"])
        bind.execute(
            config.update()
            .where(config.c.id == row.id)
            .values(
                password_ciphertext=encrypt_password(row.password),
                poll_target=protect_revision(row.poll_target) if row.poll_target else None,
                verification=verification,
            )
        )
    op.drop_column("garmin_settings", "password")
    op.drop_column("garmin_settings", "active")
    op.execute("DELETE FROM hike_info_cards WHERE type = 'live_position'")
    op.execute("DELETE FROM info_card_types WHERE type = 'live_position'")


def downgrade() -> None:
    raise RuntimeError("Downgrade would restore public MapShare access and plaintext storage.")
