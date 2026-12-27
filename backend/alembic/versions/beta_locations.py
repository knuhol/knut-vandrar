"""Add optional location content without changing existing publication states."""

from alembic import op

revision = "beta_009_locations"
down_revision = "beta_008_hiking_locality"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        ALTER TABLE hiking_locations
            ADD polygon json, ADD polygon_filename varchar(255),
            ADD polygon_revision uuid, ADD area_m2 double precision,
            ADD main_template_id uuid CONSTRAINT fk_location_main_template
                REFERENCES track_collections(id) ON DELETE SET NULL;
        ALTER TABLE location_translations ADD description_markdown text;

        CREATE TABLE location_photos (
            id uuid PRIMARY KEY,
            location_id uuid NOT NULL REFERENCES hiking_locations(id) ON DELETE CASCADE,
            source_id uuid UNIQUE REFERENCES hike_photos(id) ON DELETE CASCADE,
            visible boolean NOT NULL, featured_slot integer, sort_order integer NOT NULL,
            original_type varchar(100), digest varchar(64), width integer, height integer,
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT uq_location_photo_owner UNIQUE(location_id,id),
            CONSTRAINT uq_location_featured UNIQUE(location_id,featured_slot),
            CONSTRAINT ck_location_featured CHECK (featured_slot BETWEEN 1 AND 3 AND visible OR featured_slot IS NULL),
            CONSTRAINT ck_location_photo_storage CHECK (
                (source_id IS NULL AND digest IS NOT NULL AND original_type IS NOT NULL AND width IS NOT NULL AND height IS NOT NULL)
                OR (source_id IS NOT NULL AND digest IS NULL AND original_type IS NULL AND width IS NULL AND height IS NULL)
            )
        );
        CREATE TABLE location_photo_translations (
            photo_id uuid REFERENCES location_photos(id) ON DELETE CASCADE,
            locale_code varchar(12) REFERENCES languages(code) ON DELETE RESTRICT,
            caption text, alt varchar(1000) NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY(photo_id,locale_code)
        );
        CREATE TABLE location_photo_derivatives (
            photo_id uuid REFERENCES location_photos(id) ON DELETE CASCADE,
            kind varchar(24), sha256 varchar(64) NOT NULL, width integer NOT NULL,
            PRIMARY KEY(photo_id,kind)
        );
        CREATE TABLE location_covers (
            location_id uuid PRIMARY KEY REFERENCES hiking_locations(id) ON DELETE CASCADE,
            photo_id uuid NOT NULL, sha256 varchar(64) NOT NULL,
            CONSTRAINT fk_location_cover_owned_photo FOREIGN KEY(location_id,photo_id)
                REFERENCES location_photos(location_id,id) ON DELETE CASCADE
        );
        CREATE TABLE location_cover_derivatives (
            location_id uuid REFERENCES location_covers(location_id) ON DELETE CASCADE,
            kind varchar(16), sha256 varchar(64) NOT NULL,
            PRIMARY KEY(location_id,kind)
        );
        INSERT INTO translation_field_policies(field_type, configuration_id)
        SELECT field, (SELECT configuration_id FROM translation_field_policies WHERE field_type = peer)
        FROM (VALUES
            ('location.description_markdown', 'location.season_note'),
            ('location_photo.alt', 'photo.alt'),
            ('location_photo.caption', 'photo.caption')
        ) AS fields(field, peer);
    """)


def downgrade():
    raise RuntimeError("Restore a matched backup to reverse the location migration.")
