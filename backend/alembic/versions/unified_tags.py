"""Migrate public descriptive metadata and Region editorial content to reusable tags."""

import hashlib
from uuid import NAMESPACE_URL, UUID, uuid4, uuid5

import sqlalchemy as sa
from sqlalchemy.engine import Connection

from alembic import op

revision = "055_unified_tags"
down_revision = "054_translation_provider_outcome"
branch_labels = None
depends_on = None

# Snapshot of the public copy and icons at revision 054 (English, Czech, Swedish).
NAMES = {
    "mountains": ("mountain", "Mountains", "Hory", "Fjäll"),
    "lowlands": ("trees", "Lowlands", "Nížiny", "Lågland"),
    "coastal": ("beach", "Coastal", "Pobřeží", "Kust"),
    "national_park": ("plant-2", "National park", "Národní park", "Nationalpark"),
    "loop": ("repeat", "Loop", "Okruh", "Rundvandring"),
    "full_trail": ("route", "Full trail", "Celý trail", "Hela leden"),
    "trail_section": ("route", "Trail section", "Část trailu", "Del av leden"),
    "named_hiking_route": (
        "route",
        "Named hiking route",
        "Pojmenovaná turistická trasa",
        "Namngiven vandringsled",
    ),
    "custom_route": ("route", "Self-planned route", "Vlastní trasa", "Egen rutt"),
    "northbound": ("arrow-up", "NOBO · Northbound", "NOBO · Na sever", "NOBO · Norrut"),
    "southbound": ("arrow-down", "SOBO · Southbound", "SOBO · Na jih", "SOBO · Söderut"),
    "eastbound": ("arrow-right", "EBO · Eastbound", "EBO · Na východ", "EBO · Österut"),
    "westbound": ("arrow-left", "WBO · Westbound", "WBO · Na západ", "WBO · Västerut"),
    "clockwise": (
        "rotate-clockwise",
        "CW · Clockwise",
        "CW · Po směru hodinových ručiček",
        "CW · Medurs",
    ),
    "counterclockwise": (
        "rotate",
        "CCW · Counterclockwise",
        "CCW · Proti směru hodinových ručiček",
        "CCW · Moturs",
    ),
    "north": (
        "world-latitude",
        "Above the Arctic Circle",
        "Severně od polárního kruhu",
        "Norr om polcirkeln",
    ),
    "crosses": (
        "world-latitude",
        "Crosses the Arctic Circle",
        "Protíná polární kruh",
        "Korsar polcirkeln",
    ),
    "waymarked": ("sign-right", "Waymarked", "Značená trasa", "Markerad led"),
    "partly_waymarked": ("sign-right", "Partly waymarked", "Částečně značená", "Delvis markerad"),
    "unmarked": ("compass", "Unmarked", "Neznačená", "Omarkerad"),
    "boat": ("ship", "Boat connection required", "Nutný převoz lodí", "Båttransport krävs"),
}

LAYOUT = (
    "mountains",
    "lowlands",
    "coastal",
    "national_park",
    "loop",
    (
        "Route scope",
        ["hike"],
        ("full_trail", "trail_section", "named_hiking_route", "custom_route"),
    ),
    (
        "Direction",
        ["hike"],
        ("northbound", "southbound", "eastbound", "westbound", "clockwise", "counterclockwise"),
    ),
    ("Arctic Circle", None, ("north", "crosses")),
    ("Waymarking", None, ("waymarked", "partly_waymarked", "unmarked")),
    "boat",
)


def identity(key: str) -> UUID:
    return uuid5(NAMESPACE_URL, f"knutvandrar:kv-49:{key}")


def audit() -> list[sa.Column]:
    return [
        sa.Column(name, sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now())
        for name in ("created_at", "updated_at")
    ]


def key(name: str) -> str:
    return " ".join(name.split()).casefold()


