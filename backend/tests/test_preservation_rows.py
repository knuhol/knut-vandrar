"""Loss controls against a newly migrated disposable Alpha schema, never an existing store."""

from dataclasses import replace
from uuid import uuid4

import pytest
from sqlalchemy import Connection, Engine, text

from scripts.preservation.catalogue import TABLES, check_catalogue
from scripts.preservation.rows import compare_rows, sequence_state, source_rows, source_snapshot


def test_every_source_field_has_an_owner_and_destination() -> None:
    assert len(TABLES) == 52
    assert sum(len(t.fields) for t in TABLES.values()) == 358
    for table in TABLES.values():
        assert table.writer and table.consumers and table.destination
        assert table.key and set(table.key) <= table.fields.keys()
        assert all(field.purpose for field in table.fields.values())

    assert {t.name for t in TABLES.values() if t.archive} == {
        "legacy_translation_configuration_snapshots"
    }
    assert TABLES["hike_legacy_evidence"].destination == "hike_normalized_evidence"
    assert TABLES["field_translations"].widen == {"target_locale": 12}
    assert TABLES["hike_photos"].derivatives == {
        "thumbnail_sha256": "thumbnail",
        "fullscreen_sha256": "fullscreen",
    }
    assert TABLES["hike_mapshare_files"].lineage == "evidence_origin"


def seed(db: Connection) -> None:
    identity = {
        "hike": uuid4(),
        "profile": uuid4(),
        "receipt": uuid4(),
        "alias": uuid4(),
        "title": uuid4(),
        "revision": uuid4(),
        "content": uuid4(),
    }
    db.execute(
        text("""
        INSERT INTO hikes (id,status,initial_status,time_zone,actual_start_at)
        VALUES (:hike, 'planned','planned','Europe/Stockholm','2025-10-26 02:30:00.123456+01')
    """),
        identity,
    )
    db.execute(
        text("""
        INSERT INTO hike_translations (id,hike_id,locale_code,title,summary_markdown,slug)
        VALUES (:title,:hike,'sv','Synthetic title','Summary','ridge')
    """),
        identity,
    )
    db.execute(
        text("""
        INSERT INTO field_translations
          (field_type,owner_id,target_locale,revision,protected,approved,content_revision)
        VALUES ('hike.title',:hike,'sv',:revision,true,true,:content)
    """),
        identity,
    )
    db.execute(
        text("""
        INSERT INTO legacy_translation_configuration_snapshots (profile_id,profile,glossary)
        VALUES (:profile, jsonb_build_object('id', CAST(:profile AS text), 'prompt', NULL),
                '[{"term":"a"},{"term":"b"}]')
    """),
        identity,
    )
    db.execute(
        text("""
        INSERT INTO hike_import_operations (id,hike_id,fingerprint,outcome)
        VALUES (:receipt,:hike,repeat('a',64),json_build_object('id', CAST(:hike AS text)))
    """),
        identity,
    )
    db.execute(
        text("""
        INSERT INTO hike_slug_aliases (id,hike_id,locale_code,slug)
        VALUES (:alias,:hike,'sv','old-ridge')
    """),
        identity,
    )
    db.execute(
        text("""
        INSERT INTO garmin_settings (id, tracking_interval_minutes, discovery_cursor, verification)
        VALUES (1, 10, '2025-10-26 02:31:00+01', 'null')
        ON CONFLICT (id) DO UPDATE SET discovery_cursor=excluded.discovery_cursor,
            verification=excluded.verification
    """)
    )


