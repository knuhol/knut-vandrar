"""SQLAlchemy engine and request-scoped session factory."""

from sqlite3 import Connection

from sqlalchemy import URL, Engine, create_engine, event
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import ConnectionPoolEntry

from knut_vandrar_backend.database.search_text import search_text
from knut_vandrar_backend.hikes.collection_time import (
    sqlite_crosses_confirmation,
    sqlite_elapsed_seconds,
)
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.translations.core import usable_slug
from knut_vandrar_backend.translations.fields import fingerprint


def _sqlite_search_text(value: str | None) -> str | None:
    if value is None:
        return None

    return search_text(value)


def _configure_sqlite(connection: Connection, _: ConnectionPoolEntry) -> None:
    connection.execute("PRAGMA foreign_keys=ON")
    connection.create_function("elapsed_seconds", 2, sqlite_elapsed_seconds, deterministic=True)
    connection.create_function(
        "crosses_confirmation", 3, sqlite_crosses_confirmation, deterministic=True
    )
    connection.create_function("field_fingerprint", 1, fingerprint, deterministic=True)
    connection.create_function("usable_slug", 1, usable_slug, deterministic=True)
    connection.create_function(
        "search_text",
        1,
        _sqlite_search_text,
        deterministic=True,
    )


def create_database_engine(url: str | URL) -> Engine:
    engine = create_engine(url, pool_pre_ping=True, hide_parameters=True)
    if engine.dialect.name == "sqlite":
        event.listen(engine, "connect", _configure_sqlite)

    return engine


engine = create_database_engine(settings.database_url)
SessionLocal = sessionmaker[Session](bind=engine, autoflush=False)
