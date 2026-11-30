"""Read a ZIP of browser-extension downloads through the existing bundle importer."""

from io import BytesIO
from pathlib import Path, PurePosixPath
from tempfile import TemporaryDirectory
from typing import Any
from zipfile import BadZipFile, ZipFile

from knut_vandrar_backend.tracks.bundle import BundleSource
from knut_vandrar_backend.tracks.gpx import MAX_GPX_BYTES
from knut_vandrar_backend.tracks.import_zip import MAX_EXPANDED_BYTES
from knut_vandrar_backend.tracks.service import ingest


def review_bundle(raw: bytes, data: dict[str, Any], staging: Path) -> str:
    try:
        with ZipFile(BytesIO(raw)) as archive, TemporaryDirectory() as workspace:
            root = Path(workspace)
            total = 0
            manifests = []
            seen: set[str] = set()
            for entry in archive.infolist():
                path = PurePosixPath(entry.filename)
                if entry.is_dir() or "__MACOSX" in path.parts or path.name.startswith("."):
                    continue
                if path.is_absolute() or ".." in path.parts or "\\" in entry.filename:
                    raise ValueError("Unsafe file path in the route template ZIP")
                extension = path.suffix.lower()
                if extension not in (".json", ".gpx"):
                    continue
                total += entry.file_size
                if path.name in seen or len(seen) >= 1001 or total > MAX_EXPANDED_BYTES:
                    raise ValueError("Duplicate files or expanded size limit exceeded")
                if entry.file_size > (10_000_000 if extension == ".json" else MAX_GPX_BYTES):
                    raise ValueError(f"File exceeds the size limit: {path.name}")
                seen.add(path.name)
                target = root / path.name
                target.write_bytes(archive.read(entry))
                if extension == ".json":
                    manifests.append(target)
            if len(manifests) != 1:
                raise ValueError(
                    "Include one Plotaroute JSON manifest and its GPX files in the ZIP"
                )
            source = BundleSource(manifests[0])
            if data.get("source_id", source.identifier) != source.identifier:
                raise ValueError("This ZIP belongs to a different Plotaroute export")
            data.update(source_id=source.identifier, errors={}, seen=[])
            for item in source.read(source.identifier):
                ingest(data, item, staging)
            if data["membership_complete"]:
                data["routes"] = {
                    key: data["routes"][key] for key in data["seen"] if key in data["routes"]
                }
            data["discovered"] = True
            return source.identifier
    except (BadZipFile, RuntimeError, NotImplementedError) as error:
        raise ValueError("Invalid or unsupported route template ZIP") from error
