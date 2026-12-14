"""IANA timezone keys and backward-compatible links supported by hike editors and readers."""

from importlib.resources import files
from zoneinfo import ZoneInfo

# The pinned tzdata package lists its IANA keys. System zoneinfo directories may
# also contain host-specific files such as localtime and posixrules.
IANA_ZONE_NAMES = frozenset(
    files("tzdata").joinpath("zones").read_text(encoding="utf-8").splitlines()
)


def named_zone(name: str | None, names: frozenset[str] = IANA_ZONE_NAMES) -> ZoneInfo | None:
    if name is not None and name in names:
        return ZoneInfo(name)

    return None
