-- PostgreSQL schema for a fresh Beta installation. This revision is immutable.

CREATE TYPE accommodation_type AS ENUM ('tent', 'shelter', 'mountain_hut', 'other_paid_accommodation', 'wilderness_hut', 'rental_wilderness_hut');

CREATE TYPE hike_status AS ENUM ('planned', 'ongoing', 'completed', 'aborted');

CREATE TYPE information_status AS ENUM ('unknown', 'known');

CREATE TYPE location_kind AS ENUM ('trail', 'area');

CREATE TYPE restriction_type AS ENUM ('camping_restricted', 'advance_booking_required', 'fees_apply');

CREATE TYPE route_direction AS ENUM ('forward', 'backward');

CREATE TYPE water_source_type AS ENUM ('tap', 'shop', 'natural');

-- Reference and editorial content

CREATE TABLE languages (
    code varchar(12) NOT NULL,
    name varchar(80) NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    is_source boolean DEFAULT false NOT NULL,
    CONSTRAINT languages_pkey PRIMARY KEY (code)
);

CREATE TABLE info_card_types (
    type varchar(50) NOT NULL,
    sort_order_active integer DEFAULT 0 NOT NULL,
    data_structure jsonb NOT NULL,
    sort_order_finished integer DEFAULT 0 NOT NULL,
    CONSTRAINT ck_info_card_type_order_active CHECK (sort_order_active >= 0),
    CONSTRAINT ck_info_card_type_order_finished CHECK (sort_order_finished >= 0),
    CONSTRAINT info_card_types_pkey PRIMARY KEY (type)
);

CREATE TABLE pages (
    key varchar(23) NOT NULL,
    template varchar(8) NOT NULL,
    CONSTRAINT pages_pkey PRIMARY KEY (key)
);

CREATE TABLE page_locales (
    id uuid NOT NULL,
    page_key varchar(23) NOT NULL,
    locale varchar(2) NOT NULL,
    published boolean NOT NULL,
    indexable boolean NOT NULL,
    content json NOT NULL,
    CONSTRAINT page_locales_pkey PRIMARY KEY (id),
    CONSTRAINT uq_page_locale UNIQUE (page_key, locale)
);

CREATE TABLE tag_groups (
    id uuid NOT NULL,
    name varchar(200) NOT NULL,
    applies_to json,
    position integer NOT NULL,
    created_at timestamptz DEFAULT now() NOT NULL,
    updated_at timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT ck_tag_group_position CHECK ("position" >= 0),
    CONSTRAINT tag_groups_pkey PRIMARY KEY (id)
);

CREATE TABLE tags (
    id uuid NOT NULL,
    icon varchar(80) NOT NULL,
    name_key text NOT NULL,
    applies_to json,
    group_id uuid,
    position integer NOT NULL,
    created_at timestamptz DEFAULT now() NOT NULL,
    updated_at timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT ck_tag_inherited_scope CHECK (group_id IS NULL OR applies_to IS NULL),
    CONSTRAINT ck_tag_position CHECK ("position" >= 0),
    CONSTRAINT tags_name_key_key UNIQUE (name_key),
    CONSTRAINT tags_pkey PRIMARY KEY (id)
);

CREATE TABLE tag_translations (
    tag_id uuid NOT NULL,
    locale_code varchar(12) NOT NULL,
    name varchar(200) NOT NULL,
    created_at timestamptz DEFAULT now() NOT NULL,
    updated_at timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT tag_translations_pkey PRIMARY KEY (tag_id, locale_code)
);

-- Hikes and publication

