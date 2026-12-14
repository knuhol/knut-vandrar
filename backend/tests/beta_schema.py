"""Check fresh and restored PostgreSQL schemas against the same frozen Beta contract."""

import tomllib
from pathlib import Path

from sqlalchemy import Connection, text

from knut_vandrar_backend.database.base import Base
from knut_vandrar_backend.database.revision import require_current_schema

with (Path(__file__).parent / "fixtures/beta_001.toml").open("rb") as source:
    CONTRACT = tomllib.load(source)


def assert_beta_schema(db: Connection) -> None:
    assert require_current_schema(db) == CONTRACT["revision"]
    assert set(Base.metadata.tables) == set(CONTRACT["columns"])
    _assert_objects(db)
    _assert_sequence(db)
    _assert_columns(db)
    _assert_indexes_and_constraints(db)
    _assert_defaults(db)


def _assert_objects(db: Connection) -> None:
    objects = db.exec_driver_sql("""
        SELECT relname, relkind FROM pg_class
        WHERE relnamespace = current_schema()::regnamespace AND relkind NOT IN ('i', 'I')
    """)
    expected = dict.fromkeys(CONTRACT["columns"], "r")
    expected["alembic_version"] = "r"
    expected[CONTRACT["sequence"]] = "S"
    assert {name: kind for name, kind in objects} == expected, "Unexpected relations"

    unexpected = db.exec_driver_sql("""
        SELECT EXISTS (
            SELECT FROM pg_class WHERE relnamespace = current_schema()::regnamespace
                AND (relrowsecurity OR relforcerowsecurity OR relispartition OR relpersistence <> 'p')
            UNION ALL
            SELECT FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid
                WHERE c.relnamespace = current_schema()::regnamespace
                    AND NOT (i.indisvalid AND i.indisready AND i.indislive)
            UNION ALL
            SELECT FROM pg_constraint WHERE connamespace = current_schema()::regnamespace
                AND NOT convalidated
            UNION ALL
            SELECT FROM pg_rewrite r JOIN pg_class c ON c.oid = r.ev_class
                WHERE c.relnamespace = current_schema()::regnamespace
            UNION ALL
            SELECT FROM pg_proc WHERE pronamespace = current_schema()::regnamespace
            UNION ALL
            SELECT FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
                WHERE c.relnamespace = current_schema()::regnamespace AND NOT t.tgisinternal
            UNION ALL
            SELECT FROM pg_type WHERE typnamespace = current_schema()::regnamespace
                AND typtype NOT IN ('e','c') AND typelem = 0
            UNION ALL
            SELECT FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
                WHERE c.relnamespace = current_schema()::regnamespace
        )
    """).scalar_one()
    assert not unexpected, "Unexpected or invalid schema object"


def _assert_sequence(db: Connection) -> None:
    # Current values change with data. Verify the generator and its owning column.
    sequence = db.execute(
        text("""
            SELECT s.seqtypid::regtype::text, s.seqstart, s.seqincrement, s.seqmin, s.seqmax,
                   s.seqcache, s.seqcycle,
                   pg_get_serial_sequence('garmin_settings', 'id')::regclass = s.seqrelid
            FROM pg_sequence s JOIN pg_class c ON c.oid = s.seqrelid
            WHERE c.relnamespace = current_schema()::regnamespace AND c.relname = :name
        """),
        {"name": CONTRACT["sequence"]},
    ).one()
    assert tuple(sequence) == ("integer", 1, 1, 1, 2147483647, 1, False, True), "Sequence drift"


def _assert_columns(db: Connection) -> None:
    columns = db.exec_driver_sql("""
        SELECT c.relname, a.attname, format_type(a.atttypid, a.atttypmod), NOT a.attnotnull
        FROM pg_class c JOIN pg_attribute a ON c.oid = a.attrelid
        WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind = 'r'
            AND a.attnum > 0 AND NOT a.attisdropped
    """)
    observed: dict[str, dict[str, list[str | bool]]] = {}
    for table, field, native_type, nullable in columns:
        observed.setdefault(table, {})[field] = [native_type, nullable]

    assert observed.pop("alembic_version") == {"version_num": ["character varying(32)", False]}
    assert observed == CONTRACT["columns"], "Column type or nullability drift"

    enums = db.exec_driver_sql("""
        SELECT t.typname, array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
        FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
        WHERE t.typnamespace = current_schema()::regnamespace GROUP BY t.typname
    """)
    assert {name: labels for name, labels in enums} == CONTRACT["enums"], "Enum drift"

    keys = db.exec_driver_sql("""
        SELECT c.relname, array_agg(a.attname::text ORDER BY k.ordinality)
        FROM pg_class c JOIN pg_constraint p ON p.conrelid = c.oid
        CROSS JOIN LATERAL unnest(p.conkey) WITH ORDINALITY AS k(num, ordinality)
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.num
        WHERE c.relnamespace = current_schema()::regnamespace AND p.contype = 'p'
            AND c.relname <> 'alembic_version'
        GROUP BY c.relname
    """)
    assert {table: fields for table, fields in keys} == CONTRACT["primary_keys"], (
        "Primary key drift"
    )


def _assert_indexes_and_constraints(db: Connection) -> None:
    restored: dict[str, str] = CONTRACT["restored"]
    indexes = db.exec_driver_sql("""
        SELECT replace(pg_get_indexdef(i.indexrelid), ' ON ' || quote_ident(current_schema()) || '.', ' ON ')
        FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid
        WHERE c.relnamespace = current_schema()::regnamespace
    """)
    definitions = sorted(restored.get(item, item) for item in indexes.scalars())
    assert definitions == CONTRACT["indexes"], "Index drift"

    # PostgreSQL 18 also exposes NOT NULL as constraints. We check nullability per column.
    constraints = db.exec_driver_sql("""
        SELECT c.relname || '.' || p.conname, pg_get_constraintdef(p.oid, true)
        FROM pg_constraint p JOIN pg_class c ON p.conrelid = c.oid
        WHERE c.relnamespace = current_schema()::regnamespace AND p.contype <> 'n'
    """)
    checks = {name: restored.get(value, value) for name, value in constraints}
    assert checks == CONTRACT["constraints"], "Constraint drift"


def _assert_defaults(db: Connection) -> None:
    defaults = db.exec_driver_sql("""
        SELECT c.relname || '.' || a.attname, pg_get_expr(d.adbin, d.adrelid)
        FROM pg_attrdef d JOIN pg_class c ON c.oid = d.adrelid
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = d.adnum
        WHERE c.relnamespace = current_schema()::regnamespace
    """)
    assert {key: value for key, value in defaults} == CONTRACT["defaults"], "Default drift"

    model_defaults = {
        f"{table.name}.{col.name}"
        for table in Base.metadata.tables.values()
        for col in table.c
        if col.server_default is not None
    }
    assert model_defaults == set(CONTRACT["defaults"]) - {"garmin_settings.id"}
