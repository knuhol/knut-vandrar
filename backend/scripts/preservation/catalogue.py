"""Verify the frozen physical source independently of current application models."""

import tomllib
from dataclasses import dataclass, replace
from pathlib import Path

from sqlalchemy import Connection, text


@dataclass(frozen=True)
class Field:
    native_type: str
    nullable: bool
    purpose: str


@dataclass(frozen=True)
class Table:
    name: str
    key: tuple[str, ...]
    fields: dict[str, Field]
    writer: str
    consumers: str
    destination: str
    archive: bool
    derivatives: dict[str, str]
    widen: dict[str, int]
    lineage: str | None


with Path(__file__).with_name("alpha.toml").open("rb") as source:
    spec = tomllib.load(source)

REVISION: str = spec["revision"]
SEQUENCE: str = spec["sequence"]
ENUMS: dict[str, list[str]] = spec["enums"]
TABLES = {
    name: Table(
        name=name,
        key=tuple(info["key"]),
        fields={column: Field(*field) for column, field in info["fields"].items()},
        writer=info["writer"],
        consumers=info["consumers"],
        destination=info.get("destination", name),
        archive=info.get("archive", False),
        derivatives=info.get("derivatives", {}),
        widen=info.get("widen", {}),
        lineage=info.get("lineage"),
    )
    for name, info in spec["tables"].items()
}


def require_snapshot(db: Connection) -> None:
    if db.dialect.name != "postgresql" or db.scalar(text("SHOW transaction_read_only")) != "on":
        raise ValueError("A read-only PostgreSQL snapshot is required")
    if db.scalar(text("SHOW transaction_isolation")) not in {"repeatable read", "serializable"}:
        raise ValueError("A repeatable source snapshot is required")
    if db.scalars(text("SELECT version_num FROM alembic_version")).all() != [REVISION]:
        raise ValueError("source-revision")


with Path(__file__).with_name("objects.toml").open("rb") as source:
    DEFINITIONS = tomllib.load(source)


def native_definitions(db: Connection) -> tuple[list[str], dict[str, str], dict[str, str]]:
    """Read physical definitions, including constraints absent from ORM comparisons."""
    restored: dict[str, str] = DEFINITIONS["restored"]
    indexes = db.execute(
        text("""
        SELECT replace(pg_get_indexdef(i.indexrelid), ' ON ' || quote_ident(current_schema()) || '.', ' ON ')
        FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid
        WHERE c.relnamespace = current_schema()::regnamespace
            AND i.indisvalid AND i.indisready AND i.indislive
    """)
    )
    # PostgreSQL 18 also exposes NOT NULL as constraints. Column nullability is checked separately.
    constraints = db.execute(
        text("""
        SELECT c.relname || '.' || p.conname, pg_get_constraintdef(p.oid, true)
        FROM pg_constraint p JOIN pg_class c ON p.conrelid = c.oid
        WHERE c.relnamespace = current_schema()::regnamespace AND p.contype <> 'n'
    """)
    )
    defaults = db.execute(
        text("""
        SELECT c.relname || '.' || a.attname, pg_get_expr(d.adbin, d.adrelid)
        FROM pg_attrdef d JOIN pg_class c ON c.oid = d.adrelid
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = d.adnum
        WHERE c.relnamespace = current_schema()::regnamespace
    """)
    )

    return (
        sorted(restored.get(value, value) for value in indexes.scalars()),
        {key: restored.get(value, value) for key, value in constraints},
        {key: value for key, value in defaults},
    )


BETA = "beta_001"


def _destination_tables() -> dict[str, Table]:
    result = {}
    for table in TABLES.values():
        if table.archive:
            continue
        fields = {k: v for k, v in table.fields.items() if k not in table.derivatives}
        for name, width in table.widen.items():
            fields[name] = replace(fields[name], native_type=f"character varying({width})")
        if table.lineage:
            fields[table.lineage] = Field("character varying(16)", False, "KML provenance")
        result[table.destination] = replace(table, name=table.destination, fields=fields)

    return result


def _beta_name(value: str) -> str:
    return value.replace("hike_legacy_evidence", "hike_normalized_evidence").replace(
        "ck_legacy_evidence_source", "ck_normalized_evidence_source"
    )


