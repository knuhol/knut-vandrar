"""Generate an oriented GPX download while preserving the original points and waypoints."""

from pathlib import Path
from xml.etree import ElementTree as ET

from knut_vandrar_backend.maps.geometry import track_bytes
from knut_vandrar_backend.tracks.gpx import NS, parse_gpx


def reverse_children(element: ET.Element, tag: str) -> None:
    children = iter(reversed(element.findall(tag)))
    # Preserve the positions of metadata and extensions interleaved with these children.
    for index, node in enumerate(element):
        if node.tag == tag:
            element[index] = next(children)


def download_gpx(files: tuple[tuple[str, bool], ...], media_root: Path) -> bytes:
    root = ET.Element(NS + "gpx", version="1.1", creator="Knut vandrar")
    waypoints = set()
    tracks = []
    for digest, reverse in files:
        stage, _ = parse_gpx(track_bytes(media_root, digest))
        for waypoint in stage.findall(NS + "wpt"):
            key = ET.tostring(waypoint)
            if key not in waypoints:
                waypoints.add(key)
                root.append(waypoint)

        paths = stage.findall(NS + "trk")
        if reverse:
            paths.reverse()
            for track in paths:
                reverse_children(track, NS + "trkseg")
                for segment in track.findall(NS + "trkseg"):
                    reverse_children(segment, NS + "trkpt")

        tracks.extend(paths)

    root.extend(tracks)
    content: bytes = ET.tostring(root, encoding="utf-8", xml_declaration=True)

    return content
