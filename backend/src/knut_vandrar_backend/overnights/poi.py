"""Read and classify nearby accommodation from OpenFreeMap."""

from dataclasses import dataclass
from datetime import UTC, datetime
from functools import lru_cache
from hashlib import sha256
from math import cos, radians

from knut_vandrar_backend.maps.config import OVERNIGHT_POI_EXCLUSIONS
from knut_vandrar_backend.maps.geometry import distance
from knut_vandrar_backend.maps.poi_tiles import read_poi_tile, tile_index, tile_position
from knut_vandrar_backend.models.enums import AccommodationType
from knut_vandrar_backend.overnights.detect import STAY_RADIUS_METRES

type NearbyFeature = tuple[list[float], dict[str, str], int | None, float]
type AccommodationMatch = tuple[AccommodationType, str | None]

DEFAULT = (AccommodationType.TENT, None)
TOURISM = {
    "campsite": AccommodationType.TENT,
    "camp_site": AccommodationType.TENT,
    "wilderness_hut": AccommodationType.WILDERNESS_HUT,
    "alpine_hut": AccommodationType.MOUNTAIN_HUT,
    "hotel": AccommodationType.OTHER_PAID_ACCOMMODATION,
    "hostel": AccommodationType.OTHER_PAID_ACCOMMODATION,
}


@lru_cache(maxsize=1)
def accommodation_cache_prefix() -> str:
    signature = ",".join(str(value) for value in sorted(OVERNIGHT_POI_EXCLUSIONS))
    return "ofm3:" + sha256(signature.encode()).hexdigest()[:8] + ":"


def classify(tags: dict[str, str]) -> AccommodationType | None:
    kind = TOURISM.get(tags.get("tourism", ""))
    if kind is None and tags.get("amenity") == "shelter":
        if tags.get("shelter_type") in {"public_transport", "bicycle_shelter"}:
            return None
        kind = AccommodationType.SHELTER

    return kind


@dataclass(frozen=True)
class NearbyPoi:
    latitude: float
    longitude: float
    name: str | None
    accommodation_type: AccommodationType
    distance_metres: float
    automatic: bool = True


def nearby_pois(latitude: float, longitude: float) -> list[NearbyPoi]:
    nearby = _nearby_features(latitude, longitude)
    bus_stops = [
        position
        for position, tags, _, _ in nearby
        if {"bus", "bus_stop", "bus_station"} & {tags.get("class"), tags.get("subclass")}
    ]
    matches = set()
    for position, tags, identifier, metres in nearby:
        category = tags.get("subclass") or tags.get("class", "")
        name = tags.get("name", "").strip()[:300] or None
        kind = classify({"tourism": category, "amenity": category})
        if kind is None:
            continue
        if (
            category == "shelter"
            and not name
            and any(distance(position, stop) <= 25 for stop in bus_stops)
        ):
            continue
        lon, lat = position
        matches.add(
            NearbyPoi(lat, lon, name, kind, metres, identifier not in OVERNIGHT_POI_EXCLUSIONS)
        )

    return sorted(matches, key=lambda poi: (poi.distance_metres, poi.name or ""))


def _nearby_features(latitude: float, longitude: float) -> list[NearbyFeature]:
    """Collect all nearby features, including transit stops used to exclude bus shelters."""
    template, zoom = tile_index(datetime.now(UTC).date().toordinal())
    size = 1 << zoom
    latitude_delta = STAY_RADIUS_METRES / 110_500
    longitude_delta = latitude_delta / max(0.08, cos(radians(latitude)))
    left, top = tile_position(latitude + latitude_delta, longitude - longitude_delta, zoom)
    right, bottom = tile_position(latitude - latitude_delta, longitude + longitude_delta, zoom)
    width = (right - left) % size + 1

    origin = [longitude, latitude]
    nearby = []
    for offset in range(width):
        wrapped_x = (left + offset) % size
        for y in range(top, bottom + 1):
            tile = read_poi_tile(template, zoom, wrapped_x, y)
            for position, tags, identifier in tile:
                metres = distance(origin, position)
                if metres <= STAY_RADIUS_METRES:
                    nearby.append((position, tags, identifier, metres))

    return nearby


def match_accommodation(latitude: float, longitude: float) -> AccommodationMatch:
    matches = [poi for poi in nearby_pois(latitude, longitude) if poi.automatic]
    if len(matches) == 1:
        return matches[0].accommodation_type, matches[0].name
    if matches and len({poi.accommodation_type for poi in matches}) == 1:
        return matches[0].accommodation_type, None

    return DEFAULT


@lru_cache(maxsize=256)
def resolve_accommodation(
    latitude: float, longitude: float, minute: int
) -> AccommodationMatch | None:
    """Share live and replay results, including temporary tile failures."""
    try:
        return match_accommodation(latitude, longitude)
    except (OSError, ValueError, TypeError, AttributeError, KeyError, IndexError):
        return None
