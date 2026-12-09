"""Read the Plotaroute ZIP manifest and its GPX stages in explicit source order."""

from pathlib import Path
from tempfile import TemporaryDirectory

from knut_vandrar_backend.tracks.bundle import BundleSource
from knut_vandrar_backend.tracks.gpx import endpoints
from knut_vandrar_backend.tracks.import_zip import read_gpx_archive
from knut_vandrar_backend.tracks.metadata import official_stage_identifier
from knut_vandrar_backend.tracks.service import StageUpload


def supplied_endpoints(metadata: dict[str, str]) -> tuple[str | None, str | None]:
    start, end = endpoints(metadata.get("About", ""))
    explicit_start = metadata.get("StartName", "").strip()
    explicit_end = metadata.get("EndName", "").strip()
    return explicit_start or start, explicit_end or end


def plotaroute_stage(
    filename: str, data: bytes, metadata: dict[str, str], source_id: str, source_order: int
) -> StageUpload:
    start, end = supplied_endpoints(metadata)
    number = metadata.get("StageNumber", "").strip() or official_stage_identifier(
        metadata["RouteName"]
    )
    return StageUpload(
        data,
        number,
        start,
        end,
        filename=filename,
        source_id=source_id,
        source_order=source_order,
        source_metadata=metadata,
    )


def read_bundle(raw: bytes) -> tuple[str, list[StageUpload]]:
    return prepare_bundle(read_gpx_archive(raw, allow_manifest=True))


def prepare_bundle(files: dict[str, bytes]) -> tuple[str, list[StageUpload]]:
    manifests = [name for name in files if Path(name).suffix.lower() == ".json"]
    if len(manifests) != 1:
        raise ValueError("Include one Plotaroute JSON manifest and its GPX files in the ZIP")
    with TemporaryDirectory() as workspace:
        root = Path(workspace)
        for name, data in files.items():
            (root / name).write_bytes(data)
        source = BundleSource(root / manifests[0])
        header, *routes = source.read(source.identifier)
        errors = [item["error"] for item in routes if "error" in item]
        if errors:
            raise ValueError("; ".join(errors[:10]))
        stages = []
        for item in routes:
            path = Path(item["path"])
            stages.append(
                plotaroute_stage(
                    path.name,
                    path.read_bytes(),
                    item["metadata"],
                    item["source_id"],
                    item["source_order"],
                )
            )
        return str(header["collection_name"]), stages
