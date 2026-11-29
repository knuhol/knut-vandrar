"""Source IDs supported by track collections and media archives."""

SINGLE_GPX_ID = "gpx:single"
TRACK_SOURCE_ID = r"(?:[1-9][0-9]*|gpx:single)"
TRACK_SOURCE_ID_PATTERN = rf"^{TRACK_SOURCE_ID}$"
COLLECTION_SOURCE_ID_PATTERN = rf"^(?:{TRACK_SOURCE_ID}|import:[0-9a-f]{{32}})$"
