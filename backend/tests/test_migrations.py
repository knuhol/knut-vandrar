"""Native Beta schema contract and rejection of other database generations."""

import json
from collections.abc import Iterator
from dataclasses import replace
from hashlib import sha256
from pathlib import Path
from uuid import uuid4

import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from alembic import command
from knut_vandrar_backend import main
from knut_vandrar_backend import settings as config
from knut_vandrar_backend.database import session
from knut_vandrar_backend.database.revision import IncompatibleSchema, require_current_schema
from knut_vandrar_backend.media import backfill_gallery, endpoint
from knut_vandrar_backend.media.inventory import media_references
from knut_vandrar_backend.models.location import HikingLocation
from knut_vandrar_backend.models.reference import Language
from knut_vandrar_backend.overnights import cli as overnights
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.stages import cli as stages
from knut_vandrar_backend.translations import cli as translate
from knut_vandrar_backend.translations import worker
from tests.beta_schema import assert_beta_schema
from tests.test_garmin_tracking import _fix, _kml


def test_single_beta_origin() -> None:
    scripts = ScriptDirectory.from_config(Config("alembic.ini"))
    assert scripts.get_bases() == ["beta_001"]
    assert scripts.get_heads() == ["beta_012_gallery_order"]
    assert [(step.revision, step.down_revision) for step in scripts.walk_revisions()] == [
        ("beta_012_gallery_order", "beta_011_location_access"),
        ("beta_011_location_access", "beta_010_polygon"),
        ("beta_010_polygon", "beta_009_locations"),
        ("beta_009_locations", "beta_008_hiking_locality"),
        ("beta_008_hiking_locality", "beta_007_hike_privacy"),
        ("beta_007_hike_privacy", "beta_006_editorial_access"),
        ("beta_006_editorial_access", "beta_005_about_copy"),
        ("beta_005_about_copy", "beta_001"),
        ("beta_001", None),
    ]


def test_gallery_migration_keeps_linked_then_uploaded_order(empty_postgres: Engine) -> None:
    with empty_postgres.begin() as db:
        config = Config("alembic.ini")
        config.attributes["connection"] = db
        command.upgrade(config, "beta_011_location_access")
        location, hike = uuid4(), uuid4()
        db.execute(text("INSERT INTO hiking_locations(id) VALUES (:id)"), {"id": location})
        db.execute(
            text("""
            INSERT INTO hikes(id, status, initial_status, location_id)
            VALUES (:id, 'planned', 'planned', :location)
        """),
            {"id": hike, "location": location},
        )
        first, second, upload = uuid4(), uuid4(), uuid4()
        db.execute(
            text("""
            INSERT INTO hike_photos(id, hike_id, sort_order, digest, width, height, original_type)
            VALUES (:id, :hike, :position, 'digest', 80, 60, 'image/png')
        """),
            [
                {"id": second, "hike": hike, "position": 5},
                {"id": first, "hike": hike, "position": 1},
            ],
        )
        db.execute(
            text("""
            INSERT INTO location_photos(id, location_id, visible, sort_order, digest, width, height, original_type)
            VALUES (:id, :location, false, 0, 'digest', 80, 60, 'image/png')
        """),
            {"id": upload, "location": location},
        )
        command.upgrade(config, "head")
        assert db.execute(
            text("""
            SELECT source_id, sort_order FROM location_photo_positions ORDER BY sort_order
        """)
        ).all() == [(first, 0), (second, 1)]
        assert db.execute(text("SELECT id, visible, sort_order FROM location_photos")).one() == (
            upload,
            False,
            2,
        )
        assert db.execute(
            text("SELECT sort_order FROM hike_photos ORDER BY sort_order")
        ).scalars().all() == [1, 5]


def test_location_grants_start_disabled(empty_postgres: Engine) -> None:
    with empty_postgres.begin() as db:
        config = Config("alembic.ini")
        config.attributes["connection"] = db
        command.upgrade(config, "beta_010_polygon")
        db.execute(
            text("""
            INSERT INTO editorial_credentials
            (id, name, environment, issuer, verifier, can_read, write_draft, write_published, created_at)
            VALUES (:id, 'fixture', 'dev', 'fixture-issuer', 'fixture', TRUE, TRUE, FALSE, now())
        """),
            {"id": uuid4()},
        )
        command.upgrade(config, "head")
        row = db.execute(
            text("""
            SELECT can_read, write_draft, write_published, read_locations,
                   write_draft_locations, write_published_locations
            FROM editorial_credentials
        """)
        ).one()
        assert tuple(row) == (True, True, False, False, False, False)


