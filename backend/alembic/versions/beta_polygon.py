"""Retire rectangular discovery bounds without silently dropping saved assignments."""

import math
from uuid import uuid4

import sqlalchemy as sa

from alembic import op

revision = "beta_010_polygon"
down_revision = "beta_009_locations"
branch_labels = None
depends_on = None


def upgrade():
    db = op.get_bind()
    locations = sa.table(
        "hiking_locations",
        sa.column("id", sa.Uuid),
        sa.column("discovery_bounds", sa.JSON),
        sa.column("polygon", sa.JSON),
        sa.column("polygon_revision", sa.Uuid),
        sa.column("polygon_filename"),
        sa.column("area_m2", sa.Float),
    )
    for key, bounds in db.execute(
        sa.select(locations.c.id, locations.c.discovery_bounds).where(locations.c.polygon.is_(None))
    ):
        if not bounds:
            continue
        west, east, south, north = (bounds[k] for k in ("west", "east", "south", "north"))
        if east < west:
            east += 360
        # Keep each edge shorter than 180 degrees so wrapped boxes are unambiguous.
        steps = max(1, math.ceil((east - west) / 120))
        longitudes = [west + (east - west) * i / steps for i in range(steps + 1)]
        xs = []
        for x in longitudes:
            if x > 180:
                xs.append(x - 360)
            else:
                xs.append(x)
        ring = [[x, south] for x in xs] + [[x, north] for x in reversed(xs)] + [[west, south]]
        area = (
            6371008.8**2
            * math.radians(east - west)
            * (math.sin(math.radians(north)) - math.sin(math.radians(south)))
        )
        db.execute(
            locations.update()
            .where(locations.c.id == key)
            .values(
                polygon={"type": "Polygon", "coordinates": [ring]},
                polygon_revision=uuid4(),
                polygon_filename="discovery-bounds.geojson",
                area_m2=area,
            )
        )
    op.drop_column("hiking_locations", "discovery_bounds")


def downgrade():
    raise RuntimeError("Restore a matched backup to recover discovery bounds.")
