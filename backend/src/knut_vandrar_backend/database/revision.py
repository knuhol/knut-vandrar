"""Refuse to start a Beta reader or writer on the wrong database generation."""

from functools import cache
from pathlib import Path

from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import Connection


class IncompatibleSchema(ValueError):
    """Stop before a process can read or mutate incompatible application data."""


@cache
def supported_schema() -> str:
    location = Path(__file__).resolve().parents[3] / "alembic"
    config = Config()
    config.set_main_option("script_location", str(location))
    head = ScriptDirectory.from_config(config).get_current_head()
    if head is None:
        raise ValueError("The application has no Alembic revision")

    return head


def require_current_schema(db: Connection) -> str:
    expected = supported_schema()
    revisions = MigrationContext.configure(db).get_current_heads()
    if revisions != (expected,):
        raise IncompatibleSchema(
            f"Incompatible database revision. Expected {expected}. "
            "Use the matching application or a separately verified offline transfer."
        )

    return expected
