"""Track parsing and restartable editorial review, without network or Docker."""

from pathlib import Path
from typing import Any

import pytest

from knut_vandrar_backend.tracks.bundle import collection_id
from knut_vandrar_backend.tracks.gpx import endpoints, normalize, store, track_path
from knut_vandrar_backend.tracks.service import ingest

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
    ("notes", "title", "expected"),
    [
        (
            "Notes start - Notes finish",
            "Title start - Title finish",
            ("Notes start", "Notes finish"),
        ),
        ("", "Title start - Title finish ←", ("Title start", "Title finish")),
        ("Other notes without endpoints", "Start - Finish", ("Start", "Finish")),
        ("A - B - C", "Start - Finish", ("Start", "Finish")),
        ("", "Ordinary route title", (None, None)),
        ("", "A - B - C", (None, None)),
        ("", " - Finish", (None, None)),
        ("", "Start - ", (None, None)),
        ("", "Start - Finish\nExtra text", (None, None)),
        ("", "Start - Finish\rExtra text", (None, None)),
    ],
    ids=[
        "notes-override-title",
        "title-with-direction-arrow",
        "notes-without-endpoints",
        "ambiguous-notes-use-title",
        "title-without-endpoints",
        "ambiguous-title",
        "missing-start",
        "missing-finish",
        "multiline-title",
        "carriage-return-in-title",
    ],
)
def test_endpoint_notes_take_priority_then_title_fallback(
    tmp_path: Path,
    notes: str,
    title: str,
    expected: tuple[str | None, str | None],
) -> None:
    path = tmp_path / "route.gpx"
    path.write_bytes(GPX)
    data: dict[str, Any] = {"routes": {}, "seen": [], "errors": {}}
    item = {
        "source_id": "1",
        "source_order": 0,
        "path": str(path),
        "metadata": {"RouteName": title, "About": notes},
    }
    ingest(data, item, tmp_path / "staging")
    route = data["routes"]["1"]
    assert (route["details"]["start"], route["details"]["end"]) == expected
    route["overrides"] = {"start": "Manual correction", "order": 999}
    ingest(data, item, tmp_path / "staging")
    assert data["routes"]["1"]["overrides"] == {"start": "Manual correction"}
    assert data["routes"]["1"]["details"]["source_order"] == 0
