"""Separate field-level editorial state and retain legacy translation evidence."""

import hashlib
from uuid import uuid4

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op
from knut_vandrar_backend.translations.core import INVALID_SLUG_CHARACTERS, make_slug

revision = "048_field_translations"
down_revision = "047_operational_replay"
branch_labels = None
depends_on = None

# Freeze the pre-KV-48 schema here. Future registry changes must not affect migration.
STORES = (
    (
        "hike",
        "hikes",
        "hike_translations",
        "hike_id",
        {
            "title": "",
            "tagline": None,
            "summary_markdown": "",
            "description_markdown": None,
        },
    ),
    (
        "hike_geographic_label",
        "hike_geographic_labels",
        "hike_geographic_label_translations",
        "label_id",
        {"geographic_label": None},
    ),
    (
        "location",
        "hiking_locations",
        "location_translations",
        "location_id",
        {
            "name": "",
            "season_note": None,
            "overnight_restrictions_note": None,
        },
    ),
    ("region", "regions", "region_translations", "region_id", {"name": ""}),
    ("photo", "hike_photos", "photo_translations", "photo_id", {"alt": "", "caption": None}),
    (
        "achievement",
        "hike_achievements",
        "achievement_translations",
        "achievement_id",
        {
            "title": "",
            "description": None,
        },
    ),
)