CREATE TABLE hikes (
    id uuid NOT NULL,
    location_id uuid,
    status hike_status NOT NULL,
    planned_start_at timestamptz,
    planned_end_at timestamptz,
    actual_start_at timestamptz,
    actual_end_at timestamptz,
    distance_km numeric(8,2),
    ascent_m integer,
    start_point varchar(300),
    end_point varchar(300),
    created_at timestamptz DEFAULT now() NOT NULL,
    updated_at timestamptz DEFAULT now() NOT NULL,
    start_latitude numeric(9,6),
    start_longitude numeric(9,6),
    end_latitude numeric(9,6),
    end_longitude numeric(9,6),
    track_collection_id uuid,
    stop_latitude numeric(9,6),
    stop_longitude numeric(9,6),
    named_route_name varchar(200),
    named_route_url varchar(2048),
    time_zone varchar(64) DEFAULT 'Europe/Stockholm'::character varying,
    published boolean DEFAULT true NOT NULL,
    discovery_naming jsonb DEFAULT '{}'::jsonb NOT NULL,
    start_stage uuid,
    end_stage uuid,
    stop_stage uuid,
    route_direction route_direction,
    initial_status hike_status NOT NULL,
    provisional boolean DEFAULT false NOT NULL,
    tracking_start_at timestamptz,
    tracking_end_at timestamptz,
    automation jsonb DEFAULT '{}'::jsonb NOT NULL,
    imported_candidates jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT ck_end_coordinates_pair CHECK ((end_latitude IS NULL) = (end_longitude IS NULL)),
    CONSTRAINT ck_end_coordinates_range CHECK (end_latitude >= '-90'::integer::numeric AND end_latitude <= 90::numeric AND end_longitude >= '-180'::integer::numeric AND end_longitude <= 180::numeric),
    CONSTRAINT ck_hike_actual_time_order CHECK (actual_start_at IS NULL OR actual_end_at IS NULL OR actual_end_at > actual_start_at),
    CONSTRAINT ck_hike_ascent CHECK (ascent_m IS NULL OR ascent_m >= 0),
    CONSTRAINT ck_hike_distance CHECK (distance_km IS NULL OR distance_km >= 0::numeric),
    CONSTRAINT ck_hike_lifecycle_floor CHECK (
        initial_status = 'planned'
        OR (initial_status = 'ongoing' AND status <> 'planned')
        OR (initial_status IN ('completed','aborted') AND status IN ('completed','aborted'))
    ),
    CONSTRAINT ck_hike_ongoing_published CHECK (status <> 'ongoing'::hike_status OR published),
    CONSTRAINT ck_hike_planned_time_order CHECK (planned_start_at IS NULL OR planned_end_at IS NULL OR planned_end_at > planned_start_at),
    CONSTRAINT ck_hike_route_direction CHECK ((track_collection_id IS NULL) = (route_direction IS NULL)),
    CONSTRAINT ck_hike_route_scope CHECK (track_collection_id IS NOT NULL OR start_stage IS NULL),
    CONSTRAINT ck_hike_tracking_time_order CHECK (tracking_start_at IS NULL OR tracking_end_at IS NULL OR tracking_end_at >= tracking_start_at),
    CONSTRAINT ck_stages_pair CHECK ((start_stage IS NULL) = (end_stage IS NULL)),
    CONSTRAINT ck_start_coordinates_pair CHECK ((start_latitude IS NULL) = (start_longitude IS NULL)),
    CONSTRAINT ck_start_coordinates_range CHECK (start_latitude >= '-90'::integer::numeric AND start_latitude <= 90::numeric AND start_longitude >= '-180'::integer::numeric AND start_longitude <= 180::numeric),
    CONSTRAINT ck_stop_coordinates_pair CHECK ((stop_latitude IS NULL) = (stop_longitude IS NULL)),
    CONSTRAINT ck_stop_coordinates_range CHECK (stop_latitude >= '-90'::integer::numeric AND stop_latitude <= 90::numeric AND stop_longitude >= '-180'::integer::numeric AND stop_longitude <= 180::numeric),
    CONSTRAINT hikes_pkey PRIMARY KEY (id)
);

CREATE TABLE hike_translations (
    id uuid NOT NULL,
    hike_id uuid NOT NULL,
    locale_code varchar(12) NOT NULL,
    title varchar(240) NOT NULL,
    tagline varchar(500),
    summary_markdown text NOT NULL,
    description_markdown text,
    slug varchar(260) NOT NULL,
    created_at timestamptz DEFAULT now() NOT NULL,
    updated_at timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT hike_translations_pkey PRIMARY KEY (id),
    CONSTRAINT uq_hike_translation_locale UNIQUE (hike_id, locale_code),
    CONSTRAINT uq_hike_translation_slug UNIQUE (locale_code, slug)
);

CREATE TABLE hike_slug_aliases (
    id uuid NOT NULL,
    hike_id uuid NOT NULL,
    locale_code varchar(12) NOT NULL,
    slug varchar(260) NOT NULL,
    created_at timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT hike_slug_aliases_pkey PRIMARY KEY (id),
    CONSTRAINT uq_hike_alias_slug UNIQUE (locale_code, slug)
);

CREATE TABLE hike_geographic_labels (
    id uuid NOT NULL,
    created_at timestamptz DEFAULT now() NOT NULL,
    updated_at timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT hike_geographic_labels_pkey PRIMARY KEY (id)
);

CREATE TABLE hike_geographic_label_translations (
    label_id uuid NOT NULL,
    locale_code varchar(12) NOT NULL,
    geographic_label varchar(160),
    created_at timestamptz DEFAULT now() NOT NULL,
    updated_at timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT hike_geographic_label_translations_pkey PRIMARY KEY (label_id, locale_code)
);

CREATE TABLE hike_info_cards (
    id uuid NOT NULL,
    hike_id uuid NOT NULL,
    type varchar(50) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    data jsonb NOT NULL,
    created_at timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT ck_hike_info_card_sort_order CHECK (sort_order >= 0),
    CONSTRAINT hike_info_cards_pkey PRIMARY KEY (id),
    CONSTRAINT uq_hike_info_card_type UNIQUE (hike_id, type)
);

CREATE TABLE hike_achievements (
    hike_id uuid NOT NULL,
    icon varchar(80) NOT NULL,
    sort_order integer NOT NULL,
    id uuid NOT NULL,
    created_at timestamptz DEFAULT now() NOT NULL,
    updated_at timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT ck_achievement_order CHECK (sort_order >= 0),
    CONSTRAINT hike_achievements_pkey PRIMARY KEY (id)
);

CREATE TABLE achievement_translations (
    achievement_id uuid NOT NULL,
    title varchar(200) NOT NULL,
    description text,
    locale_code varchar(12) NOT NULL,
    created_at timestamptz DEFAULT now() NOT NULL,
    updated_at timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT achievement_translations_pkey PRIMARY KEY (achievement_id, locale_code)
);

