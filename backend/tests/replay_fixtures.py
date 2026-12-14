"""Generate Garmin-format fixtures without using recorded locations."""

from collections.abc import Iterable
from datetime import datetime


def synthetic_kml(points: Iterable[tuple[datetime, float, float]]) -> bytes:
    placemarks = []
    for index, (instant, longitude, latitude) in enumerate(points):
        fields = {
            "Id": f"synthetic-fix-{index}",
            "Time UTC": instant.isoformat(),
            "Valid GPS Fix": "True",
            "Latitude": latitude,
            "Longitude": longitude,
            "Event": "Tracking message received.",
        }
        data = "".join(
            f'<Data name="{name}"><value>{value}</value></Data>' for name, value in fields.items()
        )
        placemarks.append(f"<Placemark><ExtendedData>{data}</ExtendedData></Placemark>")

    return (
        '<kml xmlns="http://www.opengis.net/kml/2.2"><Document>'
        + "".join(placemarks)
        + "</Document></kml>"
    ).encode()
