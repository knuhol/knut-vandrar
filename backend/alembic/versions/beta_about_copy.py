"""Apply the owner-approved About page copy to the existing locales."""

import json
from pathlib import Path

import sqlalchemy as sa

from alembic import op

revision = "beta_005_about_copy"
down_revision = "beta_004_czech_terminology"
branch_labels = None
depends_on = None


def upgrade():
    copy_file = Path(__file__).resolve().parents[1] / "beta" / "about_kv67.json"
    copy = json.loads(copy_file.read_text(encoding="utf-8"))
    connection = op.get_bind()
    pages = sa.Table("page_locales", sa.MetaData(), autoload_with=connection)
    editions = (
        connection.execute(
            sa.select(pages.c.id, pages.c.locale, pages.c.content).where(
                pages.c.page_key == "about", pages.c.locale.in_(copy)
            )
        )
        .mappings()
        .all()
    )
    for edition in editions:
        content = {**edition["content"], **copy[edition["locale"]]}
        if content != edition["content"]:
            connection.execute(
                pages.update().where(pages.c.id == edition["id"]).values(content=content)
            )


def downgrade():
    raise RuntimeError(
        "Restore the verified pre-migration archive to undo the About page copy update."
    )
