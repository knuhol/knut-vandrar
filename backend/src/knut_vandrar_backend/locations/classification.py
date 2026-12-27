"""Stable registry identities, independent of translated names and icons."""

from enum import StrEnum
from uuid import UUID


class Terrain(StrEnum):
    LOWLAND = "lowland"
    MOUNTAIN = "mountain"


class Waymarking(StrEnum):
    MARKED = "waymarked"
    PARTLY = "partly_waymarked"
    UNMARKED = "unmarked"


MOUNTAIN_LOCATION_TAG_ID = UUID("2c51b94f-d337-5d32-b4d7-a7db2f3a2042")
LOWLAND_LOCATION_TAG_ID = UUID("d9b1a7f0-5aae-52c1-8c5d-bd92ef41b430")
TERRAIN = {MOUNTAIN_LOCATION_TAG_ID: Terrain.MOUNTAIN, LOWLAND_LOCATION_TAG_ID: Terrain.LOWLAND}
WAYMARKING = {
    UUID("716d6426-9aa3-5b60-a948-b8d7236cace1"): Waymarking.MARKED,
    UUID("3c9d9c33-fd2a-5591-a0ef-fc9a70067c95"): Waymarking.PARTLY,
    UUID("276c1edb-dd31-5fe6-b41e-fcfb77b23316"): Waymarking.UNMARKED,
}
