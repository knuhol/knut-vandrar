"""Track parsing and explicitly authored endpoint metadata."""

from pathlib import Path
from xml.etree import ElementTree as ET

import pytest

from knut_vandrar_backend.tracks.admin_bundle import supplied_endpoints
from knut_vandrar_backend.tracks.bundle import collection_id
from knut_vandrar_backend.tracks.download import reverse_children
from knut_vandrar_backend.tracks.gpx import endpoints, normalize, store, track_path

GPX = b"""<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1">
<wpt lat="59" lon="15"><name>Water</name><sym>Drinking Water</sym></wpt>
<trk><name>Trail 7A \xe2\x86\x90</name><trkseg>
<trkpt lat="59" lon="15"><ele>123</ele><time>2026-11-19T00:00:00Z</time></trkpt>
<trkpt lat="60" lon="16"><ele>234</ele></trkpt></trkseg></trk></gpx>"""


def test_gpx_preserves_geometry_and_pois_and_ignores_export_time(tmp_path: Path) -> None:
    result, details = normalize(GPX, "Trail 7A ←")
    second, _ = normalize(GPX.replace(b"2026-11-19", b"2026-11-20"), "Trail 7A ←")
    assert result == second
    assert b"123" in result and b"234" in result
    assert b"time>" not in result and "←" not in result.decode()
    assert details["point_count"] == 2 and details["pois"][0]["sym"] == "Drinking Water"
    digest = store(tmp_path, result)
    assert store(tmp_path, result) == digest
    assert track_path(tmp_path, digest).read_bytes() == result
    with pytest.raises(ValueError):
        normalize(GPX.replace(b'lat="60"', b'lat="nan"'), "Trail")
    with pytest.raises(ValueError):
        normalize(b"<!DOCTYPE x><gpx/>", "Trail")


@pytest.mark.parametrize(
    ("description", "expected"),
    [
        ("Gillersklack - Kloten", ("Gillersklack", "Kloten")),
        ("A - B - C", (None, None)),
        (" - B", (None, None)),
        ("A-B", (None, None)),
        ("", (None, None)),
    ],
    ids=[
        "two-place-names",
        "ambiguous-extra-separator",
        "missing-start",
        "missing-separator-spaces",
        "empty-description",
    ],
)
def test_endpoint_parsing(description: str, expected: tuple[str | None, str | None]) -> None:
    assert endpoints(description) == expected


def test_collection_input_validation() -> None:
    assert collection_id("https://www.plotaroute.com/routecollection/20512") == "20512"
    with pytest.raises(ValueError):
        collection_id("https://example.com/20512")


@pytest.mark.parametrize(
    ("metadata", "expected"),
    [
        ({"About": "Notes start - Notes finish"}, ("Notes start", "Notes finish")),
        ({"RouteName": "Title start - Title finish ←"}, (None, None)),
        ({"About": "A - B - C"}, (None, None)),
        (
            {"About": "A - B", "StartName": "Explicit start", "EndName": "Explicit end"},
            ("Explicit start", "Explicit end"),
        ),
        ({"About": "A - B", "StartName": "Explicit start"}, ("Explicit start", "B")),
    ],
)
def test_stage_labels_only_use_supplied_metadata(
    metadata: dict[str, str],
    expected: tuple[str | None, str | None],
) -> None:
    assert supplied_endpoints(metadata) == expected


def test_reversing_points_preserves_interleaved_extensions() -> None:
    segment = ET.fromstring("<trkseg><trkpt>first</trkpt><extensions/><trkpt>last</trkpt></trkseg>")
    first, extensions, last = segment

    reverse_children(segment, "trkpt")

    assert list(segment) == [last, extensions, first]
