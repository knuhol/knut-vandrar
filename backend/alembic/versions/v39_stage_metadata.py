"""Replace historical stage titles with optional editorial route names."""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op
from knut_vandrar_backend.tracks.metadata import migrate_stage_metadata

revision: str = "059_v39_stage_metadata"
down_revision: str | Sequence[str] | None = "058_kv55_featured_gallery"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    stages = sa.table(
        "track_routes",
        sa.column("id", sa.Uuid()),
        sa.column("details", sa.JSON()),
        sa.column("overrides", sa.JSON()),
    )
    db = op.get_bind()
    rows = db.execute(
        sa.select(stages.c.id, stages.c.details, stages.c.overrides).with_for_update()
    ).mappings()
    for row in rows:
        details, overrides, _, _ = migrate_stage_metadata(
            row["details"] or {}, row["overrides"] or {}
        )
        db.execute(
            stages.update()
            .where(stages.c.id == row["id"])
            .values(details=details, overrides=overrides)
        )


def downgrade() -> None:
    raise RuntimeError("Restore the pre-V39 archive to recover the superseded stage titles.")