CREATE TABLE hike_route_countries (
    hike_id uuid NOT NULL,
    status varchar(12) NOT NULL,
    country_codes json NOT NULL,
    hike_updated_at timestamptz NOT NULL,
    checked_at timestamptz NOT NULL,
    CONSTRAINT hike_route_countries_pkey PRIMARY KEY (hike_id)
);

CREATE TABLE hike_tags (
    hike_id uuid NOT NULL,
    tag_id uuid NOT NULL,
    CONSTRAINT hike_tags_pkey PRIMARY KEY (hike_id, tag_id)
);

-- Locations

CREATE TABLE hiking_locations (
    id uuid NOT NULL,
    official_url varchar(2048),
    kind location_kind DEFAULT 'trail'::location_kind NOT NULL,
    hiking_months_known boolean DEFAULT false NOT NULL,
    information_checked_at date,
    created_at timestamptz DEFAULT now() NOT NULL,
    updated_at timestamptz DEFAULT now() NOT NULL,
    water_sources_status information_status DEFAULT 'unknown'::information_status NOT NULL,
    overnight_options_status information_status DEFAULT 'unknown'::information_status NOT NULL,
    overnight_restrictions_status information_status DEFAULT 'unknown'::information_status NOT NULL,
    discovery_bounds json,
    published boolean DEFAULT false NOT NULL,
    CONSTRAINT trails_pkey PRIMARY KEY (id)
);

CREATE TABLE location_translations (
    location_id uuid NOT NULL,
    name varchar(200) NOT NULL,
    season_note text,
    overnight_restrictions_note text,
    locale_code varchar(12) NOT NULL,
    created_at timestamptz DEFAULT now() NOT NULL,
    updated_at timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT location_translations_pkey PRIMARY KEY (location_id, locale_code)
);

CREATE TABLE location_countries (
    location_id uuid NOT NULL,
    country_code varchar(2) NOT NULL,
    CONSTRAINT trail_countries_country_code_check CHECK (length(country_code::text) = 2),
    CONSTRAINT trail_countries_pkey PRIMARY KEY (location_id, country_code)
);

CREATE TABLE location_hiking_months (
    location_id uuid NOT NULL,
    month smallint NOT NULL,
    CONSTRAINT ck_location_hiking_months CHECK (month >= 1 AND month <= 12),
    CONSTRAINT location_hiking_months_pkey PRIMARY KEY (location_id, month)
);

CREATE TABLE location_logos (
    location_id uuid NOT NULL,
    content_type varchar(100) NOT NULL,
    content bytea NOT NULL,
    sha256 varchar(64) NOT NULL,
    CONSTRAINT trail_logos_pkey PRIMARY KEY (location_id)
);

CREATE TABLE location_overnight_options (
    location_id uuid NOT NULL,
    accommodation_type accommodation_type NOT NULL,
    CONSTRAINT location_overnight_options_pkey PRIMARY KEY (location_id, accommodation_type)
);

CREATE TABLE location_overnight_restrictions (
    location_id uuid NOT NULL,
    restriction_type restriction_type NOT NULL,
    CONSTRAINT location_overnight_restrictions_pkey PRIMARY KEY (location_id, restriction_type)
);

CREATE TABLE location_ratings (
    location_id uuid NOT NULL,
    assessed_at date,
    facilities smallint,
    maintenance smallint,
    resupplies smallint,
    public_transport smallint,
    difficulty smallint,
    created_at timestamptz DEFAULT now() NOT NULL,
    updated_at timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT ck_rating_difficulty CHECK (difficulty >= '-1'::integer AND difficulty <= 10),
    CONSTRAINT ck_rating_facilities CHECK (facilities >= '-1'::integer AND facilities <= 10),
    CONSTRAINT ck_rating_maintenance CHECK (maintenance >= '-1'::integer AND maintenance <= 10),
    CONSTRAINT ck_rating_public_transport CHECK (public_transport >= '-1'::integer AND public_transport <= 10),
    CONSTRAINT ck_rating_resupplies CHECK (resupplies >= '-1'::integer AND resupplies <= 10),
    CONSTRAINT location_ratings_pkey PRIMARY KEY (location_id)
);

CREATE TABLE location_water_sources (
    location_id uuid NOT NULL,
    source_type water_source_type NOT NULL,
    CONSTRAINT location_water_sources_pkey PRIMARY KEY (location_id, source_type)
);

CREATE TABLE location_tags (
    location_id uuid NOT NULL,
    tag_id uuid NOT NULL,
    CONSTRAINT location_tags_pkey PRIMARY KEY (location_id, tag_id)
);

-- Routes, tracking and stays

CREATE TABLE track_collections (
    id uuid NOT NULL,
    location_id uuid,
    source_id varchar(40) NOT NULL,
    name varchar(300) NOT NULL,
    details json NOT NULL,
    hike_id uuid,
    published boolean DEFAULT false NOT NULL,
    CONSTRAINT ck_track_collection_owner CHECK ((location_id IS NULL) <> (hike_id IS NULL)),
    CONSTRAINT track_collections_pkey PRIMARY KEY (id),
    CONSTRAINT uq_track_collection_hike_owner UNIQUE (hike_id)
);

