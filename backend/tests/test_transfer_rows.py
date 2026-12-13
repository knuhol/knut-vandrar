"""Cross-schema transfer on synthetic PostgreSQL, including deliberate same-count losses."""

from collections.abc import Iterator
from dataclasses import replace
from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import Connection, Engine, text

from scripts.preservation.catalogue import SEQUENCE
from scripts.preservation.rows import source_snapshot
from scripts.preservation.transfer_rows import copy_rows, verify_rows
from tests.test_preservation_media import COLLECTION, HIKE, OTHER_PHOTO, PHOTO, ROUTE, Store
from tests.test_preservation_media import store as store
from tests.test_preservation_rows import seed


@pytest.fixture
def beta(alpha_postgres: Engine) -> Iterator[Connection]:
    # Separate, empty target. Roll back the entire temporary schema after the test.
    schema = f"transfer_{uuid4().hex}"
    with alpha_postgres.connect() as db, db.begin() as transaction:
        db.exec_driver_sql(f"CREATE SCHEMA {schema}")
        db.exec_driver_sql(f"SET LOCAL search_path TO {schema}")
        db.exec_driver_sql(Path("alembic/beta/schema.sql").read_text())
        yield db
        transaction.rollback()


def test_copy_and_verify_cross_schema(store: Store, beta: Connection) -> None:
    with store.engine.begin() as writer:
        seed(writer)
        writer.execute(
            text("""
            UPDATE hikes SET track_collection_id=:collection, route_direction='backward',
                start_stage=:route, end_stage=:route, stop_stage=:route WHERE id=:hike;
            UPDATE track_collections SET details=:details;
            INSERT INTO hike_recorded_files (hike_id, position, filename, digest)
                SELECT hike_id, n, 'batch.gpx', digest FROM hike_recorded_files
                CROSS JOIN generate_series(1000, 1259) n
            """),
            {
                "hike": HIKE,
                "collection": COLLECTION,
                "route": ROUTE,
                "details": ' { "same":1, "same":2.2000 } ',
            },
        )
        writer.exec_driver_sql(f"SELECT setval('{SEQUENCE}',73,false)")

    with source_snapshot(store.engine) as source:
        media = store.capture()
        copy_rows(source, beta, media)
        verify_rows(source, beta, media)
        assert beta.scalar(text("SELECT count(*) FROM hike_recorded_files")) == 261
        assert beta.scalar(text("SELECT details::text FROM track_collections")) == (
            ' { "same":1, "same":2.2000 } '
        )
        assert beta.execute(
            text(
                "SELECT track_collection_id,start_stage,end_stage,stop_stage,route_direction "
                "FROM hikes WHERE id=:id"
            ),
            {"id": HIKE},
        ).one() == (COLLECTION, ROUTE, ROUTE, ROUTE, "backward")
        assert beta.execute(
            text(
                "SELECT kind, width FROM hike_photo_derivatives WHERE photo_id=:photo ORDER BY kind"
            ),
            {"photo": PHOTO},
        ).all() == [("fullscreen", 29), ("gallery-960", 13), ("thumbnail", 7)]
        assert beta.execute(
            text("SELECT evidence_origin FROM hike_mapshare_files ORDER BY hike_id")
        ).scalars().all() == ["recovered-kml", "original-kml"]
        assert beta.execute(text(f"SELECT last_value, is_called FROM {SEQUENCE}")).one() == (
            73,
            False,
        )
        for mutation, field in (
            ("DELETE FROM hike_slug_aliases", "hike_slug_aliases/keys"),
            ("DELETE FROM hike_import_operations", "hike_import_operations/keys"),
            (
                "UPDATE hikes SET actual_start_at=actual_start_at+interval '1 microsecond'",
                "hikes/actual_start_at",
            ),
            (
                "UPDATE garmin_settings SET discovery_cursor=NULL",
                "garmin_settings/discovery_cursor",
            ),
            ("UPDATE garmin_settings SET verification=NULL", "garmin_settings/verification"),
            ("UPDATE field_translations SET protected=false", "field_translations/protected"),
            ("UPDATE hike_photos SET height=height+1 WHERE id=:photo", "hike_photos/height"),
            (
                "UPDATE hike_photo_derivatives SET photo_id=:other WHERE kind='gallery-960'",
                "hike_photo_derivatives/keys",
            ),
            (
                "UPDATE hike_photo_derivatives SET sha256=repeat('a',64) WHERE kind='thumbnail'",
                "hike_photos/thumbnail_sha256",
            ),
            (
                "UPDATE hike_photo_derivatives SET width=width+1 WHERE kind='fullscreen'",
                "hike_photo_derivatives/width",
            ),
            (
                "UPDATE hike_mapshare_files SET evidence_origin='original-kml'",
                "hike_mapshare_files/evidence_origin",
            ),
            ("UPDATE hikes SET stop_stage=NULL", "hikes/stop_stage"),
            (
                "UPDATE hike_normalized_evidence SET digest=repeat('0',64)",
                "hike_legacy_evidence/digest",
            ),
            ("UPDATE track_collections SET details=details::jsonb", "track_collections/details"),
            (
                "UPDATE location_logos SET content=content || decode('00','hex')",
                "location_logos/content",
            ),
        ):
            with beta.begin_nested() as example:
                beta.execute(text(mutation), {"photo": PHOTO, "other": OTHER_PHOTO})
                with pytest.raises(ValueError, match=f"^{field}$"):
                    verify_rows(source, beta, media)

                example.rollback()
        # The value alone does not determine the next call. setval is outside MVCC.
        beta.exec_driver_sql(f"SELECT setval('{SEQUENCE}',73,true)")
        with pytest.raises(ValueError, match="^sequence/state$"):
            verify_rows(source, beta, media)

        beta.exec_driver_sql(f"SELECT setval('{SEQUENCE}',74,false)")
        with pytest.raises(ValueError, match="^sequence/state$"):
            verify_rows(source, beta, media)


def test_refuse_unmatched_edges_and_private_database_details(
    store: Store, beta: Connection
) -> None:
    media = store.capture()
    thumb = next(e for e in media if e.role == "photo/thumbnail")
    wrong_ordinal = []
    for item in media:
        if item == thumb:
            wrong_ordinal.append(replace(item, ordinal=0))
        else:
            wrong_ordinal.append(item)

    with source_snapshot(store.engine) as source:
        for bad in (
            tuple(e for e in media if e != thumb),
            (*media, thumb),
            tuple(wrong_ordinal),
            (*media, replace(thumb, owner="hike/other/photo/absent")),
        ):
            with beta.begin_nested() as example:
                with pytest.raises(ValueError, match="transformed media evidence"):
                    copy_rows(source, beta, bad)

                example.rollback()
        # Force the native server to report its offending row. No SQL, parameters or
        # row data should reach the caller through the exception or its context.
        beta.exec_driver_sql("ALTER TABLE languages ADD CHECK (name <> 'Swedish')")
        with pytest.raises(ValueError, match="^copy: native database operation failed$") as caught:
            copy_rows(source, beta, media)

        assert caught.value.__context__ is None