def test_hiking_locality_migration_preserves_existing_text(empty_postgres: Engine) -> None:
    with empty_postgres.begin() as db:
        config = Config("alembic.ini")
        config.attributes["connection"] = db
        command.upgrade(config, "beta_007_hike_privacy")
        owner = uuid4()
        db.execute(
            text("INSERT INTO hikes(id,status,initial_status) VALUES (:id,'planned','planned')"),
            {"id": owner},
        )
        for locale in ("cs", "en", "sv"):
            db.execute(
                text("""
                    INSERT INTO hike_translations (id, hike_id, locale_code, title, slug, tagline, summary_markdown)
                    VALUES (:id, :owner, :locale, :locale, 'walk', 'tagline', 'summary')
                """),
                {"id": uuid4(), "owner": owner, "locale": locale},
            )
        editorial_text = text("""
            SELECT id, hike_id, locale_code, title, slug, tagline, summary_markdown
            FROM hike_translations ORDER BY locale_code
        """)
        before = db.execute(editorial_text).all()
        command.upgrade(config, "head")

        assert db.execute(editorial_text).all() == before
        assert db.execute(
            text("SELECT hiking_locality FROM hike_translations ORDER BY locale_code")
        ).scalars().all() == [None, None, None]
        assert (
            db.scalar(
                text("""
                SELECT configuration.name FROM translation_field_policies AS policy
                JOIN translation_configurations AS configuration ON configuration.id = policy.configuration_id
                WHERE policy.field_type = 'hike.hiking_locality'
            """)
            )
            == "General content"
        )


@pytest.mark.parametrize("unassigned", [False, True])
def test_locality_inherits_peer_assignment_by_id(empty_postgres: Engine, unassigned: bool) -> None:
    with empty_postgres.begin() as db:
        config = Config("alembic.ini")
        config.attributes["connection"] = db
        command.upgrade(config, "beta_007_hike_privacy")
        db.execute(
            text(
                "UPDATE translation_configurations SET name='Renamed' WHERE name='General content'"
            )
        )
        db.execute(
            text(
                "UPDATE translation_configurations SET name='General content' WHERE name='Hike content'"
            )
        )
        if unassigned:
            db.execute(
                text(
                    "UPDATE translation_field_policies SET configuration_id=NULL WHERE field_type='location.name'"
                )
            )
        assignment = text(
            "SELECT configuration_id FROM translation_field_policies WHERE field_type=:field"
        )
        expected = db.execute(assignment, {"field": "location.name"}).scalar_one()
        assert (expected is None) == unassigned
        command.upgrade(config, "head")
        assert db.execute(assignment, {"field": "hike.hiking_locality"}).scalar_one() == expected


def test_native_beta_catalogue(migrated_postgres: sessionmaker[Session]) -> None:
    with migrated_postgres() as db:
        assert_beta_schema(db.connection())


@pytest.mark.parametrize(
    ("mutation", "reason"),
    [
        ("ALTER SEQUENCE garmin_settings_id_seq INCREMENT BY 7", "Sequence drift"),
        ("ALTER SEQUENCE garmin_settings_id_seq CACHE 2", "Sequence drift"),
        ("ALTER SEQUENCE garmin_settings_id_seq OWNED BY NONE", "Sequence drift"),
        (
            "CREATE RULE extra AS ON DELETE TO languages DO INSTEAD NOTHING",
            "Unexpected or invalid schema object",
        ),
        ("ALTER TABLE languages ALTER COLUMN name TYPE varchar(81)", "Column type"),
        ("ALTER TABLE languages ALTER COLUMN name DROP NOT NULL", "nullability"),
        ("ALTER TABLE languages ALTER COLUMN enabled SET DEFAULT false", "Default drift"),
        ("ALTER TYPE hike_status ADD VALUE 'unknown'", "Enum drift"),
        ("ALTER INDEX ix_hike_photos_order RENAME TO other", "Index drift"),
        (
            "ALTER TABLE hike_mapshare_files RENAME CONSTRAINT "
            "ck_hike_mapshare_files_evidence_origin TO other",
            "Constraint drift",
        ),
    ],
)
def test_beta_catalogue_detects_drift(
    migrated_postgres: sessionmaker[Session], mutation: str, reason: str
) -> None:
    with migrated_postgres() as db:
        connection = db.connection()
        connection.exec_driver_sql(mutation)
        with pytest.raises(AssertionError, match=reason):
            assert_beta_schema(connection)