CREATE TABLE track_routes (
    id uuid NOT NULL,
    collection_id uuid NOT NULL,
    source_id varchar(40) NOT NULL,
    details json NOT NULL,
    overrides json NOT NULL,
    digest varchar(64) NOT NULL,
    position integer NOT NULL,
    reverse_geometry boolean DEFAULT false NOT NULL,
    CONSTRAINT ck_track_route_position CHECK ("position" >= 0),
    CONSTRAINT track_routes_collection_id_source_id_key UNIQUE (collection_id, source_id),
    CONSTRAINT track_routes_pkey PRIMARY KEY (id),
    CONSTRAINT uq_track_route_position UNIQUE (collection_id, "position")
);

CREATE TABLE hike_recorded_files (
    hike_id uuid NOT NULL,
    position integer NOT NULL,
    filename varchar(255) NOT NULL,
    digest varchar(64) NOT NULL,
    first_at timestamptz,
    point_count integer,
    CONSTRAINT hike_recorded_files_pkey PRIMARY KEY (hike_id, "position")
);

CREATE TABLE hike_mapshare_files (
    hike_id uuid NOT NULL,
    filename varchar(255) NOT NULL,
    digest varchar(64) NOT NULL,
    retrieved_at timestamptz,
    duplicates integer DEFAULT 0 NOT NULL,
    evidence_origin varchar(16) NOT NULL,
    CONSTRAINT ck_hike_mapshare_files_evidence_origin CHECK (evidence_origin IN ('original-kml', 'recovered-kml')),
    CONSTRAINT hike_mapshare_files_pkey PRIMARY KEY (hike_id)
);

CREATE TABLE hike_normalized_evidence (
    hike_id uuid NOT NULL,
    source varchar(10) NOT NULL,
    digest varchar(64) NOT NULL,
    CONSTRAINT ck_normalized_evidence_source CHECK (source IN ('recorded', 'mapshare')),
    CONSTRAINT hike_normalized_evidence_pkey PRIMARY KEY (hike_id, source)
);

CREATE TABLE hike_import_operations (
    id uuid NOT NULL,
    hike_id uuid NOT NULL,
    fingerprint varchar(64) NOT NULL,
    outcome json NOT NULL,
    CONSTRAINT hike_import_operations_pkey PRIMARY KEY (id)
);

CREATE TABLE stage_completions (
    hike_id uuid NOT NULL,
    track_id uuid NOT NULL,
    automatic_at timestamptz,
    override_status varchar(12),
    override_date date,
    override_at timestamptz,
    recorded_crossing_at timestamptz,
    inreach_crossing_at timestamptz,
    inreach_source varchar(10),
    completion_documented boolean DEFAULT false NOT NULL,
    CONSTRAINT ck_stage_date_or_at CHECK (override_at IS NULL OR override_date IS NULL),
    CONSTRAINT ck_stage_documented_date CHECK (override_date IS NULL AND override_at IS NULL OR completion_documented),
    CONSTRAINT ck_stage_override_status CHECK (override_status IN ('pending', 'completed')),
    CONSTRAINT stage_completions_pkey PRIMARY KEY (hike_id, track_id)
);

CREATE TABLE garmin_settings (
    id serial NOT NULL,
    tracking_interval_minutes integer DEFAULT 10 NOT NULL,
    armed_at timestamptz,
    discovery_next_poll timestamptz,
    discovery_cursor timestamptz,
    verification json,
    poll_target varchar(64),
    poll_attempted_at timestamptz,
    poll_succeeded_at timestamptz,
    poll_error varchar(256),
    password_ciphertext text,
    CONSTRAINT ck_garmin_settings_singleton CHECK (id = 1),
    CONSTRAINT garmin_settings_pkey PRIMARY KEY (id)
);

CREATE TABLE garmin_sync (
    hike_id uuid NOT NULL,
    started_at timestamptz NOT NULL,
    attempted_at timestamptz NOT NULL,
    succeeded_at timestamptz,
    covered_until timestamptz,
    retry_after timestamptz,
    CONSTRAINT garmin_sync_pkey PRIMARY KEY (hike_id)
);

CREATE TABLE garmin_points (
    hike_id uuid NOT NULL,
    source_id varchar(128) NOT NULL,
    recorded_at timestamptz NOT NULL,
    retrieved_at timestamptz NOT NULL,
    data json NOT NULL,
    source varchar(10) DEFAULT 'live'::character varying NOT NULL,
    CONSTRAINT ck_garmin_points_live_only CHECK (source::text = 'live'::text),
    CONSTRAINT garmin_points_pkey PRIMARY KEY (hike_id, source_id)
);

CREATE TABLE hike_replays (
    hike_id uuid NOT NULL,
    fixture_id uuid NOT NULL,
    verified_at timestamptz,
    fixture_revision varchar(64),
    position timestamptz,
    end_at timestamptz,
    running_since timestamptz,
    speed integer DEFAULT 60 NOT NULL,
    CONSTRAINT hike_replays_pkey PRIMARY KEY (hike_id)
);

