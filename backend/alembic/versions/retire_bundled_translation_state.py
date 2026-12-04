"""Archive original version records and retire bundled editorial state."""

import sqlalchemy as sa

from alembic import op

revision = "051_retire_bundled_translation"
down_revision = "050_field_translation_jobs"
branch_labels = None
depends_on = None


TRANSLATIONS = (
    "hike_translations",
    "hike_geographic_label_translations",
    "location_translations",
    "region_translations",
    "photo_translations",
    "achievement_translations",
)
OWNERS = (
    "hikes",
    "hike_geographic_labels",
    "hiking_locations",
    "regions",
    "hike_photos",
    "hike_achievements",
)


def upgrade() -> None:
    bind = op.get_bind()
    bind.execute(
        sa.text("""
        INSERT INTO field_translation_history
            (id, field_type, owner_id, target_locale, action, snapshot, created_at)
        SELECT gen_random_uuid(), 'hike', t.hike_id, t.locale_code, 'legacy_version',
               to_jsonb(v), v.generated_at
        FROM hike_translation_versions v JOIN hike_translations t ON t.id = v.translation_id
    """)
    )
    bind.execute(
        sa.text("""
        INSERT INTO field_translation_history
            (id, field_type, owner_id, target_locale, action, snapshot, created_at)
        SELECT gen_random_uuid(), entity_type, entity_id, target_locale, 'legacy_version',
               to_jsonb(v), created_at
        FROM content_translation_versions v
    """)
    )
    op.drop_table("hike_translation_versions")
    op.drop_table("content_translation_versions")
    op.drop_table("translation_glossary_entries")
    op.drop_table("translation_profiles")
    for table in TRANSLATIONS:
        for key in (
            "source_revision",
            "review_status",
            "profile_fingerprint",
            "provider",
            "model",
            "generated_at",
        ):
            op.drop_column(table, key)
    for table in OWNERS:
        op.drop_column(table, "source_revision")
    op.execute("DROP TYPE translation_review_status")


def downgrade() -> None:
    raise RuntimeError("Restore the pre-migration backup to return to bundled translations")