def test_seed_content_and_database_defaults(migrated_postgres: sessionmaker[Session]) -> None:
    with migrated_postgres.begin() as db:
        assert set(db.scalars(text("SELECT code FROM languages"))) == {"sv", "cs", "en"}
        assert db.scalar(text("SELECT count(*) FROM translation_configurations")) == 2
        assert db.scalar(text("SELECT count(*) FROM page_locales WHERE published")) == 9
        assert db.scalar(text("SELECT count(*) FROM field_translations WHERE approved")) == 42
        assert db.scalar(text("SELECT count(*) FROM field_translations WHERE protected")) == 0
        assert db.scalar(text("SELECT count(*) FROM translation_jobs")) == 0
        assert db.scalar(text("SELECT count(*) FROM hikes")) == 0
        db.execute(text("INSERT INTO languages(code,name) VALUES ('raw','Raw')"))
        db.execute(text("INSERT INTO hiking_locations(id) VALUES (:id)"), {"id": uuid4()})
        db.add(Language(code="orm", name="ORM"))
        db.add(HikingLocation())
        db.flush()
        assert (
            db.scalar(
                text(
                    "SELECT count(*) FROM languages WHERE code IN ('raw','orm') AND enabled AND NOT is_source"
                )
            )
            == 2
        )
        assert (
            db.scalar(
                text("""
            SELECT count(*) FROM hiking_locations WHERE kind='trail' AND NOT hiking_months_known
            AND water_sources_status='unknown' AND overnight_options_status='unknown'
            AND overnight_restrictions_status='unknown'
        """)
            )
            == 2
        )
        assert db.scalar(text("INSERT INTO garmin_settings DEFAULT VALUES RETURNING id")) == 1
        with pytest.raises(IntegrityError), db.begin_nested():
            db.execute(text("INSERT INTO garmin_settings DEFAULT VALUES"))