def _check_definitions(db: Connection, revision: str) -> None:
    indexes, constraints, defaults = native_definitions(db)
    expected_indexes = DEFINITIONS["indexes"]
    expected_constraints = DEFINITIONS["constraints"]
    if revision == BETA:
        archived = "legacy_translation_configuration_snapshots"
        expected_indexes = sorted(_beta_name(v) for v in expected_indexes if archived not in v)
        expected_constraints = {
            _beta_name(k): v
            for k, v in expected_constraints.items()
            if not k.startswith(archived + ".")
        }
        expected_constraints["hike_mapshare_files.ck_hike_mapshare_files_evidence_origin"] = (
            "CHECK (evidence_origin::text = ANY (ARRAY['original-kml'::character varying, "
            "'recovered-kml'::character varying]::text[]))"
        )
    if indexes != expected_indexes:
        raise ValueError("index-map")
    if constraints != expected_constraints:
        raise ValueError("constraint-map")
    if defaults != DEFINITIONS["defaults"]:
        raise ValueError("default-map")


def check_catalogue(db: Connection, tables: dict[str, Table] = TABLES) -> None:
    """Reject unrecognized objects before any data is characterized. Never report row values."""
    _check_database(db, tables, REVISION)


def check_beta(db: Connection) -> None:
    """Reject destination drift both before populating it and on every verification."""
    _check_database(db, _destination_tables(), BETA)


def _check_database(db: Connection, tables: dict[str, Table], revision: str) -> None:
    if db.dialect.name != "postgresql":
        raise ValueError("native PostgreSQL required")
    objects = db.execute(
        text("""
        SELECT c.relname, c.relkind FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = current_schema() AND c.relkind NOT IN ('i', 'I')
    """)
    )
    expected = {**dict.fromkeys(tables, "r"), "alembic_version": "r", SEQUENCE: "S"}
    if {key: value for key, value in objects} != expected:
        raise ValueError("table-map")
    if db.scalars(text("SELECT version_num FROM alembic_version")).all() != [revision]:
        raise ValueError("source-revision")
    # last_value and is_called alone cannot establish what nextval() will return.
    sequence = db.execute(
        text("""
        SELECT s.seqtypid::regtype::text, s.seqstart, s.seqincrement, s.seqmin, s.seqmax,
               s.seqcache, s.seqcycle,
               pg_get_serial_sequence('garmin_settings', 'id')::regclass = s.seqrelid
        FROM pg_sequence s JOIN pg_class c ON c.oid = s.seqrelid
        WHERE c.relnamespace = current_schema()::regnamespace AND c.relname = :name
    """),
        {"name": SEQUENCE},
    ).one()
    if tuple(sequence) != ("integer", 1, 1, 1, 2147483647, 1, False, True):
        raise ValueError("sequence-map")
    unexpected = db.scalar(
        text("""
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
    """)
    )
    if unexpected:
        raise ValueError("unmapped-object")
    enums = db.execute(
        text("""
        SELECT t.typname, array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
        FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
        WHERE t.typnamespace = current_schema()::regnamespace GROUP BY t.typname
    """)
    )
    if {key: value for key, value in enums} != ENUMS:
        raise ValueError("enum-map")
    columns = db.execute(
        text("""
        SELECT c.relname, a.attname, format_type(a.atttypid, a.atttypmod), NOT a.attnotnull
        FROM pg_class c JOIN pg_attribute a ON c.oid = a.attrelid
        WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind = 'r'
            AND a.attnum > 0 AND NOT a.attisdropped
    """)
    )
    observed: dict[str, dict[str, tuple[str, bool]]] = {}
    for name, column, native_type, nullable in columns:
        observed.setdefault(name, {})[column] = (native_type, nullable)
    if observed.pop("alembic_version") != {"version_num": ("character varying(32)", False)}:
        raise ValueError("column-map/alembic_version")
    keys = db.execute(
        text("""
        SELECT c.relname, array_agg(a.attname::text ORDER BY k.ordinality)
        FROM pg_class c JOIN pg_constraint p ON p.conrelid = c.oid
        CROSS JOIN LATERAL unnest(p.conkey) WITH ORDINALITY AS k(num, ordinality)
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.num
        WHERE c.relnamespace = current_schema()::regnamespace AND p.contype = 'p'
        GROUP BY c.relname
    """)
    )
    identities = {key: value for key, value in keys}
    for name, table in tables.items():
        fields = {col: (f.native_type, f.nullable) for col, f in table.fields.items()}
        if observed.get(name) != fields:
            raise ValueError(f"column-map/{name}")
        if identities.get(name) != list(table.key):
            raise ValueError(f"primary-key/{name}")
    _check_definitions(db, revision)