CREATE TABLE overnight_stays (
    id uuid NOT NULL,
    hike_id uuid NOT NULL,
    latitude double precision NOT NULL,
    longitude double precision NOT NULL,
    accommodation_type varchar(40) NOT NULL,
    name varchar(300),
    arrival_at timestamptz,
    departure_at timestamptz,
    overnight_dates json NOT NULL,
    provisional_date varchar(10),
    stationary_since timestamptz,
    manual_dates json,
    manual boolean DEFAULT false NOT NULL,
    deleted boolean DEFAULT false NOT NULL,
    suppressed_dates json NOT NULL,
    enrichment_key varchar(50),
    location_status varchar(12) DEFAULT 'unverified'::character varying NOT NULL,
    location_checked_at timestamptz,
    field_nights json,
    automation json DEFAULT '{}'::json NOT NULL,
    retrospective_dates json,
    CONSTRAINT overnight_stays_pkey PRIMARY KEY (id)
);

CREATE TABLE overnight_osm_lookups (
    key varchar(50) NOT NULL,
    checked_at timestamptz NOT NULL,
    failed boolean NOT NULL,
    accommodation_type varchar(40) NOT NULL,
    name varchar(300),
    CONSTRAINT overnight_osm_lookups_pkey PRIMARY KEY (key)
);

-- Photos and covers

CREATE TABLE hike_photos (
    id uuid NOT NULL,
    hike_id uuid NOT NULL,
    sort_order integer NOT NULL,
    original_type varchar(100) NOT NULL,
    digest varchar(64) NOT NULL,
    width integer NOT NULL,
    height integer NOT NULL,
    created_at timestamptz DEFAULT now() NOT NULL,
    updated_at timestamptz DEFAULT now() NOT NULL,
    featured_slot integer,
    CONSTRAINT ck_hike_photos_featured_slot CHECK (featured_slot >= 1 AND featured_slot <= 3),
    CONSTRAINT hike_photos_pkey PRIMARY KEY (id),
    CONSTRAINT uq_hike_photos_featured_slot UNIQUE (hike_id, featured_slot),
    CONSTRAINT uq_hike_photos_owner_id UNIQUE (hike_id, id)
);

CREATE TABLE hike_photo_derivatives (
    photo_id uuid NOT NULL,
    kind varchar(24) NOT NULL,
    sha256 varchar(64) NOT NULL,
    width integer NOT NULL,
    CONSTRAINT hike_photo_derivatives_pkey PRIMARY KEY (photo_id, kind)
);

CREATE TABLE photo_translations (
    photo_id uuid NOT NULL,
    locale_code varchar(12) NOT NULL,
    alt varchar(1000) NOT NULL,
    caption text,
    created_at timestamptz DEFAULT now() NOT NULL,
    updated_at timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT photo_translations_pkey PRIMARY KEY (photo_id, locale_code)
);

CREATE TABLE hike_covers (
    hike_id uuid NOT NULL,
    photo_id uuid NOT NULL,
    content_type varchar(100) NOT NULL,
    sha256 varchar(64) NOT NULL,
    CONSTRAINT hike_covers_pkey PRIMARY KEY (hike_id)
);

CREATE TABLE hike_cover_derivatives (
    hike_id uuid NOT NULL,
    kind varchar(16) NOT NULL,
    sha256 varchar(64) NOT NULL,
    CONSTRAINT ck_hike_cover_derivative_kind CHECK (kind IN ('card', 'mobile', 'desktop', 'wide')),
    CONSTRAINT hike_cover_derivatives_pkey PRIMARY KEY (hike_id, kind)
);

-- Translations

CREATE TABLE translation_configurations (
    id uuid NOT NULL,
    name varchar(120) NOT NULL,
    model varchar(120) NOT NULL,
    reasoning_effort varchar(20) NOT NULL,
    instructions text NOT NULL,
    swedish jsonb NOT NULL,
    czech jsonb NOT NULL,
    CONSTRAINT translation_configurations_name_key UNIQUE (name),
    CONSTRAINT translation_configurations_pkey PRIMARY KEY (id)
);

CREATE TABLE translation_field_policies (
    field_type varchar(100) NOT NULL,
    configuration_id uuid,
    missing varchar(12) NOT NULL,
    CONSTRAINT ck_translation_missing_policy CHECK (missing IN ('required', 'fallback', 'optional')),
    CONSTRAINT translation_field_policies_pkey PRIMARY KEY (field_type)
);

CREATE TABLE translation_source_revisions (
    field_type varchar(100) NOT NULL,
    owner_id uuid NOT NULL,
    revision uuid NOT NULL,
    changed_at timestamptz,
    CONSTRAINT translation_source_revisions_pkey PRIMARY KEY (field_type, owner_id)
);

CREATE TABLE field_translations (
    field_type varchar(100) NOT NULL,
    owner_id uuid NOT NULL,
    target_locale varchar(12) NOT NULL,
    revision uuid NOT NULL,
    source_fingerprint varchar(64),
    protected boolean NOT NULL,
    approved boolean NOT NULL,
    provider varchar(60),
    model varchar(120),
    configuration_fingerprint varchar(64),
    generated_at timestamptz,
    retranslation_requested boolean DEFAULT false NOT NULL,
    content_revision uuid NOT NULL,
    text_changed_at timestamptz,
    CONSTRAINT field_translations_pkey PRIMARY KEY (field_type, owner_id, target_locale)
);