def upgrade() -> None:
    op.create_table(
        "translation_source_revisions",
        sa.Column("field_type", sa.String(100), primary_key=True),
        sa.Column("owner_id", sa.Uuid(), primary_key=True),
        sa.Column("revision", sa.Uuid(), nullable=False),
    )
    targets = op.create_table(
        "field_translations",
        sa.Column("field_type", sa.String(100), primary_key=True),
        sa.Column("owner_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "target_locale",
            sa.String(10),
            sa.ForeignKey("languages.code", ondelete="RESTRICT"),
            primary_key=True,
        ),
        sa.Column("revision", sa.Uuid(), nullable=False),
        sa.Column("source_fingerprint", sa.String(64)),
        sa.Column("protected", sa.Boolean(), nullable=False),
        sa.Column("approved", sa.Boolean(), nullable=False),
        sa.Column("provider", sa.String(60)),
        sa.Column("model", sa.String(120)),
        sa.Column("configuration_fingerprint", sa.String(64)),
        sa.Column("generated_at", sa.DateTime(timezone=True)),
    )
    history = op.create_table(
        "field_translation_history",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("field_type", sa.String(100), nullable=False),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("target_locale", sa.String(10), nullable=False),
        sa.Column("action", sa.String(40), nullable=False),
        sa.Column("snapshot", postgresql.JSONB(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
    )
    op.create_index(
        "ix_field_translation_history_owner",
        history.name,
        ["field_type", "owner_id", "target_locale"],
    )
    op.add_column("translation_jobs", sa.Column("field_type", sa.String(100)))
    bind = op.get_bind()
    bind.execute(
        sa.text("""
        UPDATE translation_jobs
        SET status = 'superseded',
            last_error = COALESCE(last_error, 'Replaced by field-level translation')
        WHERE status IN ('queued', 'running')
    """)
    )
    for kind, owner, table, key, fields in STORES:
        migrate_content(bind, targets, history, kind, owner, table, key, fields)
    repair_hike_slugs(bind)


def repair_hike_slugs(bind):
    rows = (
        bind.execute(
            sa.text("""
        SELECT id, hike_id, locale_code, title FROM hike_translations
        WHERE slug IN ('', '.', '..') OR translate(slug, :invalid, '') <> slug
        ORDER BY locale_code, hike_id
    """),
            {"invalid": INVALID_SLUG_CHARACTERS},
        )
        .mappings()
        .all()
    )
    for row in rows:
        if not row["title"].strip():
            continue
        base = make_slug(row["title"])
        candidate = base
        suffix = 2
        while bind.scalar(
            sa.text("""
            SELECT EXISTS (
                SELECT 1 FROM hike_translations WHERE locale_code = :locale AND slug = :slug
                UNION ALL
                SELECT 1 FROM hike_slug_aliases
                WHERE locale_code = :locale AND slug = :slug AND hike_id <> :hike_id
            )
        """),
            {"locale": row["locale_code"], "slug": candidate, "hike_id": row["hike_id"]},
        ):
            candidate = f"{base}-{suffix}"
            suffix += 1
        bind.execute(
            sa.text("UPDATE hike_translations SET slug = :slug WHERE id = :id"),
            {"slug": candidate, "id": row["id"]},
        )


def migrate_content(bind, targets, history, kind, owner_table, table, key, fields):
    # Use keyset pages so both the cursor and the write batches stay bounded.
    generation_projection = "NULL AS generation_snapshot"
    generation_join = ""
    if kind == "hike":
        generation_projection = "to_jsonb(generation) AS generation_snapshot"
        generation_join = """
            LEFT JOIN LATERAL (
                SELECT v.* FROM hike_translation_versions v
                WHERE v.translation_id = t.id AND v.generated_at = t.generated_at
                  AND v.provider = t.provider AND v.model = t.model
                  AND v.profile_fingerprint IS NOT DISTINCT FROM t.profile_fingerprint
                ORDER BY v.version DESC LIMIT 1
            ) AS generation ON TRUE
        """
    history_match = (
        "v.translation_id = t.id"
        if kind == "hike"
        else f"v.entity_type = '{kind}' AND v.entity_id = o.id AND v.target_locale = t.locale_code"
    )
    history_table = (
        "hike_translation_versions" if kind == "hike" else "content_translation_versions"
    )
    matching_fields = []
    for field in fields:
        historical_value = f"v.{field}" if kind == "hike" else f"v.fields->>'{field}'"
        independent = (
            "AND v.profile_fingerprint IS NOT NULL" if kind == "hike_geographic_label" else ""
        )
        matching_fields.append(f"""
            (SELECT array_agg(DISTINCT v.source_revision) FROM {history_table} v
             WHERE {history_match} AND {historical_value} = t.{field} {independent})
             AS history_{field}
        """)
    history_projection = ", ".join(matching_fields)
    cursor = None
    while True:
        page = (
            bind.execute(
                sa.text(f"""
            SELECT t.*, o.source_revision AS owner_revision,
                   to_jsonb(s) AS source_row, to_jsonb(t) AS legacy_row, {generation_projection},
                   {history_projection}
            FROM {table} AS t
            JOIN {owner_table} AS o ON o.id = t.{key}
            LEFT JOIN {table} AS s ON s.{key} = t.{key} AND s.locale_code = 'en'
            {generation_join}
            WHERE t.locale_code <> 'en'
              AND (CAST(:owner_id AS uuid) IS NULL OR (t.{key}, t.locale_code) > (:owner_id, :locale))
            ORDER BY t.{key}, t.locale_code LIMIT 500
        """),
                {
                    "owner_id": cursor[0] if cursor else None,
                    "locale": cursor[1] if cursor else None,
                },
            )
            .mappings()
            .all()
        )
        if not page:
            return
        snapshots, states = [], []
        for row in page:
            identity = {"owner_id": row[key], "target_locale": row["locale_code"]}
            snapshots.append(
                {
                    **identity,
                    "id": uuid4(),
                    "field_type": kind,
                    "action": "legacy_group",
                    "snapshot": row["legacy_row"],
                }
            )
            obsolete = {}
            for field, empty in fields.items():
                value = row[field]
                if not value or not value.strip():
                    continue
                source = (row["source_row"] or {}).get(field)
                if not source or not source.strip() or row["locale_code"] not in ("sv", "cs"):
                    obsolete[field] = empty
                    continue
                status = row["review_status"]
                matching_source = row["source_revision"] == row["owner_revision"]
                matching_history = row[f"history_{field}"] or []
                current_history = row["owner_revision"] in matching_history
                generated = row["provider"] == "openai"
                if kind == "hike":
                    # Ordinary legacy edits could retain AI metadata on partially edited rows.
                    version = row["generation_snapshot"] or {}
                    generated = generated and version.get(field) == value
                else:
                    version = {}
                if generated and version:
                    current = version["source_revision"] == row["owner_revision"]
                elif kind == "hike_geographic_label":
                    # The split reset stamps to 1 and copied history without an independent profile.
                    current = current_history
                elif current_history:
                    current = True
                else:
                    # A carried target only evidenced at an earlier revision takes precedence
                    # over a new bundled stamp. Missing AI metadata alone is immaterial.
                    current = (
                        matching_source
                        and not matching_history
                        and (kind == "region" or bool(row["profile_fingerprint"]))
                    )
                states.append(
                    {
                        **identity,
                        "field_type": f"{kind}.{field}",
                        "revision": uuid4(),
                        "source_fingerprint": hashlib.sha256(source.encode()).hexdigest()
                        if current
                        else None,
                        "protected": status == "manual" or kind == "hike",
                        "approved": status in ("manual", "approved"),
                        "provider": row["provider"] if generated else None,
                        "model": row["model"] if generated else None,
                        "configuration_fingerprint": row["profile_fingerprint"]
                        if generated
                        else None,
                        "generated_at": row["generated_at"] if generated else None,
                    }
                )
            if obsolete:
                assignments = ", ".join(f"{field} = :{field}" for field in obsolete)
                bind.execute(
                    sa.text(f"""
                    UPDATE {table} SET {assignments}
                    WHERE {key} = :owner_id AND locale_code = :target_locale
                """),
                    {**identity, **obsolete},
                )
        bind.execute(history.insert(), snapshots)
        if states:
            bind.execute(targets.insert(), states)
        cursor = page[-1][key], page[-1]["locale_code"]


def downgrade() -> None:
    raise RuntimeError("Restore the pre-migration backup to return to bundled translations")
