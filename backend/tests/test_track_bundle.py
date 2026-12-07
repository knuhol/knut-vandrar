"""Browser manifests preserve supplied itinerary metadata and report invalid inputs."""

import json
from io import BytesIO
from pathlib import Path
from typing import Any
from zipfile import ZipFile

import pytest

from knut_vandrar_backend.tracks.admin_bundle import read_bundle
from knut_vandrar_backend.tracks.bundle import BundleSource

GPX = b'<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Trail 7A</name><trkseg><trkpt lat="59" lon="15"><ele>100</ele></trkpt><trkpt lat="60" lon="16"><ele>110</ele></trkpt></trkseg></trk></gpx>'


def export(directory: Path) -> tuple[Path, dict[str, Any]]:
    manifest = directory / "plotaroute-20512.json"
    data = {
        "format": "knut-vandrar-plotaroute",
        "version": 1,
        "collection": {
            "id": "20512",
            "url": "https://www.plotaroute.com/routecollection/20512",
            "name": "Trail",
            "route_names": ["Trail 7A ←", "Trail 8 ←"],
        },
        "routes": [
            {
                "source_id": "123",
                "source_order": 0,
                "filename": "Trail 7A (1).gpx",
                "metadata": {"RouteName": "Trail 7A ←", "About": "Start - Finish"},
            }
        ],
    }
    manifest.write_text(json.dumps(data))
    (directory / "Trail 7A (1).gpx").write_bytes(GPX)
    return manifest, data


def bundle_zip(manifest: Path, data: dict[str, Any]) -> bytes:
    output = BytesIO()
    with ZipFile(output, "w") as archive:
        archive.writestr(manifest.name, json.dumps(data))
        for route in data["routes"]:
            file = manifest.parent / route["filename"]
            archive.write(file, file.name)
    return output.getvalue()


def test_incomplete_bundle_rejects_the_import(tmp_path: Path) -> None:
    manifest, data = export(tmp_path)
    with pytest.raises(ValueError, match="has not been exported"):
        read_bundle(bundle_zip(manifest, data))


def test_direct_import_keeps_explicit_metadata_and_raw_bytes(tmp_path: Path) -> None:
    manifest, data = export(tmp_path)
    data["collection"]["route_names"] = ["Trail 7A ←"]
    data["routes"][0]["metadata"].update(StageNumber="17B", StartName="East", EndName="West")
    title, stages = read_bundle(bundle_zip(manifest, data))
    assert title == "Trail"
    assert len(stages) == 1
    stage = stages[0]
    assert (stage.number, stage.start, stage.end) == ("17B", "East", "West")
    assert stage.data == GPX


@pytest.mark.parametrize(
    "filename",
    ["../outside.gpx", "/tmp/outside.gpx", "..\\outside.gpx"],
    ids=["parent-directory-traversal", "absolute-path", "windows-directory-traversal"],
)
def test_bundle_rejects_unsafe_filenames(tmp_path: Path, filename: str) -> None:
    manifest, data = export(tmp_path)
    data["routes"][0]["filename"] = filename
    manifest.write_text(json.dumps(data))
    with pytest.raises(ValueError, match="plain filename"):
        BundleSource(manifest)


def test_bundle_rejects_duplicate_source_ids_and_wrong_collection(tmp_path: Path) -> None:
    manifest, data = export(tmp_path)
    with pytest.raises(ValueError, match="differs"):
        list(BundleSource(manifest).read("999"))
    data["routes"].append(data["routes"][0])
    manifest.write_text(json.dumps(data))
    with pytest.raises(ValueError, match="Duplicate"):
        BundleSource(manifest)


def test_bundle_reports_missing_symlink_and_wrong_gpx_without_losing_other_records(
    tmp_path: Path,
) -> None:
    manifest, _ = export(tmp_path)
    source = BundleSource(manifest)
    path = tmp_path / "Trail 7A (1).gpx"
    path.unlink()
    assert "error" in list(source.read("20512"))[1]
    other = tmp_path / "other.gpx"
    other.write_bytes(GPX)
    path.symlink_to(other)
    assert "error" in list(source.read("20512"))[1]
    path.unlink()
    path.write_bytes(GPX.replace(b"Trail 7A", b"Wrong route"))
    assert "differs" in list(source.read("20512"))[1]["error"]


def test_bundle_reads_source_positions_even_when_export_records_are_unordered(
    tmp_path: Path,
) -> None:
    manifest, data = export(tmp_path)
    (tmp_path / "Trail 8.gpx").write_bytes(GPX.replace(b"Trail 7A", b"Trail 8"))
    data["routes"].insert(
        0,
        {
            "source_id": "124",
            "source_order": 1,
            "filename": "Trail 8.gpx",
            "metadata": {"RouteName": "Trail 8 ←"},
        },
    )
    manifest.write_text(json.dumps(data))
    records = list(BundleSource(manifest).read("20512"))[1:]
    assert [record["source_id"] for record in records] == ["123", "124"]
    assert [record["source_order"] for record in records] == [0, 1]