CREATE TABLE field_translation_history (
    id uuid NOT NULL,
    field_type varchar(100) NOT NULL,
    owner_id uuid NOT NULL,
    target_locale varchar(10) NOT NULL,
    action varchar(40) NOT NULL,
    snapshot jsonb NOT NULL,
    created_at timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT field_translation_history_pkey PRIMARY KEY (id)
);

CREATE TABLE translation_jobs (
    id uuid NOT NULL,
    entity_type varchar(60) NOT NULL,
    entity_id uuid NOT NULL,
    target_locale varchar(12) NOT NULL,
    source_revision integer,
    profile_fingerprint varchar(64) NOT NULL,
    reason varchar(40) NOT NULL,
    status varchar(20) DEFAULT 'queued'::character varying NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    available_at timestamptz DEFAULT now() NOT NULL,
    last_error text,
    usage jsonb,
    created_at timestamptz DEFAULT now() NOT NULL,
    updated_at timestamptz DEFAULT now() NOT NULL,
    field_type varchar(100),
    source_token uuid,
    source_fingerprint varchar(64),
    target_token uuid,
    configuration jsonb,
    configuration_id uuid,
    submission_id uuid,
    model varchar(120),
    claim_token uuid,
    claim_expires_at timestamptz,
    dispatched_at timestamptz,
    failure_code varchar(40),
    retry_of uuid,
    target_content_token uuid,
    provider_outcome varchar(12),
    CONSTRAINT translation_job_provider_outcome CHECK (provider_outcome IN ('pending', 'uncertain', 'succeeded', 'failed')),
    CONSTRAINT translation_jobs_pkey PRIMARY KEY (id)
);

-- Hikes and route collections can reference each other. Add relationships after the tables.

