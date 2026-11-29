"""Separate shelters from wilderness huts and rename rental wilderness huts."""

from alembic import op

revision = "035_accommodation_taxonomy"
down_revision = "034_overnight_location_status"
branch_labels = None
depends_on = None

ENUM_TABLES = ("location_overnight_options", "hike_overnights")
TEXT_TABLES = ("overnight_stays", "overnight_osm_lookups")
RENAMES = (
    ("free_shelter_or_hut", "shelter"),
    ("paid_shelter_or_hut", "rental_wilderness_hut"),
)


def upgrade() -> None:
    for old, new in RENAMES:
        # Renaming the enum label preserves every existing row and its primary key.
        op.execute(f"ALTER TYPE accommodation_type RENAME VALUE '{old}' TO '{new}'")
        for table in TEXT_TABLES:
            op.execute(
                f"UPDATE {table} SET accommodation_type = '{new}' WHERE accommodation_type = '{old}'"
            )
    op.execute(
        "ALTER TYPE accommodation_type ADD VALUE 'wilderness_hut' BEFORE 'rental_wilderness_hut'"
    )


def downgrade() -> None:
    tables = (*ENUM_TABLES, *TEXT_TABLES)
    op.execute(f"LOCK TABLE {', '.join(tables)} IN ACCESS EXCLUSIVE MODE")
    # A downgrade cannot preserve the distinction once wilderness huts have been recorded.
    used = " OR ".join(
        f"EXISTS (SELECT 1 FROM {table} WHERE accommodation_type = 'wilderness_hut')"
        for table in tables
    )
    op.execute(
        f"""
        DO $$
        BEGIN
            IF {used} THEN
                RAISE EXCEPTION 'Cannot downgrade accommodation taxonomy while wilderness hut records exist';
            END IF;
        END $$;
        """
    )
    for old, new in RENAMES:
        op.execute(f"ALTER TYPE accommodation_type RENAME VALUE '{new}' TO '{old}'")
        for table in TEXT_TABLES:
            op.execute(
                f"UPDATE {table} SET accommodation_type = '{old}' WHERE accommodation_type = '{new}'"
            )
    op.execute("ALTER TYPE accommodation_type RENAME TO accommodation_type_with_wilderness_hut")
    op.execute(
        "CREATE TYPE accommodation_type AS ENUM "
        "('tent', 'free_shelter_or_hut', 'mountain_hut', "
        "'other_paid_accommodation', 'paid_shelter_or_hut')"
    )
    for table in ENUM_TABLES:
        op.execute(
            f"ALTER TABLE {table} ALTER COLUMN accommodation_type "
            "TYPE accommodation_type USING accommodation_type::text::accommodation_type"
        )
    op.execute("DROP TYPE accommodation_type_with_wilderness_hut")
