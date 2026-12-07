"""Install the canonical hike schema on a fresh transfer destination."""

from alembic import op

revision = "057_kv55_domain"
down_revision = "056_unified_photo_storage"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Meaningful content transfers from the separate read-only Alpha snapshot.
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM hikes) OR EXISTS (SELECT 1 FROM hiking_locations)
               OR EXISTS (SELECT 1 FROM track_collections) OR EXISTS (SELECT 1 FROM track_drafts)
            THEN
                RAISE EXCEPTION 'KV-55 requires an empty destination for the offline content transfer';
            END IF;
        END $$;
        CREATE TYPE route_direction AS ENUM ('forward', 'backward');
        ALTER TABLE hikes RENAME COLUMN import_sources TO discovery_naming;
        ALTER TABLE hiking_locations ADD COLUMN published boolean NOT NULL DEFAULT false;
        ALTER TABLE hikes
            ALTER COLUMN time_zone DROP NOT NULL,
            DROP CONSTRAINT ck_stages_positive,
            DROP CONSTRAINT ck_stages_pair,
            DROP CONSTRAINT ck_stop_stage_coordinates,
            DROP CONSTRAINT ck_hike_actual_time_order,
            DROP CONSTRAINT hikes_trail_id_fkey,
            DROP CONSTRAINT fk_hike_track_collection,
            DROP COLUMN start_stage,
            DROP COLUMN end_stage,
            DROP COLUMN stop_stage,
            ADD COLUMN start_stage uuid CONSTRAINT fk_hike_start_stage REFERENCES track_routes ON DELETE RESTRICT,
            ADD COLUMN end_stage uuid CONSTRAINT fk_hike_end_stage REFERENCES track_routes ON DELETE RESTRICT,
            ADD COLUMN stop_stage uuid CONSTRAINT fk_hike_stop_stage REFERENCES track_routes ON DELETE RESTRICT,
            ADD COLUMN route_direction route_direction,
            ADD COLUMN initial_status hike_status NOT NULL,
            ADD COLUMN provisional boolean NOT NULL DEFAULT false,
            ADD COLUMN tracking_start_at timestamptz,
            ADD COLUMN tracking_end_at timestamptz,
            ADD COLUMN automation jsonb NOT NULL DEFAULT '{}',
            ADD CONSTRAINT fk_hike_location FOREIGN KEY (location_id) REFERENCES hiking_locations ON DELETE RESTRICT,
            ADD CONSTRAINT fk_hike_track_collection FOREIGN KEY (track_collection_id)
                REFERENCES track_collections ON DELETE RESTRICT,
            ADD CONSTRAINT ck_stages_pair CHECK ((start_stage IS NULL) = (end_stage IS NULL)),
            ADD CONSTRAINT ck_hike_actual_time_order CHECK
                (actual_start_at IS NULL OR actual_end_at IS NULL OR actual_end_at > actual_start_at),
            ADD CONSTRAINT ck_hike_route_direction CHECK ((track_collection_id IS NULL) = (route_direction IS NULL)),
            ADD CONSTRAINT ck_hike_route_scope CHECK (track_collection_id IS NOT NULL OR start_stage IS NULL),
            ADD CONSTRAINT ck_hike_ongoing_published CHECK (status <> 'ongoing' OR published),
            ADD CONSTRAINT ck_hike_lifecycle_floor CHECK (
                initial_status = 'planned'
                OR (initial_status = 'ongoing' AND status <> 'planned')
                OR (initial_status IN ('completed', 'aborted') AND status IN ('completed', 'aborted'))
            ),
            ADD CONSTRAINT ck_hike_tracking_time_order CHECK (
                tracking_start_at IS NULL OR tracking_end_at IS NULL OR tracking_end_at >= tracking_start_at
            );
        DROP TABLE track_drafts;
        ALTER TABLE track_collections
            DROP CONSTRAINT ck_track_collection_owner,
            DROP CONSTRAINT ck_track_direction,
            DROP CONSTRAINT ck_track_direction_owner,
            DROP CONSTRAINT track_collections_location_id_source_id_key,
            DROP CONSTRAINT uq_track_collections_hike_source,
            DROP CONSTRAINT uq_track_collection_name,
            DROP CONSTRAINT track_collections_location_id_fkey,
            DROP COLUMN direction,
            ADD COLUMN published boolean NOT NULL DEFAULT false,
            ADD CONSTRAINT ck_track_collection_owner CHECK ((location_id IS NULL) <> (hike_id IS NULL)),
            ADD CONSTRAINT uq_track_collection_hike_owner UNIQUE (hike_id),
            ADD CONSTRAINT fk_template_location FOREIGN KEY (location_id)
                REFERENCES hiking_locations ON DELETE RESTRICT;
        ALTER TABLE track_routes
            ADD COLUMN position integer NOT NULL,
            ADD COLUMN reverse_geometry boolean NOT NULL DEFAULT false,
            ADD CONSTRAINT uq_track_route_position UNIQUE (collection_id, position),
            ADD CONSTRAINT ck_track_route_position CHECK (position >= 0);
        ALTER TABLE garmin_points ADD COLUMN source varchar(10) NOT NULL DEFAULT 'live';
        DROP INDEX ix_garmin_points_hike_time;
        CREATE INDEX ix_garmin_points_hike_time ON garmin_points (hike_id, source, recorded_at);
        CREATE TABLE hike_recorded_files (
            hike_id uuid NOT NULL REFERENCES hikes ON DELETE CASCADE,
            position integer NOT NULL,
            filename varchar(255) NOT NULL,
            digest varchar(64) NOT NULL,
            PRIMARY KEY (hike_id, position)
        );
        CREATE TABLE hike_import_operations (
            id uuid PRIMARY KEY,
            hike_id uuid NOT NULL REFERENCES hikes ON DELETE CASCADE,
            fingerprint varchar(64) NOT NULL,
            outcome json NOT NULL
        );
        CREATE INDEX ix_hike_import_operations_hike_id ON hike_import_operations (hike_id);
        ALTER TABLE overnight_stays
            ADD COLUMN automation json NOT NULL DEFAULT '{}',
            ADD COLUMN retrospective_dates json;
        ALTER TABLE stage_completions
            DROP CONSTRAINT ck_stage_override_status,
            ADD CONSTRAINT ck_stage_override_status CHECK (override_status IN ('pending', 'completed')),
            ADD COLUMN completed_without_crossing boolean NOT NULL DEFAULT false,
            ADD COLUMN recorded_crossing_at timestamptz,
            ADD COLUMN inreach_crossing_at timestamptz,
            ADD COLUMN inreach_source varchar(10);
    """)


def downgrade() -> None:
    raise RuntimeError(
        "Restore the Alpha archive with its matching application and media revision."
    )
