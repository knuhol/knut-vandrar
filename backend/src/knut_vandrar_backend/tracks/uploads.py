"""Parse explicitly selected route uploads before persisting a template."""

import base64
import binascii
from dataclasses import dataclass, replace
from typing import Literal

from pydantic import BaseModel, Field

from knut_vandrar_backend.maps.geometry import segments
from knut_vandrar_backend.tracks.admin_bundle import prepare_bundle, single_route_stage
from knut_vandrar_backend.tracks.bundle import RouteReference, read_export_json, validate_export
from knut_vandrar_backend.tracks.gpx import NS, parse_gpx
from knut_vandrar_backend.tracks.import_zip import MAX_ARCHIVE_BYTES, read_gpx_archive
from knut_vandrar_backend.tracks.metadata import template_title
from knut_vandrar_backend.tracks.service import StageUpload

Orientation = Literal["preserve", "reverse"]


class RouteFile(BaseModel):
    filename: str = Field(min_length=1, max_length=255)
    content: str = Field(min_length=1, max_length=47_000_000)

    metadata: str | None = Field(default=None, max_length=1_000_000)

    def decode(self) -> bytes:
        try:
            return base64.b64decode(self.content, validate=True)
        except (ValueError, binascii.Error) as exc:
            raise ValueError("Upload a valid file.") from exc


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
    title = None
    if name:
        title = template_title(name)

    return StageUpload(data, filename=filename), title


def stage_from_gpx(filename: str, data: bytes) -> StageUpload:
    return _read_stage(filename, data)[0]


def prepare_template(filename: str, data: bytes, metadata: str | None = None) -> PreparedTemplate:
    if len(data) > MAX_ARCHIVE_BYTES:
        raise ValueError("Planning upload exceeds 35 MB.")
    if filename.lower().endswith(".gpx"):
        if metadata:
            route = validate_export(RouteReference, read_export_json(metadata))
            title, stage = single_route_stage(filename, data, route)
        else:
            stage, title = _read_stage(filename, data)

        return PreparedTemplate(filename, title or "", [stage], title)
    if not filename.lower().endswith(".zip"):
        raise ValueError("Upload a GPX file or a ZIP of GPX stages.")
    if metadata:
        raise ValueError("For a ZIP, include Plotaroute metadata in the archive.")

    files = read_gpx_archive(data, allow_manifest=True)
    if any(name.lower().endswith(".json") for name in files):
        name, stages = prepare_bundle(files)

        return PreparedTemplate(filename, name, stages, name)

    parts = [_read_stage(name, raw) for name, raw in files.items()]
    stages = [stage for stage, _ in parts]

    title = None
    if len(parts) == 1:
        title = parts[0][1]

    return PreparedTemplate(filename, title or "", stages, title)