def insert_tag(
    bind: Connection,
    tags: sa.Table,
    names: sa.Table,
    slug: str,
    position: int,
    group: UUID | None = None,
) -> None:
    icon, english, czech, swedish = NAMES[slug]
    tag_id = identity(slug)
    bind.execute(
        tags.insert(),
        dict(id=tag_id, icon=icon, name_key=key(english), position=position, group_id=group),
    )
    bind.execute(
        names.insert(),
        [
            dict(tag_id=tag_id, locale_code=locale, name=name)
            for locale, name in zip(("en", "cs", "sv"), (english, czech, swedish), strict=True)
        ],
    )
    fingerprint = hashlib.sha256(english.encode()).hexdigest()
    bind.execute(
        sa.text("""
            INSERT INTO field_translations (
                field_type, owner_id, target_locale, revision, content_revision, source_fingerprint,
                protected, approved, text_changed_at
            )
            VALUES ('tag.name', :tag, :locale, :rev, :rev, :fingerprint, true, true, CURRENT_TIMESTAMP)
        """),
        [
            dict(tag=tag_id, locale=locale, rev=uuid4(), fingerprint=fingerprint)
            for locale in ("cs", "sv")
        ],
    )


def move_regions(bind: Connection, tags: sa.Table) -> int:
    regions = (
        bind.execute(
            sa.text("""
            SELECT r.id, r.created_at, r.updated_at, t.name
            FROM regions r LEFT JOIN region_translations t
            ON t.region_id = r.id AND t.locale_code = 'en'
            ORDER BY r.id
        """)
        )
        .mappings()
        .all()
    )
    taken = {key(english) for _, english, _, _ in NAMES.values()}
    for position, row in enumerate(regions):
        if not row.name or not row.name.strip():
            raise RuntimeError(f"Add an English name to region {row.id} before migrating to tags.")
        normalized = key(row.name)
        if normalized in taken:
            raise RuntimeError(
                f"Resolve the duplicate English tag or region name {row.name!r} before migrating."
            )
        taken.add(normalized)
        bind.execute(
            tags.insert(),
            dict(
                id=row.id,
                icon="map-pin",
                name_key=normalized,
                position=position,
                created_at=row.created_at,
                updated_at=row.updated_at,
            ),
        )
    op.execute("""
        INSERT INTO tag_translations (tag_id, locale_code, name, created_at, updated_at)
        SELECT region_id, locale_code, name, created_at, updated_at FROM region_translations
    """)
    op.execute("""
        INSERT INTO location_tags (location_id, tag_id)
        SELECT location_id, region_id FROM location_regions
    """)
    for table in (
        "field_translations",
        "translation_source_revisions",
        "field_translation_history",
        "translation_jobs",
        "translation_field_policies",
    ):
        op.execute(f"UPDATE {table} SET field_type = 'tag.name' WHERE field_type = 'region.name'")
    op.execute("""
        UPDATE field_translation_history SET field_type = 'tag'
        WHERE field_type = 'region' AND action IN ('legacy_group', 'legacy_version')
    """)
    op.execute(
        "UPDATE translation_field_policies SET missing = 'fallback' WHERE field_type = 'tag.name'"
    )
    return len(regions)


def move_assignments(bind: Connection) -> None:
    rules = [
        (
            "hikes",
            "id",
            "hike_tags",
            "hike_id",
            "direction",
            ("northbound", "southbound", "eastbound", "westbound", "clockwise", "counterclockwise"),
        ),
        (
            "hikes",
            "id",
            "hike_tags",
            "hike_id",
            "route_scope",
            ("full_trail", "trail_section", "named_hiking_route", "custom_route"),
        ),
        (
            "location_terrains",
            "location_id",
            "location_tags",
            "location_id",
            "terrain",
            ("mountains", "lowlands", "coastal"),
        ),
        (
            "hiking_locations",
            "id",
            "location_tags",
            "location_id",
            "waymarking",
            ("waymarked", "partly_waymarked", "unmarked"),
        ),
        (
            "hiking_locations",
            "id",
            "location_tags",
            "location_id",
            "arctic_circle_position",
            ("north", "crosses"),
        ),
    ]
    for table, owner, link, foreign_key, column, values in rules:
        for value in values:
            bind.execute(
                sa.text(f"""
                    INSERT INTO {link} ({foreign_key}, tag_id)
                    SELECT {owner}, :tag FROM {table} WHERE CAST({column} AS text) = :value
                """),
                dict(tag=identity(value), value=value),
            )
    for table, link, owner, column, slug in (
        ("hikes", "hike_tags", "hike_id", "is_loop", "loop"),
        ("hiking_locations", "location_tags", "location_id", "is_loop", "loop"),
        ("hiking_locations", "location_tags", "location_id", "is_national_park", "national_park"),
        ("hiking_locations", "location_tags", "location_id", "boat_connection_required", "boat"),
    ):
        bind.execute(
            sa.text(
                f"INSERT INTO {link} ({owner}, tag_id) SELECT id, :tag FROM {table} WHERE {column} IS TRUE"
            ),
            dict(tag=identity(slug)),
        )


