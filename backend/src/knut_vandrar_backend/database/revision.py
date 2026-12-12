"""Refuse to start a Beta reader or writer on the wrong database generation."""

from functools import cache
from pathlib import Path

from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, text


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
    revisions = db.scalars(text("SELECT version_num FROM alembic_version")).all()
    if revisions != [expected]:
        raise IncompatibleSchema(
            f"Incompatible database revision. Expected {expected}. "
            "Use the matching application or a separately verified offline transfer."
        )
    return expected
