-- Only run in the disposable, networkless preview seed PostgreSQL server.
BEGIN;

DO $$
BEGIN
    IF (SELECT array_agg(version_num) FROM public.alembic_version)
        IS DISTINCT FROM ARRAY['beta_001']::varchar[]
    THEN
        RAISE EXCEPTION 'Unsupported production schema for preview sanitization';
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
WHERE discovery_naming ? 'discovery_place_pending' OR automation <> '{}';

COMMIT;