def upgrade() -> None:
    bind = op.get_bind()
    groups = op.create_table(
        "tag_groups",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("applies_to", sa.JSON(none_as_null=True)),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.CheckConstraint("position >= 0", name="ck_tag_group_position"),
        *audit(),
    )
    tags = op.create_table(
        "tags",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("icon", sa.String(80), nullable=False),
        sa.Column("name_key", sa.Text(), nullable=False, unique=True),
        sa.Column("applies_to", sa.JSON(none_as_null=True)),
        sa.Column("group_id", sa.Uuid(), sa.ForeignKey("tag_groups.id", ondelete="RESTRICT")),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.CheckConstraint("position >= 0", name="ck_tag_position"),
        sa.CheckConstraint("group_id IS NULL OR applies_to IS NULL", name="ck_tag_inherited_scope"),
        *audit(),
    )
    op.create_index("ix_tags_group_id", "tags", ["group_id"])
    names = op.create_table(
        "tag_translations",
        sa.Column(
            "tag_id", sa.Uuid(), sa.ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column(
            "locale_code",
            sa.String(12),
            sa.ForeignKey("languages.code", ondelete="RESTRICT"),
            primary_key=True,
        ),
        sa.Column("name", sa.String(200), nullable=False),
        *audit(),
    )
    for table, owner, parent in (
        ("hike_tags", "hike_id", "hikes"),
        ("location_tags", "location_id", "hiking_locations"),
    ):
        op.create_table(
            table,
            sa.Column(
                owner,
                sa.Uuid(),
                sa.ForeignKey(f"{parent}.id", ondelete="CASCADE"),
                primary_key=True,
            ),
            sa.Column(
                "tag_id", sa.Uuid(), sa.ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True
            ),
        )
        op.create_index(f"ix_{table}_tag_id", table, ["tag_id"])

    start = move_regions(bind, tags)
    for position, entry in enumerate(LAYOUT, start=start):
        if isinstance(entry, str):
            insert_tag(bind, tags, names, entry, position)
        else:
            group_name, scope, members = entry
            group_id = identity(group_name)
            bind.execute(
                groups.insert(),
                dict(id=group_id, name=group_name, position=position, applies_to=scope),
            )
            for member_order, slug in enumerate(members):
                insert_tag(bind, tags, names, slug, member_order, group_id)
    move_assignments(bind)

    op.drop_table("location_regions")
    op.drop_table("region_translations")
    op.drop_table("regions")
    op.drop_table("location_terrains")
    op.drop_constraint("ck_location_area_loop", "hiking_locations", type_="check")
    for column in (
        "waymarking",
        "is_loop",
        "is_national_park",
        "boat_connection_required",
        "arctic_circle_position",
    ):
        op.drop_column("hiking_locations", column)
    for column in ("direction", "route_scope", "is_loop"):
        op.drop_column("hikes", column)
    op.alter_column(
        "hike_achievements",
        "icon",
        type_=sa.String(80),
        postgresql_using="CASE icon::text WHEN 'distance' THEN 'footsteps' WHEN 'arctic' THEN 'world-latitude' ELSE icon::text END",
    )
    for kind in (
        "direction",
        "route_scope",
        "waymarking",
        "trail_type",
        "arctic_circle_position",
        "achievement_icon",
    ):
        op.execute(f"DROP TYPE {kind}")


def downgrade() -> None:
    raise RuntimeError("Restore the pre-migration backup to return to the previous release.")
