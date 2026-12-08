"""Browser manifests preserve supplied itinerary metadata and report invalid inputs."""

import json
from io import BytesIO
from os import getenv
from pathlib import Path
from typing import Any
from unicodedata import normalize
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


@pytest.mark.parametrize("flagged", [True, False])
def test_archive_matches_unicode_filenames_and_ignores_apple_metadata(
    tmp_path: Path, flagged: bool
) -> None:
    manifest, data = export(tmp_path)
    data["collection"]["route_names"] = ["Trail 7A ←"]
    name = "Rövarleden – Žďár.gpx"
    data["routes"][0]["filename"] = name
    decomposed = normalize("NFD", name)
    buffer = BytesIO()
    with ZipFile(buffer, "w") as archive:
        archive.writestr(manifest.name, json.dumps(data))
        archive.writestr(decomposed, GPX)
        archive.writestr("__MACOSX/._" + decomposed, b"ignored")
        archive.writestr("._" + decomposed, b"ignored")
    raw = buffer.getvalue()
    if not flagged:
        # Model a writer that stores UTF-8 bytes but omits both filename flags.
        import struct

        unflagged = bytearray(raw)
        for signature, offset in ((b"PK\x03\x04", 6), (b"PK\x01\x02", 8)):
            start = 0
            while (index := raw.find(signature, start)) != -1:
                current = struct.unpack_from("<H", raw, index + offset)[0]
                struct.pack_into("<H", unflagged, index + offset, current & ~0x800)
                start = index + len(signature)
        raw = bytes(unflagged)
    _, stages = read_bundle(raw)
    assert [(stage.filename, stage.data) for stage in stages] == [(name, GPX)]


def test_archive_reports_normalisation_collisions_and_invalid_members(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from knut_vandrar_backend.tracks import import_zip

    def upload(*entries: tuple[str, bytes]) -> bytes:
        buffer = BytesIO()
        with ZipFile(buffer, "w") as archive:
            for name, data in entries:
                archive.writestr(name, data)
        return buffer.getvalue()

    name = "Žďár.gpx"
    with pytest.raises(ValueError, match="Ambiguous ZIP filename"):
        import_zip.read_gpx_archive(upload((name, GPX), (normalize("NFD", name), GPX)))
    with pytest.raises(ValueError, match="Unsafe ZIP file path"):
        import_zip.read_gpx_archive(upload(("../unsafe.gpx", GPX)))
    monkeypatch.setattr(import_zip, "MAX_GPX_BYTES", len(GPX) - 1)
    with pytest.raises(ValueError, match="File exceeds the size limit: Žďár.gpx"):
        import_zip.read_gpx_archive(upload((name, GPX)))


def test_supplied_rovarleden_archive_regression() -> None:
    from hashlib import sha256

    path = getenv("KV55_UNICODE_ARCHIVE")
    if not path:
        pytest.skip("Set KV55_UNICODE_ARCHIVE to the original Rövarleden + Järnsjöleden ZIP")
    title, stages = read_bundle(Path(path).read_bytes())
    assert title == "Rövarleden + Järnsjöleden"
    assert [(stage.filename, sha256(stage.data).hexdigest()) for stage in stages] == [
        ("Rövarleden.gpx", "762e7ff06307984e5e09a909a9823270f31e1f03b21b880ec6102f4f47be5cd6"),
        ("Järnsjöleden.gpx", "af7c7731ad15c0bd5aa5727ada33b8838d80520c449d827d14ba429f1600cdc9"),
    ]


def test_legacy_cp437_gpx_filename() -> None:
    from knut_vandrar_backend.tracks.import_zip import read_gpx_archive

    archive = BytesIO()
    with ZipFile(archive, "w") as output:
        output.writestr("Rovarleden.gpx", GPX)
    legacy = archive.getvalue().replace(b"Rovarleden.gpx", "Rövarleden.gpx".encode("cp437"))
    assert read_gpx_archive(legacy) == {"Rövarleden.gpx": GPX}
