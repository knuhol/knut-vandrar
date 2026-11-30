"""Allow ownerless collections and make internal collection names unique."""

import sqlalchemy as sa

from alembic import op

revision = "040_shared_track_library"
down_revision = "039_hike_import_publication"
branch_labels = None
depends_on = None


def upgrade() -> None:
    connection = op.get_bind()
    collections = sa.table(
        "track_collections", sa.column("id", sa.Uuid()), sa.column("name", sa.String())
    )
    rows = connection.execute(sa.select(collections).order_by(collections.c.id)).all()
    reserved = {row.name for row in rows}
    seen: set[str] = set()
    for row in rows:
        if row.name not in seen:
            seen.add(row.name)
            continue
        suffix = 2
        while (name := f"{row.name[:275]} ({suffix})") in reserved:
            suffix += 1
        reserved.add(name)
        connection.execute(collections.update().where(collections.c.id == row.id).values(name=name))
    for table, constraint in (
        ("track_collections", "ck_track_collection_owner"),
        ("track_drafts", "ck_track_draft_owner"),
    ):
        op.drop_constraint(constraint, table, type_="check")
        op.create_check_constraint(constraint, table, "location_id IS NULL OR hike_id IS NULL")
    op.drop_constraint("ck_track_direction_owner", "track_collections", type_="check")
    op.create_check_constraint(
        "ck_track_direction_owner",
        "track_collections",
        "(hike_id IS NULL OR direction IS NULL) AND (location_id IS NULL OR direction IS NOT NULL)",
    )
    op.create_unique_constraint("uq_track_collection_name", "track_collections", ["name"])


def downgrade() -> None:
    for table, constraint in (
        ("track_collections", "ck_track_collection_owner"),
        ("track_drafts", "ck_track_draft_owner"),
    ):
        op.drop_constraint(constraint, table, type_="check")
        op.create_check_constraint(constraint, table, "(location_id IS NULL) != (hike_id IS NULL)")
    op.drop_constraint("ck_track_direction_owner", "track_collections", type_="check")
    op.create_check_constraint(
        "ck_track_direction_owner",
        "track_collections",
        "(hike_id IS NOT NULL AND direction IS NULL) OR (location_id IS NOT NULL AND direction IS NOT NULL)",
    )
    op.drop_constraint("uq_track_collection_name", "track_collections", type_="unique")
