"""Read the Plotaroute ZIP manifest and its GPX stages in explicit source order."""

from pathlib import Path

from knut_vandrar_backend.tracks.bundle import (
    BrowserBundle,
    RouteReference,
    read_export_json,
    validate_export,
)
from knut_vandrar_backend.tracks.gpx import endpoints
from knut_vandrar_backend.tracks.import_zip import filename_key
from knut_vandrar_backend.tracks.metadata import official_stage_identifier, template_title
from knut_vandrar_backend.tracks.service import StageUpload


def supplied_endpoints(metadata: dict[str, str]) -> tuple[str | None, str | None]:
    start, end = endpoints(metadata.get("About", ""))
    explicit_start = metadata.get("StartName", "").strip()
    explicit_end = metadata.get("EndName", "").strip()

    return explicit_start or start, explicit_end or end


def _plotaroute_stage(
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


def single_route_stage(
    filename: str, data: bytes, route: RouteReference
) -> tuple[str | None, StageUpload]:
    if filename_key(route.filename) != filename_key(Path(filename).name):
        raise ValueError("The Plotaroute JSON belongs to a different GPX file.")
    return template_title(route.metadata["RouteName"]), _plotaroute_stage(
        filename, data, route.metadata, route.source_id, route.source_order
    )


def prepare_bundle(files: dict[str, bytes]) -> tuple[str, list[StageUpload]]:
    manifests = [name for name in files if Path(name).suffix.lower() == ".json"]
    if len(manifests) != 1:
        raise ValueError("Include one Plotaroute JSON manifest and its GPX files in the ZIP")
    manifest = manifests[0]
    metadata = read_export_json(files[manifest])
    if not {"format", "version", "collection", "routes"}.intersection(metadata):
        single_route = validate_export(RouteReference, metadata)
        if len(files) != 2:
            raise ValueError("Include exactly one GPX file with the single-route Plotaroute JSON.")
        name, data = next((name, data) for name, data in files.items() if name != manifest)
        title, stage = single_route_stage(name, data, single_route)

        return title or "", [stage]

    bundle = validate_export(BrowserBundle, metadata)
    stages: list[StageUpload] = []
    errors: list[str] = []
    for _, route in bundle.ordered_routes():
        if route is None:
            errors.append("This stage has not been exported by the browser yet")
            continue
        filename = filename_key(route.filename)
        if filename not in files:
            errors.append(f"GPX file listed in the manifest is missing: {route.filename}")
            continue
        raw = files[filename]
        try:
            route.check_gpx(raw)
        except ValueError as error:
            errors.append(f"Invalid GPX {route.filename}: {error}")
            continue
        stages.append(
            _plotaroute_stage(
                filename,
                raw,
                {**route.metadata, "url": f"https://www.plotaroute.com/route/{route.source_id}"},
                route.source_id,
                route.source_order,
            )
        )
    if errors:
        raise ValueError("; ".join(errors[:10]))

    return bundle.collection_title, stages
