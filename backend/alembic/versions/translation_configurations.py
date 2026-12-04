"""Consolidate reusable configuration while retaining the original settings."""

from uuid import uuid4

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "049_translation_configurations"
down_revision = "048_field_translations"
branch_labels = None
depends_on = None

POLICIES = {
    "hike.title": "required",
    "hike.tagline": "optional",
    "hike.summary_markdown": "optional",
    "hike.description_markdown": "optional",
    "hike_geographic_label.geographic_label": "optional",
    "location.name": "required",
    "location.season_note": "fallback",
    "location.overnight_restrictions_note": "fallback",
    "region.name": "required",
    "photo.alt": "fallback",
    "photo.caption": "fallback",
    "achievement.title": "required",
    "achievement.description": "fallback",
}


def upgrade() -> None:
    configurations = op.create_table(
        "translation_configurations",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("name", sa.String(120), nullable=False, unique=True),
        sa.Column("model", sa.String(120), nullable=False),
        sa.Column("reasoning_effort", sa.String(20), nullable=False),
        sa.Column("instructions", sa.Text(), nullable=False),
        sa.Column("swedish", postgresql.JSONB(), nullable=False),
        sa.Column("czech", postgresql.JSONB(), nullable=False),
    )
    policies = op.create_table(
        "translation_field_policies",
        sa.Column("field_type", sa.String(100), primary_key=True),
        sa.Column(
            "configuration_id",
            sa.Uuid(),
            sa.ForeignKey("translation_configurations.id", ondelete="RESTRICT"),
        ),
        sa.Column("missing", sa.String(12), nullable=False),
        sa.CheckConstraint(
            "missing IN ('required', 'fallback', 'optional')", name="ck_translation_missing_policy"
        ),
    )
    op.create_index(
        "ix_translation_field_policies_configuration_id", policies.name, ["configuration_id"]
    )
    legacy = op.create_table(
        "legacy_translation_configuration_snapshots",
        sa.Column("profile_id", sa.Uuid(), primary_key=True),
        sa.Column("profile", postgresql.JSONB(), nullable=False),
        sa.Column("glossary", postgresql.JSONB(), nullable=False),
    )
    bind = op.get_bind()
    profiles = (
        bind.execute(
            sa.text("""
        SELECT p.id, to_jsonb(p) AS profile,
          COALESCE((SELECT jsonb_agg(to_jsonb(g) ORDER BY g.source_term, g.target_term, g.id)
                    FROM translation_glossary_entries g WHERE g.profile_id = p.id), '[]'::jsonb) AS glossary
        FROM translation_profiles p ORDER BY p.content_type, p.target_locale
    """)
        )
        .mappings()
        .all()
    )
    if profiles:
        bind.execute(
            legacy.insert(),
            [
                dict(profile_id=p["id"], profile=p["profile"], glossary=p["glossary"])
                for p in profiles
            ],
        )
    indexed = {(p["profile"]["content_type"], p["profile"]["target_locale"]): p for p in profiles}

    def configuration(name, kinds):
        subsets = {
            locale: next(
                (indexed[kind, locale] for kind in kinds if (kind, locale) in indexed), None
            )
            for locale in ("sv", "cs")
        }
        shared = (subsets["sv"] or subsets["cs"] or {}).get("profile", {})
        result = dict(
            id=uuid4(),
            name=name,
            model=shared.get("model", "gpt-6-luna"),
            reasoning_effort=shared.get("reasoning_effort", "medium"),
            instructions="",
        )
        for locale, key in (("sv", "swedish"), ("cs", "czech")):
            record = subsets[locale] or {}
            result[key] = {
                "instructions": record.get("profile", {}).get("instructions", ""),
                "glossary": [
                    {
                        key: entry[key]
                        for key in ("source_term", "target_term", "context", "do_not_translate")
                    }
                    for entry in record.get("glossary", [])
                ],
            }
        return result

    hike = configuration("Hike content", ("hike",))
    general = configuration(
        "General content", ("region", "location", "achievement", "hike_geographic_label", "photo")
    )
    bind.execute(configurations.insert(), [hike, general])
    bind.execute(
        policies.insert(),
        [
            dict(
                field_type=field,
                configuration_id=None if field.startswith("hike.") else general["id"],
                missing=missing,
            )
            for field, missing in POLICIES.items()
        ],
    )


def downgrade() -> None:
    raise RuntimeError("Restore the pre-migration backup to return to bundled translations")
