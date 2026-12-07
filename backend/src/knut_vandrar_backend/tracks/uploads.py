"""Parse explicitly selected route uploads before persisting a template."""

from io import BytesIO
from pathlib import PurePosixPath
from zipfile import BadZipFile, ZipFile

from knut_vandrar_backend.tracks.admin_bundle import read_bundle
from knut_vandrar_backend.tracks.gpx import NS, clean_name, parse_gpx
from knut_vandrar_backend.tracks.import_zip import MAX_ARCHIVE_BYTES, ordered_gpx
from knut_vandrar_backend.tracks.service import StageUpload


def stage_from_gpx(filename: str, data: bytes) -> StageUpload:
    root, _ = parse_gpx(data)
    name = root.findtext(f"{NS}metadata/{NS}name") or root.findtext(f"{NS}trk/{NS}name")
    return StageUpload(data, clean_name(name or PurePosixPath(filename).stem)[:300])


def template_upload(filename: str, data: bytes) -> tuple[str, list[StageUpload]]:
    if len(data) > MAX_ARCHIVE_BYTES:
        raise ValueError("Planning upload exceeds 35 MB.")
    if filename.lower().endswith(".gpx"):
        stage = stage_from_gpx(filename, data)
        return stage.name or "Route", [stage]
    if not filename.lower().endswith(".zip"):
        raise ValueError("Upload a GPX file or a ZIP of GPX stages.")
    try:
        with ZipFile(BytesIO(data)) as archive:
            has_manifest = any(
                PurePosixPath(name).suffix.lower() == ".json" for name in archive.namelist()
            )
    except BadZipFile as exc:
        raise ValueError("Invalid GPX ZIP.") from exc
    if has_manifest:
        return read_bundle(data)
    return PurePosixPath(filename).stem[:300], [
        stage_from_gpx(name, raw) for name, raw in ordered_gpx(data)
    ]
