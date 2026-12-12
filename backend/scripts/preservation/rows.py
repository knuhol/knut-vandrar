"""Read the matched source without exposing stored editorial values in diagnostics."""

from collections.abc import Iterable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from itertools import zip_longest

from sqlalchemy import Connection, Engine, text

from .catalogue import SEQUENCE, TABLES, Table, check_catalogue


@contextmanager
def source_snapshot(engine: Engine) -> Iterator[Connection]:
    """Only for a stationary, restored source. PostgreSQL sequences are outside MVCC."""
    with engine.connect() as db, db.begin():
        db.exec_driver_sql("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        db.exec_driver_sql("SET LOCAL TIME ZONE 'UTC'")
        db.exec_driver_sql("SET LOCAL DateStyle TO 'ISO, YMD'")
        db.exec_driver_sql("SET LOCAL bytea_output TO 'hex'")
        db.exec_driver_sql("SET LOCAL extra_float_digits TO 3")
        check_catalogue(db)
        yield db


@dataclass(frozen=True, repr=False)
class Row:
    identity: tuple[str, ...]
    values: dict[str, str | None]


def source_rows(db: Connection, name: str) -> Iterator[Row]:
    """Stream PostgreSQL's lossless spellings. SQL NULL stays distinct from JSON null.

    JSON retains its original text. JSONB uses PostgreSQL's canonical key order.
    Avoid converting decimal, timestamp or JSON numbers through Python floats.
    """
    table = TABLES[name]
    if db.scalar(text("SHOW transaction_read_only")) != "on":
        raise ValueError("read-only snapshot required")
    projection = ", ".join(f'"{column}"::text' for column in table.fields)
    order = ", ".join(f'"{column}"' for column in table.key)
    statement = text(f'SELECT {projection} FROM "{name}" ORDER BY {order}')
    with db.execute(statement.execution_options(yield_per=256)) as result:
        for record in result:
            values = dict(zip(table.fields, record, strict=True))
            yield Row(tuple(values[column] for column in table.key), values)


def compare_rows(table: Table, expected: Iterable[Row], received: Iterable[Row]) -> None:
    """Compare two primary-key ordered projections, including archived profile rows."""
    for before, after in zip_longest(expected, received):
        if before is None or after is None or before.identity != after.identity:
            raise ValueError(f"{table.name}/keys")
        for record in (before, after):
            if record.values.keys() != table.fields.keys():
                raise ValueError(f"column-map/{table.name}")
            if tuple(record.values[key] for key in table.key) != record.identity:
                raise ValueError(f"{table.name}/keys")
        for column in table.fields:
            if before.values[column] != after.values[column]:
                raise ValueError(f"{table.name}/{column}")


def sequence_state(db: Connection) -> tuple[int, bool]:
    """The first nextval depends on both fields. Never advance the sequence to inspect it."""
    value, called = db.execute(text(f'SELECT last_value, is_called FROM "{SEQUENCE}"')).one()
    return value, called
