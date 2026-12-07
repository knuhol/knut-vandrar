"""Read the Plotaroute ZIP manifest and its GPX stages in explicit source order."""

from io import BytesIO
from pathlib import Path, PurePosixPath
from tempfile import TemporaryDirectory
from zipfile import BadZipFile, ZipFile

from knut_vandrar_backend.tracks.bundle import BundleSource
from knut_vandrar_backend.tracks.gpx import MAX_GPX_BYTES, clean_name, endpoints
from knut_vandrar_backend.tracks.import_zip import MAX_EXPANDED_BYTES
from knut_vandrar_backend.tracks.service import StageUpload


def supplied_endpoints(metadata: dict[str, str]) -> tuple[str | None, str | None]:
    start, end = endpoints(metadata.get("About", ""))
    explicit_start = metadata.get("StartName", "").strip()
    explicit_end = metadata.get("EndName", "").strip()
    return explicit_start or start, explicit_end or end


def read_bundle(raw: bytes) -> tuple[str, list[StageUpload]]:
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
            header, *routes = source.read(source.identifier)
            errors = [item["error"] for item in routes if "error" in item]
            if errors:
                raise ValueError("; ".join(errors[:10]))
            stages = []
            for item in routes:
                metadata = item["metadata"]
                start, end = supplied_endpoints(metadata)
                stages.append(
                    StageUpload(
                        Path(item["path"]).read_bytes(),
                        clean_name(metadata["RouteName"]),
                        metadata.get("StageNumber") or None,
                        start,
                        end,
                        filename=Path(item["path"]).name,
                    )
                )
            return header["collection_name"], stages
    except (BadZipFile, RuntimeError, NotImplementedError) as error:
        raise ValueError("Invalid or unsupported route template ZIP") from error
