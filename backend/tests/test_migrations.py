"""Native Beta schema contract and rejection of other database generations."""

from dataclasses import replace
from pathlib import Path
from uuid import uuid4

import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory
from fastapi.testclient import TestClient
from sqlalchemy import Engine, inspect, text
from sqlalchemy.exc import IntegrityError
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
    assert len(scripts.get_heads()) == 1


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
        assert db.scalar(text("SELECT count(*) FROM page_locales WHERE published")) == 7
        assert (
            db.scalar(text("SELECT count(*) FROM field_translations WHERE protected AND approved"))
            == 42
        )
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
