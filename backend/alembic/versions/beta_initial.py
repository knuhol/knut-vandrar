"""Create the first Beta database on an empty PostgreSQL schema."""

import json
from pathlib import Path

import sqlalchemy as sa

from alembic import op

revision = "beta_001"
down_revision = None
branch_labels = None
depends_on = None

SNAPSHOT = Path(__file__).resolve().parents[1] / "beta"


def upgrade() -> None:
    op.execute((SNAPSHOT / "schema.sql").read_text())
    # Only migration-owned reference rows. Imported content has a separate offline path.
    for table, rows in json.loads((SNAPSHOT / "reference.json").read_text()).items():
        columns = ", ".join(rows[0])
        changed = table == "field_translations"
        target = columns + (", text_changed_at" if changed else "")
        values = columns + (", now()" if changed else "")
        statement = sa.text(
            f"INSERT INTO {table} ({target}) SELECT {values} "
            f"FROM json_populate_recordset(NULL::{table}, CAST(:rows AS json))"
        )
        op.execute(statement.bindparams(rows=json.dumps(rows, ensure_ascii=False)))


def downgrade() -> None:
    raise RuntimeError("The initial Beta schema cannot be downgraded. Restore a matched backup.")