def test_native_projection_detects_each_loss(alpha_postgres: Engine) -> None:
    engine = alpha_postgres
    with engine.begin() as writer:
        seed(writer)

    profiles = "legacy_translation_configuration_snapshots"
    with source_snapshot(engine) as db:
        assert db.scalar(text("SHOW transaction_read_only")) == "on"
        position = sequence_state(db)
        before = {name: list(source_rows(db, name)) for name in TABLES}
        for name, table in TABLES.items():
            compare_rows(table, before[name], source_rows(db, name))

        assert sequence_state(db) == position
        with pytest.raises(ValueError, match="^table-map$"):
            check_catalogue(db, {k: v for k, v in TABLES.items() if k != profiles})

        hikes = TABLES["hikes"]
        incomplete = replace(
            hikes, fields={k: v for k, v in hikes.fields.items() if k != "imported_candidates"}
        )
        with pytest.raises(ValueError, match="^column-map/hikes$"):
            check_catalogue(db, {**TABLES, "hikes": incomplete})

        with pytest.raises(ValueError, match="^primary-key/field_translations$"):
            check_catalogue(
                db,
                {
                    **TABLES,
                    "field_translations": replace(TABLES["field_translations"], key=("owner_id",)),
                },
            )

    assert len(before[profiles]) == 13
    assert before["garmin_settings"][0].values["verification"] == "null"
    assert before["hikes"][0].values["actual_start_at"] == "2025-10-26 01:30:00.123456+00"
    for name in (profiles, "hike_slug_aliases", "hike_import_operations"):
        with pytest.raises(ValueError, match=f"^{name}/keys$"):
            compare_rows(TABLES[name], before[name], before[name][1:])
    # Keep every row count unchanged for all remaining controls.
    original = next(
        row for row in before[profiles] if '"term": "a"' in (row.values["glossary"] or "")
    )
    other = str(uuid4())
    swapped = replace(original, identity=(other,), values={**original.values, "profile_id": other})
    with pytest.raises(ValueError, match=f"^{profiles}/keys$"):
        compare_rows(TABLES[profiles], [original], [swapped])

    for name, column, loss in (
        (profiles, "profile", "{}"),
        (profiles, "glossary", '[{"term": "b"}, {"term": "a"}]'),
        ("hike_translations", "title", "Altered title"),
        ("field_translations", "protected", "false"),
        ("garmin_settings", "discovery_cursor", None),
        ("garmin_settings", "verification", None),
        ("hikes", "actual_start_at", "2025-10-26 00:30:00.123456+00"),
        ("hikes", "actual_start_at", "2025-10-26 01:30:00.123455+00"),
    ):
        if name == profiles:
            row = original
        else:
            row = before[name][0]

        changed = replace(row, values={**row.values, column: loss})
        with pytest.raises(ValueError, match=f"^{name}/{column}$"):
            compare_rows(TABLES[name], [row], [changed])


def test_rejects_nonrepeatable_reads_and_unmapped_native_changes(
    alpha_postgres: Engine,
) -> None:
    engine = alpha_postgres
    with engine.connect() as db, db.begin():
        db.exec_driver_sql("SET TRANSACTION ISOLATION LEVEL READ COMMITTED, READ ONLY")
        with pytest.raises(ValueError, match="repeatable source snapshot"):
            list(source_rows(db, "hikes"))

        with pytest.raises(ValueError, match="repeatable source snapshot"):
            sequence_state(db)

    for statement, reason in (
        ("CREATE INDEX synthetic_extra ON hikes(time_zone)", "index-map"),
        ("ALTER TABLE hikes ADD CHECK (time_zone <> '')", "constraint-map"),
        (
            "ALTER TABLE hike_legacy_evidence DROP CONSTRAINT ck_legacy_evidence_source, "
            "ADD CONSTRAINT ck_legacy_evidence_source CHECK (source IN ('recorded','bogus'))",
            "constraint-map",
        ),
        (
            "DROP INDEX uq_translation_jobs_active_field; "
            "CREATE UNIQUE INDEX uq_translation_jobs_active_field ON translation_jobs "
            "(field_type,entity_id,target_locale) WHERE field_type IS NOT NULL "
            "AND status IN ('queued','failed')",
            "index-map",
        ),
        ("ALTER TABLE hikes ALTER COLUMN time_zone SET DEFAULT 'UTC'", "default-map"),
        ("ALTER TABLE hikes ENABLE ROW LEVEL SECURITY", "unmapped-object"),
        ("ALTER TABLE hikes FORCE ROW LEVEL SECURITY", "unmapped-object"),
        ("CREATE VIEW synthetic_extra AS SELECT id FROM hikes", "table-map"),
    ):
        with engine.connect() as db, db.begin():
            # Only mutate this test's disposable schema, then roll back the example.
            with db.begin_nested() as example:
                db.exec_driver_sql(statement)
                with pytest.raises(ValueError, match=f"^{reason}$"):
                    check_catalogue(db)

                example.rollback()

            check_catalogue(db)
