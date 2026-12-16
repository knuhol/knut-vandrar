"""Keep replay privacy independent of publication and operational replay state."""

import sqlalchemy as sa

from alembic import op

revision = "beta_007_hike_privacy"
down_revision = "beta_006_editorial_access"
branch_labels = None
depends_on = None


def upgrade():
    connection = op.get_bind()
    invalid = connection.scalars(
        sa.text("""
        SELECT h.id FROM hikes h JOIN hiking_locations l ON l.id = h.location_id
        WHERE h.published AND NOT l.published
    """)
    ).all()
    if invalid:
        raise RuntimeError(f"Published hikes linked to unpublished locations: {invalid}")

    # Reuse the frozen Czech cutover inventory, including dependency and slug checks.
    cutover = op.get_context().script.get_revision("beta_005_about_copy").module
    names = {name for _, owner, texts, _, _, _ in cutover.STORES for name in (owner, texts)}
    names.update(("hike_replays", "hike_tags", "location_tags"))
    metadata = sa.MetaData()
    metadata.reflect(connection, only=sorted(names), resolve_fks=False)
    cutover.inventory(connection, metadata.tables)

    op.add_column(
        "hikes", sa.Column("private", sa.Boolean(), nullable=False, server_default=sa.false())
    )
    op.execute("UPDATE hikes SET private = true WHERE id IN (SELECT hike_id FROM hike_replays)")


def downgrade():
    raise RuntimeError("Restore a matched backup to reverse the hike privacy migration.")