ALTER TABLE page_locales ADD CONSTRAINT page_locales_page_key_fkey FOREIGN KEY (page_key) REFERENCES pages(key);
ALTER TABLE tags ADD CONSTRAINT tags_group_id_fkey FOREIGN KEY (group_id) REFERENCES tag_groups(id) ON DELETE RESTRICT;
ALTER TABLE tag_translations ADD CONSTRAINT tag_translations_locale_code_fkey FOREIGN KEY (locale_code) REFERENCES languages(code) ON DELETE RESTRICT;
ALTER TABLE tag_translations ADD CONSTRAINT tag_translations_tag_id_fkey FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE;
ALTER TABLE hikes ADD CONSTRAINT fk_hike_end_stage FOREIGN KEY (end_stage) REFERENCES track_routes(id) ON DELETE RESTRICT;
ALTER TABLE hikes ADD CONSTRAINT fk_hike_location FOREIGN KEY (location_id) REFERENCES hiking_locations(id) ON DELETE RESTRICT;
ALTER TABLE hikes ADD CONSTRAINT fk_hike_start_stage FOREIGN KEY (start_stage) REFERENCES track_routes(id) ON DELETE RESTRICT;
ALTER TABLE hikes ADD CONSTRAINT fk_hike_stop_stage FOREIGN KEY (stop_stage) REFERENCES track_routes(id) ON DELETE RESTRICT;
ALTER TABLE hikes ADD CONSTRAINT fk_hike_track_collection FOREIGN KEY (track_collection_id) REFERENCES track_collections(id) ON DELETE RESTRICT;
ALTER TABLE hike_translations ADD CONSTRAINT hike_translations_hike_id_fkey FOREIGN KEY (hike_id) REFERENCES hikes(id) ON DELETE CASCADE;
ALTER TABLE hike_translations ADD CONSTRAINT hike_translations_locale_code_fkey FOREIGN KEY (locale_code) REFERENCES languages(code) ON DELETE RESTRICT;
ALTER TABLE hike_slug_aliases ADD CONSTRAINT hike_slug_aliases_hike_id_fkey FOREIGN KEY (hike_id) REFERENCES hikes(id) ON DELETE CASCADE;
ALTER TABLE hike_slug_aliases ADD CONSTRAINT hike_slug_aliases_locale_code_fkey FOREIGN KEY (locale_code) REFERENCES languages(code) ON DELETE RESTRICT;
ALTER TABLE hike_geographic_labels ADD CONSTRAINT hike_geographic_labels_id_fkey FOREIGN KEY (id) REFERENCES hikes(id) ON DELETE CASCADE;
ALTER TABLE hike_geographic_label_translations ADD CONSTRAINT hike_geographic_label_translations_label_id_fkey FOREIGN KEY (label_id) REFERENCES hike_geographic_labels(id) ON DELETE CASCADE;
ALTER TABLE hike_geographic_label_translations ADD CONSTRAINT hike_geographic_label_translations_locale_code_fkey FOREIGN KEY (locale_code) REFERENCES languages(code) ON DELETE RESTRICT;
ALTER TABLE hike_info_cards ADD CONSTRAINT hike_info_cards_hike_id_fkey FOREIGN KEY (hike_id) REFERENCES hikes(id) ON DELETE CASCADE;
ALTER TABLE hike_info_cards ADD CONSTRAINT hike_info_cards_type_fkey FOREIGN KEY (type) REFERENCES info_card_types(type) ON DELETE RESTRICT;
ALTER TABLE hike_achievements ADD CONSTRAINT hike_achievements_hike_id_fkey FOREIGN KEY (hike_id) REFERENCES hikes(id) ON DELETE CASCADE;
ALTER TABLE achievement_translations ADD CONSTRAINT achievement_translations_achievement_id_fkey FOREIGN KEY (achievement_id) REFERENCES hike_achievements(id) ON DELETE CASCADE;
ALTER TABLE achievement_translations ADD CONSTRAINT achievement_translations_locale_code_fkey FOREIGN KEY (locale_code) REFERENCES languages(code) ON DELETE RESTRICT;
ALTER TABLE hike_route_countries ADD CONSTRAINT hike_route_countries_hike_id_fkey FOREIGN KEY (hike_id) REFERENCES hikes(id) ON DELETE CASCADE;
ALTER TABLE hike_tags ADD CONSTRAINT hike_tags_hike_id_fkey FOREIGN KEY (hike_id) REFERENCES hikes(id) ON DELETE CASCADE;
ALTER TABLE hike_tags ADD CONSTRAINT hike_tags_tag_id_fkey FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE;
ALTER TABLE location_translations ADD CONSTRAINT location_translations_locale_code_fkey FOREIGN KEY (locale_code) REFERENCES languages(code) ON DELETE RESTRICT;
ALTER TABLE location_translations ADD CONSTRAINT location_translations_location_id_fkey FOREIGN KEY (location_id) REFERENCES hiking_locations(id) ON DELETE CASCADE;
ALTER TABLE location_countries ADD CONSTRAINT trail_countries_trail_id_fkey FOREIGN KEY (location_id) REFERENCES hiking_locations(id) ON DELETE CASCADE;
ALTER TABLE location_hiking_months ADD CONSTRAINT location_hiking_months_location_id_fkey FOREIGN KEY (location_id) REFERENCES hiking_locations(id) ON DELETE CASCADE;
ALTER TABLE location_logos ADD CONSTRAINT trail_logos_trail_id_fkey FOREIGN KEY (location_id) REFERENCES hiking_locations(id) ON DELETE CASCADE;
ALTER TABLE location_overnight_options ADD CONSTRAINT location_overnight_options_location_id_fkey FOREIGN KEY (location_id) REFERENCES hiking_locations(id) ON DELETE CASCADE;
ALTER TABLE location_overnight_restrictions ADD CONSTRAINT location_overnight_restrictions_location_id_fkey FOREIGN KEY (location_id) REFERENCES hiking_locations(id) ON DELETE CASCADE;
ALTER TABLE location_ratings ADD CONSTRAINT location_ratings_location_id_fkey FOREIGN KEY (location_id) REFERENCES hiking_locations(id) ON DELETE CASCADE;
ALTER TABLE location_water_sources ADD CONSTRAINT location_water_sources_location_id_fkey FOREIGN KEY (location_id) REFERENCES hiking_locations(id) ON DELETE CASCADE;
ALTER TABLE location_tags ADD CONSTRAINT location_tags_location_id_fkey FOREIGN KEY (location_id) REFERENCES hiking_locations(id) ON DELETE CASCADE;
ALTER TABLE location_tags ADD CONSTRAINT location_tags_tag_id_fkey FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE;
ALTER TABLE track_collections ADD CONSTRAINT fk_template_location FOREIGN KEY (location_id) REFERENCES hiking_locations(id) ON DELETE RESTRICT;
ALTER TABLE track_collections ADD CONSTRAINT fk_track_collections_hike FOREIGN KEY (hike_id) REFERENCES hikes(id) ON DELETE CASCADE;
ALTER TABLE track_routes ADD CONSTRAINT track_routes_collection_id_fkey FOREIGN KEY (collection_id) REFERENCES track_collections(id) ON DELETE CASCADE;
ALTER TABLE hike_recorded_files ADD CONSTRAINT hike_recorded_files_hike_id_fkey FOREIGN KEY (hike_id) REFERENCES hikes(id) ON DELETE CASCADE;
ALTER TABLE hike_mapshare_files ADD CONSTRAINT hike_mapshare_files_hike_id_fkey FOREIGN KEY (hike_id) REFERENCES hikes(id) ON DELETE CASCADE;
ALTER TABLE hike_normalized_evidence ADD CONSTRAINT hike_normalized_evidence_hike_id_fkey FOREIGN KEY (hike_id) REFERENCES hikes(id) ON DELETE CASCADE;
ALTER TABLE hike_import_operations ADD CONSTRAINT hike_import_operations_hike_id_fkey FOREIGN KEY (hike_id) REFERENCES hikes(id) ON DELETE CASCADE;
ALTER TABLE stage_completions ADD CONSTRAINT stage_completions_hike_id_fkey FOREIGN KEY (hike_id) REFERENCES hikes(id) ON DELETE CASCADE;
ALTER TABLE stage_completions ADD CONSTRAINT stage_completions_track_id_fkey FOREIGN KEY (track_id) REFERENCES track_routes(id) ON DELETE CASCADE;
ALTER TABLE garmin_sync ADD CONSTRAINT garmin_sync_hike_id_fkey FOREIGN KEY (hike_id) REFERENCES hikes(id) ON DELETE CASCADE;
ALTER TABLE garmin_points ADD CONSTRAINT garmin_points_hike_id_fkey FOREIGN KEY (hike_id) REFERENCES hikes(id) ON DELETE CASCADE;
ALTER TABLE hike_replays ADD CONSTRAINT hike_replays_hike_id_fkey FOREIGN KEY (hike_id) REFERENCES hikes(id) ON DELETE CASCADE;
ALTER TABLE overnight_stays ADD CONSTRAINT overnight_stays_hike_id_fkey FOREIGN KEY (hike_id) REFERENCES hikes(id) ON DELETE CASCADE;
ALTER TABLE hike_photos ADD CONSTRAINT hike_photos_hike_id_fkey FOREIGN KEY (hike_id) REFERENCES hikes(id) ON DELETE CASCADE;
ALTER TABLE hike_photo_derivatives ADD CONSTRAINT hike_photo_derivatives_photo_id_fkey FOREIGN KEY (photo_id) REFERENCES hike_photos(id) ON DELETE CASCADE;
ALTER TABLE photo_translations ADD CONSTRAINT photo_translations_locale_code_fkey FOREIGN KEY (locale_code) REFERENCES languages(code) ON DELETE RESTRICT;
ALTER TABLE photo_translations ADD CONSTRAINT photo_translations_photo_id_fkey FOREIGN KEY (photo_id) REFERENCES hike_photos(id) ON DELETE CASCADE;
ALTER TABLE hike_covers ADD CONSTRAINT fk_hike_covers_owned_photo FOREIGN KEY (hike_id, photo_id) REFERENCES hike_photos(hike_id, id) ON DELETE CASCADE;
ALTER TABLE hike_covers ADD CONSTRAINT hike_covers_hike_id_fkey FOREIGN KEY (hike_id) REFERENCES hikes(id) ON DELETE CASCADE;
ALTER TABLE hike_cover_derivatives ADD CONSTRAINT hike_cover_derivatives_hike_id_fkey FOREIGN KEY (hike_id) REFERENCES hike_covers(hike_id) ON DELETE CASCADE;
ALTER TABLE translation_field_policies ADD CONSTRAINT translation_field_policies_configuration_id_fkey FOREIGN KEY (configuration_id) REFERENCES translation_configurations(id) ON DELETE RESTRICT;
ALTER TABLE field_translations ADD CONSTRAINT field_translations_target_locale_fkey FOREIGN KEY (target_locale) REFERENCES languages(code) ON DELETE RESTRICT;
ALTER TABLE translation_jobs ADD CONSTRAINT translation_jobs_target_locale_fkey FOREIGN KEY (target_locale) REFERENCES languages(code) ON DELETE RESTRICT;

