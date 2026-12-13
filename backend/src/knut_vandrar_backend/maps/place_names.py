"""Look up nearby mapped place names for editorial prefill."""

from datetime import datetime
from functools import lru_cache

from knut_vandrar_backend.maps.geometry import distance
from knut_vandrar_backend.maps.poi_tiles import read_poi_tile, tile_index, tile_position

MAX_PLACE_DISTANCE_METRES = 10_000


@lru_cache(maxsize=256)
def _mapped_place(longitude: float, latitude: float, day: int) -> dict[str, str] | None:
    try:
        template, maximum = tile_index(day)
        zoom = min(maximum, 10)
        x, y = tile_position(latitude, longitude, zoom)
        places = (
            (distance([longitude, latitude], point), tags)
            for point, tags, _ in read_poi_tile(template, zoom, x, y, b"place")
            if tags.get("name")
        )
        nearest = min(places, key=lambda match: match[0], default=None)
    except (OSError, ValueError, IndexError, KeyError, TypeError):
        return None
    if nearest is None or nearest[0] > MAX_PLACE_DISTANCE_METRES:
        return None

    return nearest[1]


def nearby_place(longitude: float, latitude: float, now: datetime) -> dict[str, str] | None:
    return _mapped_place(round(longitude, 5), round(latitude, 5), now.date().toordinal())
