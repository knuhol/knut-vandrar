"""Alembic environment configured from DATABASE_URL."""

from contextlib import ExitStack

from sqlalchemy import Connection, engine_from_config, pool, text

import knut_vandrar_backend.models  # noqa: F401 - register model metadata
from alembic import context
from knut_vandrar_backend.database.base import Base
from knut_vandrar_backend.settings import settings

config = context.config
database_url = settings.database_url.render_as_string(hide_password=False)
config.set_main_option("sqlalchemy.url", database_url.replace("%", "%%"))
target_metadata = Base.metadata


def run_migrations_offline() -> None:
    context.configure(
        url=database_url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()


def check_target(connection: Connection) -> None:
    """Never start a migration chain against an Alpha or unversioned installation."""
    if connection.dialect.name != "postgresql":
        raise RuntimeError("Beta migrations require PostgreSQL")
    heads = context.get_context().get_current_heads()
    if heads:
        known = {revision.revision for revision in context.script.walk_revisions()}
        if len(heads) != 1 or heads[0] not in known:
            raise RuntimeError(
                "Unsupported database revision. Use the matching application and offline transfer."
            )
        return

    populated = connection.scalar(
        text("""
        SELECT EXISTS (
            SELECT FROM pg_class WHERE relnamespace = current_schema()::regnamespace
            UNION ALL SELECT FROM pg_type WHERE typnamespace = current_schema()::regnamespace
            UNION ALL SELECT FROM pg_proc WHERE pronamespace = current_schema()::regnamespace
        )
    """)
    )
    if populated:
        raise RuntimeError("Initial Beta migration requires an empty schema")


def run_migrations_online() -> None:
    with ExitStack() as stack:
        connection = config.attributes.get("connection")
        if connection is None:
            connectable = engine_from_config(
                config.get_section(config.config_ini_section),
                prefix="sqlalchemy.",
                poolclass=pool.NullPool,
                hide_parameters=True,
            )
            connection = stack.enter_context(connectable.connect())
        context.configure(connection=connection, target_metadata=target_metadata)
        with context.begin_transaction():
            check_target(connection)
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