-- Read paths and conditional uniqueness

CREATE INDEX ix_field_translation_history_owner ON field_translation_history (field_type, owner_id, target_locale);
CREATE INDEX ix_garmin_points_hike_time ON garmin_points (hike_id, source, recorded_at);
CREATE INDEX ix_hike_achievements_hike_id ON hike_achievements (hike_id);
CREATE INDEX ix_hike_import_operations_hike_id ON hike_import_operations (hike_id);
CREATE INDEX ix_hike_photos_order ON hike_photos (hike_id, sort_order, id);
CREATE INDEX ix_hike_tags_tag_id ON hike_tags (tag_id);
CREATE INDEX ix_hikes_track_collection_id ON hikes (track_collection_id);
CREATE INDEX ix_location_tags_tag_id ON location_tags (tag_id);
CREATE INDEX ix_overnight_osm_lookups_checked_at ON overnight_osm_lookups (checked_at);
CREATE INDEX ix_overnight_stays_enrichment ON overnight_stays (enrichment_key);
CREATE INDEX ix_overnight_stays_hike ON overnight_stays (hike_id);
CREATE INDEX ix_overnight_stays_location_check ON overnight_stays (location_status, location_checked_at);
CREATE INDEX ix_stage_completions_track_id ON stage_completions (track_id);
CREATE INDEX ix_tags_group_id ON tags (group_id);
CREATE INDEX ix_translation_field_policies_configuration_id ON translation_field_policies (configuration_id);
CREATE INDEX ix_translation_jobs_configuration_status ON translation_jobs (configuration_id, status);
CREATE INDEX ix_translation_jobs_model_status ON translation_jobs (model, status);
CREATE INDEX ix_translation_jobs_ready ON translation_jobs (status, available_at, created_at);
CREATE INDEX ix_translation_jobs_submission_id ON translation_jobs (submission_id);
CREATE INDEX ix_translation_jobs_target ON translation_jobs (entity_type, entity_id, target_locale, source_revision);
CREATE UNIQUE INDEX uq_hikes_one_ongoing ON hikes (status) WHERE (status = 'ongoing'::hike_status);
CREATE UNIQUE INDEX uq_translation_jobs_active_field
    ON translation_jobs (field_type, entity_id, target_locale)
    WHERE field_type IS NOT NULL AND status IN ('queued', 'running');
