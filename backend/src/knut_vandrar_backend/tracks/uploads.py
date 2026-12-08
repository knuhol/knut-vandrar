"""Parse explicitly selected route uploads before persisting a template."""

from io import BytesIO
from pathlib import PurePosixPath
from zipfile import BadZipFile, ZipFile

from knut_vandrar_backend.tracks.admin_bundle import read_bundle
from knut_vandrar_backend.tracks.gpx import NS, clean_name, parse_gpx
from knut_vandrar_backend.tracks.import_zip import MAX_ARCHIVE_BYTES, ordered_gpx
from knut_vandrar_backend.tracks.service import StageUpload


def _read_stage(filename: str, data: bytes) -> tuple[StageUpload, str | None]:
    root, _ = parse_gpx(data)
    name = root.findtext(f"{NS}metadata/{NS}name") or root.findtext(f"{NS}trk/{NS}name")
    title = clean_name(name)[:300] if name else None
    fallback = clean_name(PurePosixPath(filename).stem)[:300]
    return StageUpload(data, title or fallback, filename=filename), title or None


def stage_from_gpx(filename: str, data: bytes) -> StageUpload:
    return _read_stage(filename, data)[0]


def template_upload(filename: str, data: bytes) -> tuple[str, list[StageUpload], str | None]:
    if len(data) > MAX_ARCHIVE_BYTES:
        raise ValueError("Planning upload exceeds 35 MB.")
    if filename.lower().endswith(".gpx"):
        stage, title = _read_stage(filename, data)
        return stage.name or "Route", [stage], title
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
        name, stages = read_bundle(data)
        return name, stages, name
    parts = [_read_stage(name, raw) for name, raw in ordered_gpx(data, archive_order=True)]
    stages = [stage for stage, _ in parts]
    title = parts[0][1] if len(parts) == 1 else None
    return PurePosixPath(filename).stem[:300], stages, title
