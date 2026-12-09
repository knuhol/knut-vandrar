"""Parse explicitly selected route uploads before persisting a template."""

from dataclasses import dataclass, replace
from pathlib import PurePosixPath
from typing import Literal

from knut_vandrar_backend.maps.geometry import segments
from knut_vandrar_backend.tracks.admin_bundle import plotaroute_stage, prepare_bundle
from knut_vandrar_backend.tracks.bundle import RouteReference
from knut_vandrar_backend.tracks.gpx import NS, parse_gpx
from knut_vandrar_backend.tracks.import_zip import MAX_ARCHIVE_BYTES, filename_key, read_gpx_archive
from knut_vandrar_backend.tracks.metadata import template_title
from knut_vandrar_backend.tracks.service import StageUpload

Orientation = Literal["preserve", "reverse"]


@dataclass(frozen=True)
class PreparedTemplate:
    filename: str
    name: str
    stages: list[StageUpload]
    authored_title: str | None = None
    overlapping_recordings: bool = False

    def __post_init__(self) -> None:
        for stage in self.stages:
            segments(stage.data)

    def oriented(self, orientation: Orientation) -> list[StageUpload]:
        if orientation == "preserve":
            return self.stages
        return [
            replace(
                stage, start=stage.end, end=stage.start, reverse_geometry=not stage.reverse_geometry
            )
            for stage in reversed(self.stages)
        ]


def _read_stage(filename: str, data: bytes) -> tuple[StageUpload, str | None]:
    root, _ = parse_gpx(data)
    name = root.findtext(f"{NS}metadata/{NS}name") or root.findtext(f"{NS}trk/{NS}name")
    return StageUpload(data, filename=filename), template_title(name) if name else None


def stage_from_gpx(filename: str, data: bytes) -> StageUpload:
    return _read_stage(filename, data)[0]


def prepare_template(filename: str, data: bytes, metadata: str | None = None) -> PreparedTemplate:
    if len(data) > MAX_ARCHIVE_BYTES:
        raise ValueError("Planning upload exceeds 35 MB.")
    if filename.lower().endswith(".gpx"):
        stage, title = _read_stage(filename, data)
        if metadata:
            route = RouteReference.model_validate_json(metadata)
            if filename_key(route.filename) != filename_key(PurePosixPath(filename).name):
                raise ValueError("The Plotaroute JSON belongs to a different GPX file.")
            title = template_title(route.metadata["RouteName"])
            stage = plotaroute_stage(
                filename, data, route.metadata, route.source_id, route.source_order
            )
        return PreparedTemplate(filename, title or "", [stage], title)
    if not filename.lower().endswith(".zip"):
        raise ValueError("Upload a GPX file or a ZIP of GPX stages.")
    if metadata:
        raise ValueError("For a ZIP, include Plotaroute metadata in the archive.")
    files = read_gpx_archive(data, allow_manifest=True)
    if any(PurePosixPath(name).suffix.lower() == ".json" for name in files):
        name, stages = prepare_bundle(files)
        return PreparedTemplate(filename, name, stages, name)
    parts = [_read_stage(name, raw) for name, raw in files.items()]
    stages = [stage for stage, _ in parts]
    title = parts[0][1] if len(parts) == 1 else None
    return PreparedTemplate(filename, title or "", stages, title)
