"""SQLAlchemy engine and request-scoped session factory."""

from sqlite3 import Connection

from sqlalchemy import URL, Engine, create_engine, event
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import ConnectionPoolEntry

from knut_vandrar_backend.database.search_text import search_text
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.translations.core import usable_slug
from knut_vandrar_backend.translations.fields import fingerprint


def _install_sqlite_functions(connection: Connection, _: ConnectionPoolEntry) -> None:
    connection.create_function("field_fingerprint", 1, fingerprint, deterministic=True)
    connection.create_function("usable_slug", 1, usable_slug, deterministic=True)
    connection.create_function(
        "search_text",
        1,
        lambda value: None if value is None else search_text(value),
        deterministic=True,
    )


def create_database_engine(url: str | URL) -> Engine:
    engine = create_engine(url, pool_pre_ping=True, hide_parameters=True)
    if engine.dialect.name == "sqlite":
        event.listen(engine, "connect", _install_sqlite_functions)
    return engine


engine = create_database_engine(settings.database_url)
SessionLocal = sessionmaker[Session](bind=engine, autoflush=False)