def test_unsupported_revision_blocks_upgrade_inventory_api_and_worker(
    incompatible_postgres: Engine,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    sessions = sessionmaker(bind=incompatible_postgres)
    monkeypatch.setattr(main, "SessionLocal", sessions)
    monkeypatch.setattr(worker, "settings", replace(settings, openai_api_key="synthetic"))
    monkeypatch.setattr(main.app.router, "lifespan_context", main.lifespan)

    with incompatible_postgres.begin() as db:
        config = Config("alembic.ini")
        config.attributes["connection"] = db
        with pytest.raises(RuntimeError, match="Unsupported database revision"):
            command.upgrade(config, "head")
        with pytest.raises(IncompatibleSchema):
            media_references(db)

    with pytest.raises(IncompatibleSchema), TestClient(main.app):
        pass
    with pytest.raises(IncompatibleSchema):
        worker.run_once(factory=sessions)


def test_standalone_writers_reject_unsupported_revision(
    incompatible_postgres: Engine, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    sessions = sessionmaker(bind=incompatible_postgres)
    root = tmp_path / "media"
    local = replace(settings, deployment_environment="local", media_root=root)
    monkeypatch.setattr(config, "settings", local)
    monkeypatch.setattr(endpoint, "settings", local)
    monkeypatch.setattr(session, "SessionLocal", sessions)
    monkeypatch.setattr(backfill_gallery, "SessionLocal", sessions)
    export = tmp_path / "export.kml"
    export.write_bytes(_kml(_fix(0, 15)))
    monkeypatch.setattr("sys.argv", ["reconstruct", str(uuid4()), str(export)])
    for reconstruct in (stages, overnights):
        with pytest.raises(IncompatibleSchema):
            reconstruct.main()
    monkeypatch.setattr(
        "sys.argv",
        ["translate", "--model", "synthetic", "--confirm-paid", "--authorized-count", "1"],
    )
    with pytest.raises(IncompatibleSchema):
        translate.main()
    with pytest.raises(IncompatibleSchema):
        endpoint.serve("backfill-gallery", "local", [])
    with pytest.raises(IncompatibleSchema):
        backfill_gallery.backfill_photo(root, uuid4(), uuid4(), dry_run=False)
    assert not root.exists()


def test_unversioned_data_is_never_adopted(empty_postgres: Engine) -> None:
    with empty_postgres.begin() as db:
        with pytest.raises(IncompatibleSchema):
            require_current_schema(db)
        db.exec_driver_sql("CREATE TABLE unrelated (id integer)")
        db.exec_driver_sql("INSERT INTO unrelated VALUES (42)")
        config = Config("alembic.ini")
        config.attributes["connection"] = db
        with pytest.raises(RuntimeError, match="empty schema"):
            command.upgrade(config, "head")
        assert inspect(db).get_table_names() == ["unrelated"]
        assert db.scalar(text("SELECT id FROM unrelated")) == 42


def test_incomplete_derivative_set_blocks_inventory(
    migrated_postgres: sessionmaker[Session],
) -> None:
    with migrated_postgres.begin() as session:
        db = session.connection()
        ids = {"id": uuid4(), "photo": uuid4()}
        db.execute(
            text("""
            INSERT INTO hikes (id,status,initial_status) VALUES (:id,'planned','planned');
            INSERT INTO hike_photos (id,hike_id,sort_order,original_type,digest,width,height)
                VALUES (:photo,:id,0,'image/png',repeat('a',64),640,480);
            INSERT INTO hike_photo_derivatives (photo_id,kind,width,sha256)
                VALUES (:photo,'thumbnail',240,repeat('b',64))
        """),
            ids,
        )
        with pytest.raises(ValueError, match="Incomplete standard"):
            media_references(db)
        db.execute(
            text("""
            INSERT INTO hike_photo_derivatives (photo_id,kind,width,sha256)
                VALUES (:photo,'fullscreen',640,repeat('c',64))
        """),
            ids,
        )
        assert len(media_references(db)[1]) == 3


def test_czech_cutover_preserves_stored_editions_and_old_work(empty_postgres: Engine) -> None:
    owner = uuid4()
    alias = uuid4()
    job = uuid4()
    history = uuid4()
    manual_content_revision = uuid4()
    values = [
        {"locale": "cs", "title": "Český  název ", "body": "## Příběh\n\nČeský text\u00a0 "},
        {"locale": "en", "title": "English name", "body": "## Story\n\nEnglish text  "},
        {"locale": "sv", "title": "Svenskt namn", "body": "## Berättelsen\n\nSvensk text\t"},
    ]
    with empty_postgres.begin() as db:
        config = Config("alembic.ini")
        config.attributes["connection"] = db
        command.upgrade(config, "beta_001")
        db.execute(
            text(
                "INSERT INTO hikes(id,status,initial_status,published) VALUES (:id,'planned','planned',true)"
            ),
            {"id": owner},
        )
        for row in values:
            db.execute(
                text("""
                INSERT INTO hike_translations(id,hike_id,locale_code,title,summary_markdown,description_markdown,slug)
                VALUES (:id,:hike_id,:locale,:title,'',:body,'exact-slug')
            """),
                {**row, "id": uuid4(), "hike_id": owner},
            )
        db.execute(
            text(
                "INSERT INTO hike_slug_aliases(id,hike_id,locale_code,slug) VALUES (:id,:owner,'en','old-slug')"
            ),
            {"id": alias, "owner": owner},
        )
        db.execute(
            text("""
            INSERT INTO translation_jobs(id,entity_type,entity_id,field_type,target_locale,
                status,reason,profile_fingerprint,configuration)
            VALUES (:id,'hike',:owner,'hike.description_markdown','sv','succeeded',
                'explicit_request','old-fingerprint','{"instructions":"Original English prompt"}')
        """),
            {"id": job, "owner": owner},
        )
        db.execute(
            text("""
            INSERT INTO field_translation_history(id,field_type,owner_id,target_locale,action,snapshot)
            VALUES (:id,'hike.description_markdown',:owner,'sv','manual','{"text":"Historical text"}')
        """),
            {"id": history, "owner": owner},
        )

        db.exec_driver_sql("SET LOCAL TIME ZONE 'Europe/Stockholm'")
        db.execute(
            text("""
            INSERT INTO field_translations(field_type,owner_id,target_locale,revision,
                content_revision,protected,approved,generated_at)
            VALUES ('hike.description_markdown',:owner,'sv',:revision,:content_revision,
                true,true,'2026-07-01T10:00:00+00:00')
        """),
            {"owner": owner, "revision": uuid4(), "content_revision": manual_content_revision},
        )
        db.execute(
            text("""
            INSERT INTO field_translation_history(id,field_type,owner_id,target_locale,action,snapshot)
            VALUES (:id,'hike.description_markdown',:owner,'sv','generated',
                jsonb_build_object('generated_at','2026-07-01T10:00:00+00:00','text',CAST(:body AS text)))
        """),
            {"id": uuid4(), "owner": owner, "body": values[-1]["body"]},
        )

        editions = text("""
            SELECT locale_code,title,summary_markdown,description_markdown,slug
            FROM hike_translations WHERE hike_id=:id ORDER BY locale_code
        """)
        before = db.execute(editions, {"id": owner}).all()
        command.upgrade(config, "head")
        automatic = db.scalar(
            text("""
            SELECT count(*) FROM field_translations f
            JOIN translation_field_policies p USING (field_type)
            WHERE f.protected AND p.configuration_id IS NOT NULL
            """)
        )
        assert automatic == 0
        manual = db.execute(
            text("""
            SELECT protected,content_revision,approved FROM field_translations
            WHERE field_type='hike.description_markdown' AND owner_id=:owner AND target_locale='sv'
            """),
            {"owner": owner},
        ).one()
        assert manual == (True, manual_content_revision, True)
        assert db.execute(editions, {"id": owner}).all() == before
        assert (
            db.scalar(text("SELECT slug FROM hike_slug_aliases WHERE id=:id"), {"id": alias})
            == "old-slug"
        )
        assert db.scalar(text("SELECT published FROM hikes WHERE id=:id"), {"id": owner}) is True
        assert db.scalar(text("SELECT code FROM languages WHERE is_source")) == "cs"
        assert db.scalar(text("SELECT count(*) FROM translation_jobs")) == 1
        assert db.execute(
            text(
                "SELECT source_locale, target_locale, configuration FROM translation_jobs WHERE id=:id"
            ),
            {"id": job},
        ).one() == (
            "en",
            "sv",
            {"instructions": "Original English prompt"},
        )
        assert db.execute(
            text("SELECT source_locale, snapshot FROM field_translation_history WHERE id=:id"),
            {"id": history},
        ).one() == (
            "en",
            {"text": "Historical text"},
        )
        assert db.scalar(text("SELECT count(*) FROM translation_configuration_history")) == 2
        assert (
            db.scalar(
                text(
                    "SELECT article_source_locale FROM hike_translations WHERE hike_id=:id AND locale_code='sv'"
                ),
                {"id": owner},
            )
            == "en"
        )
        assert "missing" not in {
            column["name"] for column in inspect(db).get_columns("translation_field_policies")
        }


def test_czech_cutover_links_held_empty_target_to_its_predecessor_job(
    empty_postgres: Engine,
) -> None:
    owner = uuid4()
    job = uuid4()
    with empty_postgres.begin() as db:
        config = Config("alembic.ini")
        config.attributes["connection"] = db
        command.upgrade(config, "beta_001")
        db.execute(
            text(
                "INSERT INTO hikes(id,status,initial_status,published) VALUES (:id,'planned','planned',false)"
            ),
            {"id": owner},
        )
        for locale, title in (("en", "Original title"), ("cs", "Původní název")):
            db.execute(
                text("""
                INSERT INTO hike_translations(id,hike_id,locale_code,title,summary_markdown,slug)
                VALUES (:id,:owner,:locale,:title,'','draft-hike')
                """),
                {"id": uuid4(), "owner": owner, "locale": locale, "title": title},
            )
        db.execute(
            text("""
            INSERT INTO translation_jobs(id,entity_type,entity_id,field_type,target_locale,
                status,reason,profile_fingerprint,configuration,source_fingerprint,provider_outcome)
            VALUES (:id,'hike',:owner,'hike.title','sv','failed',
                'explicit_request','old-fingerprint','{}',:fingerprint,'failed')
            """),
            {"id": job, "owner": owner, "fingerprint": sha256(b"Original title").hexdigest()},
        )
        command.upgrade(config, "head")

        state = db.execute(
            text(
                "SELECT target_locale,source_review_required FROM field_translations WHERE owner_id=:owner AND target_locale='sv'"
            ),
            {"owner": owner},
        ).one()
        assert state == ("sv", True)
        archived = db.execute(
            text("""
            SELECT source_locale, target_locale, snapshot->>'job_id'
            FROM field_translation_history WHERE owner_id=:owner AND action='source_cutover_retry_hold'
            """),
            {"owner": owner},
        ).one()
        assert archived == ("en", "sv", str(job))
        preserved = db.execute(
            text("SELECT source_locale,status,provider_outcome FROM translation_jobs WHERE id=:id"),
            {"id": job},
        ).one()
        assert preserved == ("en", "failed", "failed")
        assert db.scalar(text("SELECT count(*) FROM translation_jobs")) == 1


def test_czech_cutover_rejects_an_incomplete_published_hike_without_hiding_it(
    empty_postgres: Engine,
) -> None:
    owner = uuid4()
    with empty_postgres.begin() as db:
        config = Config("alembic.ini")
        config.attributes["connection"] = db
        command.upgrade(config, "beta_001")
        db.execute(
            text(
                "INSERT INTO hikes(id,status,initial_status,published) VALUES (:id,'planned','planned',true)"
            ),
            {"id": owner},
        )
        db.execute(
            text("""
            INSERT INTO hike_translations(id,hike_id,locale_code,title,summary_markdown,slug)
            VALUES (:id,:owner,'en','Still published','','legacy')
        """),
            {"id": uuid4(), "owner": owner},
        )

    with (
        pytest.raises(RuntimeError, match=r"Published content has unresolved translation gaps"),
        empty_postgres.begin() as db,
    ):
        config.attributes["connection"] = db
        command.upgrade(config, "head")

    with empty_postgres.begin() as db:
        assert db.scalar(text("SELECT version_num FROM alembic_version")) == "beta_001"
        assert db.scalar(text("SELECT published FROM hikes WHERE id=:id"), {"id": owner}) is True
        assert (
            db.scalar(text("SELECT title FROM hike_translations WHERE hike_id=:id"), {"id": owner})
            == "Still published"
        )


def test_privacy_migration_preserves_hikes_and_classifies_only_replays(
    empty_postgres: Engine,
) -> None:
    with empty_postgres.begin() as db:
        config = Config("alembic.ini")
        config.attributes["connection"] = db
        command.upgrade(config, "beta_006_editorial_access")
        public, draft, replay = uuid4(), uuid4(), uuid4()
        db.execute(
            text("""
            INSERT INTO hikes(id,status,initial_status,published)
            VALUES (:id,'planned','planned',:published)
            """),
            [{"id": item, "published": item != draft} for item in (public, draft, replay)],
        )
        db.execute(
            text("""
            INSERT INTO hike_translations(id,hike_id,locale_code,title,summary_markdown,slug)
            VALUES (:id,:owner,:locale,'Walk','','walk')
            """),
            [{"id": uuid4(), "owner": public, "locale": code} for code in ("cs", "en", "sv")],
        )
        db.execute(
            text("INSERT INTO hike_replays(hike_id,fixture_id) VALUES (:id,:fixture)"),
            {"id": replay, "fixture": uuid4()},
        )
        before = db.scalars(text("SELECT to_jsonb(h) FROM hikes h ORDER BY id")).all()
        command.upgrade(config, "head")
        assert db.scalars(text("SELECT id FROM hikes WHERE private")).all() == [replay]
        assert (
            db.scalars(text("SELECT to_jsonb(h)-'private' FROM hikes h ORDER BY id")).all()
            == before
        )


@pytest.mark.parametrize(
    ("draft_location", "reason"),
    [(True, "unpublished locations"), (False, "unresolved translation gaps")],
)
def test_privacy_migration_rejects_inconsistent_publication(
    empty_postgres: Engine, draft_location: bool, reason: str
) -> None:
    config = Config("alembic.ini")
    with empty_postgres.begin() as db:
        config.attributes["connection"] = db
        command.upgrade(config, "beta_006_editorial_access")
        location = None
        if draft_location:
            location = uuid4()
            db.execute(text("INSERT INTO hiking_locations(id) VALUES (:id)"), {"id": location})
        db.execute(
            text("""
            INSERT INTO hikes(id,status,initial_status,published,location_id)
            VALUES (:id,'planned','planned',true,:location)
            """),
            {"id": uuid4(), "location": location},
        )

    with pytest.raises(RuntimeError, match=reason), empty_postgres.begin() as db:
        config.attributes["connection"] = db
        command.upgrade(config, "head")

    with empty_postgres.begin() as db:
        assert (
            db.scalar(text("SELECT version_num FROM alembic_version"))
            == "beta_006_editorial_access"
        )
        assert db.scalar(text("SELECT published FROM hikes")) is True


@pytest.fixture
def preview_seed_database(postgres_url: str) -> Iterator[Engine]:
    url = make_url(postgres_url)
    name = f"kv_seed_test_{uuid4().hex}"
    admin = create_engine(url, isolation_level="AUTOCOMMIT")
    engine = create_engine(url.set(database=name))
    try:
        with admin.connect() as control:
            control.exec_driver_sql(f"CREATE DATABASE {name}")
            try:
                yield engine
            finally:
                engine.dispose()
                control.exec_driver_sql(f"DROP DATABASE {name}")
    finally:
        admin.dispose()


@pytest.mark.parametrize(
    "revision",
    [
        "beta_001",
        "beta_005_about_copy",
        "beta_006_editorial_access",
        "beta_007_hike_privacy",
        "beta_008_hiking_locality",
        "beta_009_locations",
        "beta_010_polygon",
        "beta_011_location_access",
        "beta_012_gallery_order",
    ],
)
def test_preview_sanitizer_removes_private_translation_profiles(
    preview_seed_database: Engine, revision: str
) -> None:
    with preview_seed_database.begin() as db:
        config = Config("alembic.ini")
        config.attributes["connection"] = db
        command.upgrade(config, revision)
        db.execute(text("INSERT INTO garmin_settings DEFAULT VALUES"))
        if revision in (
            "beta_006_editorial_access",
            "beta_007_hike_privacy",
            "beta_008_hiking_locality",
            "beta_009_locations",
            "beta_010_polygon",
            "beta_011_location_access",
            "beta_012_gallery_order",
        ):
            credential = uuid4()
            db.execute(
                text("""
                INSERT INTO editorial_credentials
                (id, name, environment, issuer, verifier, can_read, write_draft, write_published, created_at)
                VALUES (:id, 'fixture', 'dev', 'fixture-issuer', 'fixture', TRUE, TRUE, FALSE, now())
            """),
                {"id": credential},
            )
            db.execute(
                text("""
                INSERT INTO editorial_access_events
                (id, credential_id, occurred_at, environment, issuer, operation, outcome)
                VALUES (:id, :credential, now(), 'dev', 'fixture-issuer', 'update_hike_text', 'successful')
            """),
                {"id": uuid4(), "credential": credential},
            )
        if revision != "beta_001":
            db.execute(
                text("""
                    INSERT INTO translation_configuration_history (id, source_locale, snapshot)
                    VALUES (:id, 'en', '{"instructions": "private test profile"}')
                """),
                {"id": uuid4()},
            )

    sanitizer = (Path(__file__).resolve().parents[2] / "scripts/preview-sanitize.sql").read_text()
    with preview_seed_database.connect().execution_options(isolation_level="AUTOCOMMIT") as db:
        pages = db.scalar(text("SELECT count(*) FROM page_locales WHERE published"))
        configurations = db.scalar(text("SELECT count(*) FROM translation_configurations"))
        assert configurations and pages

        wrong_schema = "beta_001"
        if revision == "beta_001":
            wrong_schema = "beta_005_about_copy"

        for rejected in (wrong_schema, "beta_003_czech_editorial", "beta_unknown"):
            db.execute(
                text("SELECT set_config('kv.preview_schema', :schema, false)"), {"schema": rejected}
            )
            with pytest.raises(DBAPIError, match="Unsupported or mismatched backup schema"):
                db.exec_driver_sql(sanitizer)

            db.exec_driver_sql("ROLLBACK")
            assert (
                db.scalar(text("SELECT count(*) FROM translation_configurations")) == configurations
            )
            assert db.scalar(text("SELECT count(*) FROM garmin_settings")) == 1

        db.execute(
            text("SELECT set_config('kv.preview_schema', :schema, false)"), {"schema": revision}
        )
        if revision == "beta_006_editorial_access":
            replay = uuid4()
            db.execute(
                text(
                    "INSERT INTO hikes(id,status,initial_status) VALUES (:id,'planned','planned')"
                ),
                {"id": replay},
            )
            db.execute(
                text("INSERT INTO hike_replays(hike_id,fixture_id) VALUES (:id,:fixture)"),
                {"id": replay, "fixture": uuid4()},
            )
            with pytest.raises(DBAPIError, match="Cannot sanitize legacy replay identities"):
                db.exec_driver_sql(sanitizer)
            db.exec_driver_sql("ROLLBACK")
            assert db.scalar(text("SELECT hike_id FROM hike_replays")) == replay
            db.execute(text("DELETE FROM hikes WHERE id=:id"), {"id": replay})

        db.exec_driver_sql(sanitizer)
        if revision in (
            "beta_006_editorial_access",
            "beta_007_hike_privacy",
            "beta_008_hiking_locality",
            "beta_009_locations",
            "beta_010_polygon",
            "beta_011_location_access",
            "beta_012_gallery_order",
        ):
            assert db.scalar(text("SELECT count(*) FROM editorial_credentials")) == 0
            assert db.scalar(text("SELECT count(*) FROM editorial_access_events")) == 0
        assert db.scalar(text("SELECT version_num FROM alembic_version")) == revision
        assert db.scalar(text("SELECT count(*) FROM page_locales WHERE published")) == pages
        assert db.scalar(text("SELECT count(*) FROM translation_configurations")) == 0
        assert db.scalar(text("SELECT count(*) FROM garmin_settings")) == 0
        if revision != "beta_001":
            assert db.scalar(text("SELECT count(*) FROM translation_configuration_history")) == 0


@pytest.mark.parametrize(
    "opening",
    [
        "Translate one English field for the Knut vandrar website into the requested language, "
        "Czech (cs) or Swedish (sv).",
        "Translate one Czech field for the Knut vandrar website directly into the requested language, "
        "English (en) or Swedish (sv).",
    ],
)
def test_cutover_preserves_profile_customizations_and_later_edits(
    empty_postgres: Engine, opening: str
) -> None:
    with empty_postgres.begin() as db:
        config = Config("alembic.ini")
        config.attributes["connection"] = db
        command.upgrade(config, "beta_001")
        original = db.execute(
            text(
                "SELECT id,name,model,reasoning_effort FROM translation_configurations ORDER BY name LIMIT 1"
            )
        ).one()
        custom = "Keep the established English and Swedish names for the club."
        instructions = f"{opening}\n\n{custom}"
        db.execute(
            text("""
                UPDATE translation_configurations
                SET instructions=:instructions,
                    swedish=jsonb_build_object('instructions', 'Use genomvandring or gå hela leden for a thru-hike. Keep club names.',
                      'glossary', '[{"source_term":"Sörmlandsleden","do_not_translate": true}]'::jsonb)
                WHERE id=:id
            """),
            {"id": original.id, "instructions": instructions},
        )
        policy = text("""
            SELECT p.field_type, c.name FROM translation_field_policies p
            LEFT JOIN translation_configurations c ON c.id=p.configuration_id ORDER BY p.field_type
        """)
        before_policy = db.execute(policy).all()

        command.upgrade(config, "head")
        current = db.execute(
            text("""
                SELECT id,name,model,reasoning_effort,instructions,
                    swedish->>'instructions' AS swedish,swedish->'glossary' AS glossary
                FROM translation_configurations WHERE name=:name
            """),
            {"name": original.name},
        ).one()
        profile = current.id
        assert profile != original.id
        assert (current.name, current.model, current.reasoning_effort) == (
            original.name,
            original.model,
            original.reasoning_effort,
        )
        assert current.instructions.startswith("Translate one Czech field")
        assert custom in current.instructions
        assert current.instructions.count("CS: do Degerforse") == 1
        assert current.instructions.count("between resupply and food carry") == 1
        assert "vandra hela leden or gå hela leden i ett svep" in current.swedish
        assert current.swedish.endswith("Keep club names.")
        assert "Use genomvandring or gå hela leden" not in current.swedish
        assert current.glossary == [{"source_term": "Sörmlandsleden", "do_not_translate": True}]
        expected_policy: dict[str, str | None] = dict(before_policy)
        expected_policy["hike.hiking_locality"] = expected_policy["location.name"]
        expected_policy["location.description_markdown"] = expected_policy["location.season_note"]
        expected_policy["location_photo.alt"] = expected_policy["photo.alt"]
        expected_policy["location_photo.caption"] = expected_policy["photo.caption"]
        assert dict(db.execute(policy).all()) == expected_policy
        archived = db.scalar(
            text(
                "SELECT snapshot->>'instructions' FROM translation_configuration_history WHERE id=:id"
            ),
            {"id": original.id},
        )
        assert archived == instructions

        page = db.scalar(
            text(
                "SELECT content FROM page_locales WHERE page_key='czech-translation-notes' AND locale='cs'"
            )
        )
        assert page["title"] == "Proč píšu hike a trail"
        assert (
            page["introduction"]
            == "Jak se mi do češtiny dostalo hikování a proč mi na jeden hike občas nestačí jeden trail."
        )
        assert (
            sha256(page["body_markdown"].encode()).hexdigest()
            == "6b0a98402213db3f0a29ce7e6e34e4be053769995a180cf4d84ef26a2934dc58"
        )

        later_edit = current.instructions + "\n\nAn editor added this after migration."
        db.execute(
            text("UPDATE translation_configurations SET instructions=:instructions WHERE id=:id"),
            {"id": profile, "instructions": later_edit},
        )
        command.upgrade(config, "head")
        assert (
            db.scalar(
                text("SELECT instructions FROM translation_configurations WHERE id=:id"),
                {"id": profile},
            )
            == later_edit
        )


def test_cutover_accepts_earlier_approved_czech_page_copy(empty_postgres: Engine) -> None:
    with empty_postgres.begin() as db:
        config = Config("alembic.ini")
        config.attributes["connection"] = db
        command.upgrade(config, "beta_001")
        earlier = {
            "introduction": "Proč v českých článcích používám anglické výrazy a jak vznikají anglické a švédské verze.",
            "body_markdown": (
                "Články píšu česky a anglická i švédská verze vznikají přímým překladem z hotového českého textu.\n\n"
                "Pokud ti ve slovníčku nějaký výraz chybí nebo ti něco není jasné, budu rád, když mi dáš vědět."
            ),
        }
        db.execute(
            text("""
            UPDATE page_locales SET content=(content::jsonb || CAST(:content AS jsonb))::json
            WHERE page_key='czech-translation-notes' AND locale='cs'
            """),
            {"content": json.dumps(earlier, ensure_ascii=False)},
        )
        command.upgrade(config, "head")
        content = db.scalar(
            text(
                "SELECT content FROM page_locales WHERE page_key='czech-translation-notes' AND locale='cs'"
            )
        )
        assert sha256(content["body_markdown"].encode()).hexdigest() == (
            "6b0a98402213db3f0a29ce7e6e34e4be053769995a180cf4d84ef26a2934dc58"
        )


def test_cutover_about_copy_preserves_page_identity_and_unrelated_pages(
    empty_postgres: Engine,
) -> None:
    copy_file = Path(__file__).resolve().parents[1] / "alembic/beta/about_kv67.json"
    copy = json.loads(copy_file.read_text(encoding="utf-8"))
    with empty_postgres.begin() as db:
        config = Config("alembic.ini")
        config.attributes["connection"] = db
        command.upgrade(config, "beta_001")
        db.execute(
            text("UPDATE page_locales SET indexable=false WHERE page_key='about' AND locale='en'")
        )
        about = text(
            "SELECT id,locale,published,indexable,content FROM page_locales WHERE page_key='about' ORDER BY locale"
        )
        other = text(
            "SELECT * FROM page_locales WHERE page_key NOT IN ('about','czech-translation-notes') ORDER BY page_key,locale"
        )
        before = db.execute(about).all()
        other_before = db.execute(other).all()
        assert {row.locale for row in before} == set(copy) == {"cs", "en", "sv"}

        command.upgrade(config, "head")
        after = db.execute(about).all()
        for original, updated in zip(before, after, strict=True):
            assert original[:4] == updated[:4]
            assert updated.content == {**original.content, **copy[updated.locale]}
            assert updated.content["portrait_alt"] == original.content["portrait_alt"]

        assert db.execute(other).all() == other_before
        db.execute(
            text("UPDATE page_locales SET content=CAST(:content AS json) WHERE id=:id"),
            {
                "content": json.dumps({**after[0].content, "title": "Later editorial title"}),
                "id": after[0].id,
            },
        )
        command.upgrade(config, "head")
        assert db.execute(about).all()[0].content["title"] == "Later editorial title"
