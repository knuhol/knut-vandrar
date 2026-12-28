-- Run only against an isolated preview seed or a cross-environment restore staging database.
BEGIN;

DO $$
DECLARE
    expected_schema text := current_setting('kv.preview_schema', true);
BEGIN
    IF expected_schema IS NULL
        OR expected_schema NOT IN ('beta_001', 'beta_005_about_copy', 'beta_006_editorial_access', 'beta_007_hike_privacy', 'beta_008_hiking_locality', 'beta_009_locations', 'beta_010_polygon', 'beta_011_location_access', 'beta_012_gallery_order')
        OR (SELECT array_agg(version_num) FROM public.alembic_version)
            IS DISTINCT FROM ARRAY[expected_schema]::varchar[]
    THEN
        RAISE EXCEPTION 'Unsupported or mismatched backup schema for environment cleanup';
    END IF;

    -- Older seeds need replay identities intact until the privacy migration.
    IF expected_schema NOT IN ('beta_007_hike_privacy', 'beta_008_hiking_locality', 'beta_009_locations', 'beta_010_polygon', 'beta_011_location_access', 'beta_012_gallery_order')
        AND EXISTS (SELECT FROM public.hike_replays) THEN
        RAISE EXCEPTION 'Cannot sanitize legacy replay identities before privacy migration';
    END IF;

    IF expected_schema IN ('beta_006_editorial_access', 'beta_007_hike_privacy', 'beta_008_hiking_locality', 'beta_009_locations', 'beta_010_polygon', 'beta_011_location_access', 'beta_012_gallery_order') THEN
        TRUNCATE public.editorial_access_events, public.editorial_credentials;
    END IF;

    IF expected_schema <> 'beta_001' THEN
        TRUNCATE public.translation_configuration_history;
    END IF;
END $$;

-- Admin and gate sessions are SQLite volumes and are absent from this archive.
TRUNCATE public.garmin_settings, public.garmin_sync, public.hike_replays,
    public.hike_import_operations, public.translation_jobs, public.field_translation_history;

-- Keep hike geometry and current translations. Drop private provider instructions,
-- historical diagnostics and work that could resume against external services.
UPDATE public.translation_field_policies SET configuration_id = NULL;
DELETE FROM public.translation_configurations;
UPDATE public.field_translations
SET retranslation_requested = false, provider = NULL, model = NULL,
    configuration_fingerprint = NULL;
UPDATE public.hikes
SET discovery_naming = discovery_naming - 'discovery_place_pending' - 'discovery_title_context',
    automation = '{}'
WHERE discovery_naming ? 'discovery_place_pending'
    OR discovery_naming ? 'discovery_title_context'
    OR automation <> '{}';

COMMIT;
