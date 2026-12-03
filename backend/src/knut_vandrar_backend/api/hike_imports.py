"""Review a hike source before committing it to a draft."""

import base64
import hashlib
import math
import xml.etree.ElementTree as ET
from collections.abc import Iterable
from datetime import UTC, datetime
from decimal import Decimal
from itertools import pairwise
from typing import Any, Literal
from uuid import UUID, uuid4
from xml.etree.ElementTree import ParseError
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from tzfpy import get_tzs

from knut_vandrar_backend.api.hikes import DatabaseSession, publication_revision
from knut_vandrar_backend.maps.geometry import distance, segments, track_segments
from knut_vandrar_backend.models.enums import (
    HikeStatus,
    LocationKind,
    RouteScope,
)
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.location import HikingLocation, LocationTranslation
from knut_vandrar_backend.models.track import TrackCollection, TrackRoute
from knut_vandrar_backend.models.tracking import GarminPoint
from knut_vandrar_backend.overnights.service import reconcile as reconcile_overnights
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.stages.service import reconcile as reconcile_stages
from knut_vandrar_backend.tracking.discovery import lock_tracking, prepare_start
from knut_vandrar_backend.tracking.garmin import Fix, parse_kml, utc
from knut_vandrar_backend.tracking.replay import active_replay_id
from knut_vandrar_backend.tracking.routes import compiled_route
from knut_vandrar_backend.tracking.statistics import tracking_totals
from knut_vandrar_backend.tracking.store import tracked_fixes
from knut_vandrar_backend.tracks.gpx import (
    MAX_GPX_BYTES,
    NS,
    endpoints,
    normalize,
    parse_gpx,
    recording_time,
    store,
    track_path,
)
from knut_vandrar_backend.tracks.import_zip import (
    MAX_ARCHIVE_BYTES,
    MAX_ARCHIVE_FILES,
    MAX_EXPANDED_BYTES,
    ordered_gpx,
)
from knut_vandrar_backend.tracks.recorded_route import optimise_recording
from knut_vandrar_backend.tracks.selection import lock_replacement, set_selected_collection
from knut_vandrar_backend.translations.core import unique_slug
from knut_vandrar_backend.translations.public import publication_translation_blockers

router = APIRouter(prefix="/api/hike-imports", tags=["hike imports"])


class SourcePreview(BaseModel):
    source: Literal["planning", "recorded", "mapshare"]
    title: str | None = None
    filenames: list[str] = Field(default_factory=list)
    timestamp_order_conflict: bool = False
    location_ids: list[UUID] = Field(default_factory=list)
    time_zones: list[str] = Field(default_factory=list)
    point_count: int
    distance_km: float | None = None
    ascent_m: int | None = None
    start_at: datetime | None = None
    end_at: datetime | None = None


def route_time_zones(points: Iterable[list[float]]) -> list[str]:
    zones = {
        zone
        for point in points
        for zone in get_tzs(point[0], point[1])
        if not zone.startswith("Etc/")
    }
    return sorted(zones)


def analyse_gpx(data: bytes, role: Literal["planning", "recorded"] | None) -> SourcePreview:
    root, points = parse_gpx(data)
    return analyse_track(root, points, role)


def analyse_track(
    root: ET.Element, points: list[ET.Element], role: Literal["planning", "recorded"] | None
) -> SourcePreview:
    lines = track_segments(root, include_elevation=True)
    if role is None:
        if "plotaroute" in root.get("creator", "").lower() or not any(
            point.findtext(NS + "time") for point in points
        ):
            role = "planning"
        else:
            role = "recorded"
    timestamps = (
        [stamp for point in points if (stamp := recording_time(point)) is not None]
        if role == "recorded"
        else []
    )
    ascent = None
    if all(len(point) == 3 for line in lines for point in line):
        ascent = round(sum(max(0, b[2] - a[2]) for line in lines for a, b in pairwise(line)))
    name = root.findtext(f"{NS}trk/{NS}name")
    return SourcePreview(
        time_zones=route_time_zones(point for line in lines for point in line),
        source=role,
        title=name,
        point_count=len(points),
        distance_km=sum(distance(a, b) for line in lines for a, b in pairwise(line)) / 1000,
        ascent_m=ascent,
        start_at=min(timestamps, default=None),
        end_at=max(timestamps, default=None),
    )


def preview_archive(data: bytes, role: Literal["planning", "recorded"]) -> SourcePreview:
    files = ordered_gpx(data)
    previews = [analyse_gpx(raw, role) for _, raw in files]
    starts = [preview.start_at for preview in previews if preview.start_at]
    ends = [preview.end_at for preview in previews if preview.end_at]
    return SourcePreview(
        source=role,
        title=previews[0].title,
        filenames=[name for name, _ in files],
        time_zones=sorted({zone for preview in previews for zone in preview.time_zones}),
        point_count=sum(item.point_count for item in previews),
        distance_km=sum(item.distance_km or 0 for item in previews),
        ascent_m=sum(item.ascent_m or 0 for item in previews)
        if all(item.ascent_m is not None for item in previews)
        else None,
        start_at=min(starts, default=None),
        end_at=max(ends, default=None),
        timestamp_order_conflict=any(
            a.end_at and b.start_at and a.end_at > b.start_at for a, b in pairwise(previews)
        ),
    )


@router.post("/preview")
async def preview_source(
    request: Request,
    db: DatabaseSession,
    role: Literal["planning", "recorded", "mapshare"] | None = None,
    archive: bool = False,
) -> SourcePreview:
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > (MAX_ARCHIVE_BYTES if archive else MAX_GPX_BYTES):
            raise HTTPException(413, "The upload is too large")
        data.extend(chunk)
    try:
        if archive:
            if role not in ("planning", "recorded"):
                raise ValueError("Upload a ZIP as a route template or an actual route")
            return preview_archive(bytes(data), role)
        if role == "mapshare" or (role is None and b"<kml" in data[:4096]):
            fixes = [fix for fix in parse_kml(bytes(data)) if fix.data["valid"]]
            if not fixes:
                raise ValueError("The inReach tracking export contains no valid points")
            return SourcePreview(
                source="mapshare",
                time_zones=route_time_zones(fix.data["coordinates"] for fix in fixes),
                point_count=len(fixes),
                start_at=fixes[0].recorded_at,
                end_at=fixes[-1].recorded_at,
            )
        preview = analyse_gpx(bytes(data), role)
        if preview.source == "planning":
            normalized, _ = normalize(bytes(data), preview.title or "")
            digests = [hashlib.sha256(content).hexdigest() for content in (normalized, data)]
            preview.location_ids = list(
                db.scalars(
                    select(TrackCollection.location_id)
                    .join(TrackRoute, TrackRoute.collection_id == TrackCollection.id)
                    .where(TrackCollection.location_id.is_not(None), TrackRoute.digest.in_(digests))
                    .distinct()
                )
            )
        return preview
    except (ValueError, ParseError, FileNotFoundError) as error:
        raise HTTPException(
            422,
            "Selected trail file is missing"
            if isinstance(error, FileNotFoundError)
            else str(error),
        ) from error


class ImportFile(BaseModel):
    name: str = Field(max_length=300)
    role: Literal["planning", "recorded", "mapshare"]
    archive: bool = False
    content: str = Field(max_length=(MAX_ARCHIVE_BYTES + 2) // 3 * 4)


class HikeImport(BaseModel):
    use_recorded_route: bool = False
    confirm_template_replacement: bool = Field(
        default=False,
        description="Acknowledge that replacing the template clears all stage results.",
    )
    time_zone: str | None = Field(default=None, max_length=64)
    request_id: UUID | None = None
    title: str = Field(default="", max_length=240)
    status: Literal["planned", "completed"] = "planned"
    files: list[ImportFile] = Field(default_factory=list, max_length=64)
    collection_id: UUID | None = None
    route_ids: list[UUID] = Field(default_factory=list)
    location_id: UUID | None = None
    location_name: str = Field(default="", max_length=200)


type RouteInput = tuple[str, dict[str, Any]]
type Recording = tuple[bytes, SourcePreview]
type ObservationRole = Literal["recorded", "mapshare"]


class ImportedHike(BaseModel):
    id: UUID


class ObservationImport(BaseModel):
    source: ObservationRole
    applied: int = 0
    duplicates: int = 0
    outside_cutoff: int = 0
    unusable: int = 0
    suppressed: bool = False
    totals_updated: bool = False


class HikeSourceImport(ImportedHike):
    observations: list[ObservationImport] = Field(default_factory=list)
    template_applied: bool = False
    duplicate_submission: bool = False


def resolve_location(db: Session, hike: Hike, payload: HikeImport) -> TrackCollection | None:
    collection = (
        db.get(
            TrackCollection,
            payload.collection_id,
            with_for_update={"read": True, "key_share": True},
        )
        if payload.collection_id
        else None
    )
    if payload.route_ids and not collection:
        raise ValueError("Select the owning trail route template")
    if payload.collection_id and (not collection or collection.hike_id):
        raise ValueError("Select an existing trail route template")
    if (
        collection
        and hike.location_id
        and hike.status != HikeStatus.PLANNED
        and not payload.location_id
        and collection.location_id not in (None, hike.location_id)
    ):
        raise ValueError("The selected route template belongs to a different location")
    if payload.location_id:
        if collection and collection.location_id not in (None, payload.location_id):
            raise ValueError("The selected route template belongs to a different location")
        if (
            db.get(
                HikingLocation,
                payload.location_id,
                with_for_update={"read": True, "key_share": True},
            )
            is None
        ):
            raise ValueError("Unknown location")
        hike.location_id = payload.location_id
    elif payload.location_name.strip():
        if collection and collection.location_id is not None:
            raise ValueError("Choose an unattached route template when creating a new hiking area")
        name = payload.location_name.strip()
        location = HikingLocation(kind=LocationKind.AREA)
        db.add(location)
        db.flush()
        db.add(
            LocationTranslation(
                location_id=location.id,
                locale_code="en",
                name=name,
            )
        )
        hike.location_id = location.id
    return collection


def selected_sources(
    db: Session, hike: Hike, payload: HikeImport
) -> tuple[list[SourcePreview], list[RouteInput], UUID | None]:
    collection = resolve_location(db, hike, payload)
    analysed = []
    routes = []
    reusable = None
    if collection:
        if collection.location_id is not None:
            hike.location_id = collection.location_id
        query = select(TrackRoute).where(TrackRoute.collection_id == collection.id)
        if payload.route_ids:
            query = query.where(TrackRoute.id.in_(payload.route_ids))
        selected = list(db.scalars(query))
        if payload.route_ids and len(set(payload.route_ids)) != len(selected):
            raise ValueError("Selected files do not belong to the route template")
        if not payload.route_ids or len(selected) == db.scalar(
            select(func.count())
            .select_from(TrackRoute)
            .where(TrackRoute.collection_id == collection.id)
        ):
            reusable = collection.id
        for route in selected:
            analysed.append(
                analyse_gpx(track_path(settings.media_root, route.digest).read_bytes(), "planning")
            )
            routes.append((route.digest, {**route.details, **route.overrides}))
        routes.sort(key=lambda item: item[1]["source_order"])
    return analysed, routes, reusable


class TrailTimeZoneRequest(BaseModel):
    collection_id: UUID
    route_ids: list[UUID] = Field(default_factory=list)


class TrailTimeZonePreview(BaseModel):
    time_zones: list[str]


@router.post("/preview-trail")
def preview_trail(payload: TrailTimeZoneRequest, db: DatabaseSession) -> TrailTimeZonePreview:
    try:
        sources, _, _ = selected_sources(db, Hike(), HikeImport(**payload.model_dump()))
    except (ValueError, FileNotFoundError) as error:
        raise HTTPException(422, "Unable to read the selected route template") from error
    return TrailTimeZonePreview(
        time_zones=sorted({zone for source in sources for zone in source.time_zones})
    )


def uploaded_files(payload: HikeImport) -> Iterable[tuple[ImportFile, str, bytes]]:
    remaining_parts = MAX_ARCHIVE_FILES
    remaining_bytes = MAX_EXPANDED_BYTES
    for file in payload.files:
        if file.archive:
            if file.role == "mapshare":
                raise ValueError("Upload inReach tracking as a Garmin MapShare KML export")
            parts = ordered_gpx(
                base64.b64decode(file.content, validate=True),
                max_files=remaining_parts,
                max_bytes=remaining_bytes,
            )
        else:
            parts = [(file.name, file.content.encode())]
        for name, raw in parts:
            remaining_parts -= 1
            remaining_bytes -= len(raw)
            if remaining_parts < 0 or remaining_bytes < 0:
                raise ValueError("The import exceeds the combined file or size limit")
            yield file, name, raw


def analyse_uploads(
    payload: HikeImport, analysed: list[SourcePreview], routes: list[RouteInput]
) -> tuple[list[Recording], dict[ObservationRole, list[Fix]], dict[ObservationRole, int]]:
    recordings = []
    observations: dict[ObservationRole, list[Fix]] = {}
    unusable: dict[ObservationRole, int] = {}
    for file, name, raw in uploaded_files(payload):
        if file.role == "mapshare":
            parsed = parse_kml(raw)
            fixes = [fix for fix in parsed if fix.data["valid"]]
            observations.setdefault("mapshare", []).extend(fixes)
            unusable["mapshare"] = len(parsed) - len(fixes)
            if not fixes:
                continue
            km, ascent = tracking_totals(fixes)
            analysed.append(
                SourcePreview(
                    distance_km=km,
                    ascent_m=ascent,
                    source="mapshare",
                    time_zones=route_time_zones(fix.data["coordinates"] for fix in fixes),
                    point_count=len(fixes),
                    start_at=fixes[0].recorded_at,
                    end_at=fixes[-1].recorded_at,
                )
            )
            continue
        root, points = parse_gpx(raw)
        preview = analyse_track(root, points, file.role)
        analysed.append(preview)
        if file.role == "recorded":
            recording_id = hashlib.sha256(raw).hexdigest()
            fixes = []
            track_points = (
                (index, point)
                for index, segment in enumerate(root.findall(f".//{NS}trkseg"))
                for point in segment.findall(NS + "trkpt")
            )
            for index, point in track_points:
                stamp = recording_time(point)
                if stamp is None:
                    continue
                coordinates = [float(point.attrib["lon"]), float(point.attrib["lat"])]
                raw_height = point.findtext(NS + "ele")
                height = float(raw_height) if raw_height else None
                key = hashlib.sha256(f"{stamp}:{coordinates}".encode()).hexdigest()
                fixes.append(
                    Fix(
                        key,
                        stamp,
                        stamp,
                        {
                            "recording_segment": f"{recording_id}:{index}",
                            "coordinates": coordinates,
                            "valid": True,
                            "elevation": height
                            if height is not None and math.isfinite(height)
                            else None,
                            "event": "",
                        },
                    )
                )
            if fixes:
                preview.distance_km, preview.ascent_m = tracking_totals(fixes)
            unusable["recorded"] = unusable.get("recorded", 0) + len(points) - len(fixes)
            observations.setdefault("recorded", []).extend(fixes)
            recordings.append((raw, preview))
            continue
        name = preview.title or name
        _, geometry = normalize(raw, name)

        routes.append(
            (
                store(settings.media_root, raw),
                {
                    "name": name,
                    "geometry": geometry,
                    "start": endpoints(name)[0],
                    "end": endpoints(name)[1],
                },
            )
        )
    return recordings, observations, unusable


def set_route_endpoints(
    hike: Hike, routes: list[RouteInput], *, preserve_existing: bool = False
) -> None:
    start_digest, start_details = routes[0]
    end_digest, end_details = routes[-1]
    start_segments = segments(track_path(settings.media_root, start_digest).read_bytes())
    end_segments = (
        start_segments
        if start_digest == end_digest
        else segments(track_path(settings.media_root, end_digest).read_bytes())
    )
    for endpoint, point, name in (
        ("start", start_segments[0][0], start_details.get("start")),
        ("end", end_segments[-1][-1], end_details.get("end")),
    ):
        latitude = f"{endpoint}_latitude"
        longitude = f"{endpoint}_longitude"
        label = f"{endpoint}_point"
        if not preserve_existing or getattr(hike, latitude) is None:
            setattr(hike, longitude, Decimal(str(point[0])))
            setattr(hike, latitude, Decimal(str(point[1])))
        if not preserve_existing or not getattr(hike, label):
            setattr(hike, label, name)


def save_route(
    db: Session,
    hike: Hike,
    payload: HikeImport,
    routes: list[RouteInput],
    recordings: list[Recording],
    *,
    creating: bool,
    preserve_endpoints: bool,
) -> None:
    if creating and not routes and not recordings:
        raise ValueError("Add a route template or an actual route")
    recorded_route = bool(not routes and recordings)
    if recorded_route:
        seen_digests: set[str] = set()
        cutoff = (hike.import_sources or {}).get("completion_cutoff")
        boundary = datetime.fromisoformat(cutoff) if cutoff else None
        for raw, preview in recordings:
            # Store only coordinates for the map. Discard device metadata and timestamps.
            root = ET.Element(NS + "gpx", version="1.1", creator="Knut vandrar")
            track = ET.SubElement(root, NS + "trk")
            lines = (
                optimise_recording(raw, boundary)
                if payload.use_recorded_route
                else segments(raw, include_elevation=True)
            )
            if not lines:
                continue
            for line in lines:
                segment = ET.SubElement(track, NS + "trkseg")
                for point in line:
                    node = ET.SubElement(
                        segment, NS + "trkpt", lon=str(point[0]), lat=str(point[1])
                    )
                    if len(point) == 3:
                        ET.SubElement(node, NS + "ele").text = str(point[2])
            digest = store(settings.media_root, ET.tostring(root))
            if digest not in seen_digests:
                routes.append(
                    (
                        digest,
                        {"name": preview.title},
                    )
                )
                seen_digests.add(digest)

    if payload.use_recorded_route and not routes:
        raise ValueError("No usable actual route remains")
    if routes:
        if not preserve_endpoints:
            set_route_endpoints(hike, routes)
        template_id = uuid4()
        target = TrackCollection(
            id=template_id,
            hike_id=hike.id,
            source_id=f"import:{template_id.hex}",
            name=f"{(payload.title or 'GPX')[:250]} · {template_id}",
            details={
                "imported": True,
                "recorded": recorded_route,
                "preserve_order": payload.collection_id is None,
                "staged": any(details.get("stage") for _, details in routes),
            },
        )
        db.add(target)
        db.flush()
        for index, (digest, details) in enumerate(routes):
            db.add(
                TrackRoute(
                    collection_id=target.id,
                    source_id=str(index + 1),
                    digest=digest,
                    details={**details, "source_order": index},
                )
            )
        set_selected_collection(db, hike, target.id)


def update_totals(hike: Hike, analysed: list[SourcePreview], sources: dict[str, Any]) -> None:
    for role in ("planning", "mapshare", "recorded"):
        items = [item for item in analysed if item.source == role]
        if not items:
            continue
        for field in ("distance_km", "ascent_m", "start_at", "end_at"):
            if role == "planning" and field.endswith("_at"):
                continue
            values = [getattr(item, field) for item in items]
            if any(value is None for value in values):
                continue
            attr = "actual_" + field if field.endswith("_at") else field
            priority = {"planning": 1, "mapshare": 2, "live": 2, "recorded": 3}
            if (
                getattr(hike, attr) is not None
                and priority.get(sources.get(attr, "manual"), 4) > priority[role]
            ):
                continue
            value = (
                min(values)
                if field == "start_at"
                else max(values)
                if field == "end_at"
                else sum(values)
            )
            if (
                field == "start_at"
                and hike.actual_end_at is not None
                and utc(value) >= utc(hike.actual_end_at)
                and sources.get("actual_end_at") not in ("planning", "live", "recorded", "mapshare")
            ):
                continue
            if (
                field == "end_at"
                and hike.actual_start_at
                and utc(value) <= utc(hike.actual_start_at)
            ):
                continue
            setattr(hike, attr, value)
            sources[attr] = role
    planned = [item for item in analysed if item.source == "planning"]
    if planned:
        sources["planned_distance_km"] = sum(item.distance_km or 0 for item in planned)
        sources["planned_ascent_m"] = (
            sum(item.ascent_m or 0 for item in planned)
            if all(item.ascent_m is not None for item in planned)
            else None
        )


def prepare_observations(
    db: Session,
    hike: Hike,
    observations: dict[ObservationRole, list[Fix]],
    unusable: dict[ObservationRole, int],
    analysed: list[SourcePreview],
    sources: dict[str, Any],
) -> tuple[list[ObservationImport], list[SourcePreview], list[Fix]]:
    cutoff = sources.get("completion_cutoff")
    boundary = datetime.fromisoformat(cutoff) if cutoff else None
    accepted = [item for item in analysed if item.source == "planning"]
    outcomes = []
    canonical = []
    for role in ("recorded", "mapshare"):
        fixes = observations.get(role)
        if fixes is None:
            continue
        outcome = ObservationImport(source=role, unusable=unusable.get(role, 0))
        outcomes.append(outcome)
        if role == "mapshare" and sources.get("observations") == "recorded":
            outcome.suppressed = True
            continue
        if not fixes:
            if role == "recorded" and boundary is None:
                # Geometry-only recordings can still supply distance and ascent.
                accepted.extend(item for item in analysed if item.source == role)
            continue
        prefix = role + ":"
        existing = list(
            db.scalars(
                select(GarminPoint).where(
                    GarminPoint.hike_id == hike.id, GarminPoint.source_id.startswith(prefix)
                )
            )
        )
        existing_keys = {row.source_id for row in existing}
        combined = {
            row.source_id: Fix(row.source_id, utc(row.recorded_at), utc(row.retrieved_at), row.data)
            for row in existing
            if boundary is None or utc(row.recorded_at) <= boundary
        }
        for fix in fixes:
            key = prefix + hashlib.sha256(fix.source_id.encode()).hexdigest()
            if boundary is not None and fix.recorded_at > boundary:
                outcome.outside_cutoff += 1
                continue
            if key in existing_keys or key in combined:
                outcome.duplicates += 1
                continue
            combined[key] = fix
            outcome.applied += 1
            db.add(
                GarminPoint(
                    hike_id=hike.id,
                    source_id=key,
                    recorded_at=fix.recorded_at,
                    retrieved_at=fix.recorded_at,
                    data=fix.data,
                )
            )
        if outcome.applied:
            canonical = sorted(combined.values(), key=lambda fix: fix.recorded_at)
            sources["observations"] = role
            km, ascent = tracking_totals(canonical)
            accepted.append(
                SourcePreview(
                    source=role,
                    point_count=len(canonical),
                    distance_km=km,
                    ascent_m=ascent,
                    start_at=canonical[0].recorded_at,
                    end_at=canonical[-1].recorded_at,
                )
            )
    return outcomes, accepted, canonical


def apply_import(
    db: Session, hike: Hike, payload: HikeImport, *, creating: bool
) -> HikeSourceImport:
    sources = dict(hike.import_sources or {})
    roles = [file.role for file in payload.files]
    if not creating and {"mapshare", "recorded"}.intersection(roles):
        if hike.status == HikeStatus.ONGOING:
            raise ValueError(
                "Finish or cancel the hike before importing actual route or inReach files"
            )
        if hike.id == active_replay_id(db):
            raise ValueError("An operational replay uses only its associated tracking fixture")
    uploads_template = "planning" in roles
    has_template_input = bool(
        payload.collection_id or uploads_template or payload.use_recorded_route
    )
    replacing_template = not creating and bool(hike.track_collection_id) and has_template_input
    first_assignment = (
        not creating and hike.status == HikeStatus.COMPLETED and not hike.track_collection_id
    )
    if not creating and hike.status == HikeStatus.ONGOING and has_template_input:
        raise ValueError("The route template cannot be changed while the hike is ongoing")
    if replacing_template and not payload.confirm_template_replacement:
        raise ValueError(
            "Confirm that replacing the route template discards existing stage results"
        )
    if (
        not creating
        and (hike.status != HikeStatus.PLANNED or sources.get("route_locked"))
        and (payload.location_id or payload.location_name.strip())
    ):
        raise ValueError("The hiking location cannot be changed here after the hike starts")
    if payload.collection_id and uploads_template:
        raise ValueError("Choose an existing route template or upload one")
    if payload.location_name.strip() and (not creating or payload.location_id):
        raise ValueError(
            "Create a new hiking area or select an existing location when creating a hike"
        )
    if roles.count("planning") > 1:
        raise ValueError("Upload one route template. Use a numbered ZIP for multiple parts.")
    if roles.count("mapshare") > 1:
        raise ValueError("Upload one KML export for inReach tracking.")
    if payload.use_recorded_route:
        if not (first_assignment or replacing_template):
            raise ValueError("Route optimisation requires a completed hike or an existing template")
        if payload.collection_id or uploads_template or "recorded" not in roles:
            raise ValueError(
                "To optimise the actual route, upload a recording without choosing another route template"
            )
    if replacing_template:
        lock_replacement(db, hike.track_collection_id, payload.collection_id)
    previous_template = hike.track_collection_id
    analysed, routes, reusable = selected_sources(db, hike, payload)
    if creating and hike.location_id is None:
        raise ValueError("Select an existing trail or hiking area, or create a hiking area")
    recordings, observations, unusable = analyse_uploads(payload, analysed, routes)
    if not creating and not payload.use_recorded_route:
        recordings = []
    recordings.sort(
        key=lambda entry: (
            utc(entry[1].start_at) if entry[1].start_at else datetime.max.replace(tzinfo=UTC)
        )
    )
    if creating:
        zones = sorted({zone for source in analysed for zone in source.time_zones})
        zone = payload.time_zone or (zones[0] if len(zones) == 1 else None)
        if not zone:
            raise ValueError(
                "Choose the hike time zone. Detected time zones: " + (", ".join(zones) or "none")
            )
        try:
            ZoneInfo(zone)
        except (ZoneInfoNotFoundError, ValueError) as error:
            raise ValueError("Enter an IANA time zone, such as Europe/Stockholm") from error
        hike.time_zone = zone
    preserve_endpoints = replacing_template and hike.status != HikeStatus.PLANNED
    if reusable is not None:
        if not routes:
            raise ValueError("The selected route template contains no routes")
        if not preserve_endpoints:
            set_route_endpoints(
                hike, routes, preserve_existing=hike.track_collection_id == reusable
            )
        set_selected_collection(db, hike, reusable)
    else:
        save_route(
            db,
            hike,
            payload,
            routes,
            recordings,
            creating=creating,
            preserve_endpoints=preserve_endpoints,
        )
    replacing_template = replacing_template and hike.track_collection_id != previous_template
    if replacing_template:
        if hike.route_scope == RouteScope.TRAIL_SECTION:
            hike.route_scope = None
        hike.start_stage = None
        hike.end_stage = None
        hike.stop_stage = None
        sources.pop("optimised_recording", None)
    if hike.status != HikeStatus.PLANNED:
        sources["route_locked"] = True
    if payload.use_recorded_route:
        sources["optimised_recording"] = True
        sources.pop("planned_distance_km", None)
        sources.pop("planned_ascent_m", None)
    outcomes, accepted, canonical = prepare_observations(
        db, hike, observations, unusable, analysed, sources
    )
    total_fields = ("distance_km", "ascent_m", "actual_start_at", "actual_end_at")
    before = {field: (getattr(hike, field), sources.get(field)) for field in total_fields}
    update_totals(hike, accepted, sources)
    for outcome in outcomes:
        outcome.totals_updated = any(
            sources.get(field) == outcome.source
            and before[field] != (getattr(hike, field), outcome.source)
            for field in total_fields
        )
    template_applied = bool(reusable or routes)
    applied = template_applied or any(
        result.applied or result.totals_updated for result in outcomes
    )
    duplicate = not applied and any(result.duplicates for result in outcomes)
    if not creating and not applied and not duplicate:
        reasons = []
        if any(result.suppressed for result in outcomes):
            reasons.append(
                "InReach points were ignored because the actual GPX recording takes precedence."
            )
        if any(result.outside_cutoff for result in outcomes):
            reasons.append("Points after the hike’s tracking cutoff were rejected.")
        if any(result.unusable for result in outcomes):
            reasons.append("Points without usable observations were rejected.")
        raise ValueError(" ".join(reasons) or "No applicable source data was found.")
    if canonical:
        db.flush()
        if hike.track_collection_id:
            reconcile_stages(
                db,
                hike,
                compiled_route(db, hike),
                canonical,
                authoritative=sources["observations"] == "recorded",
            )
        reconcile_overnights(
            db, hike, canonical, canonical[-1].recorded_at, live=False, preserve_unmatched=True
        )
    hike.import_sources = sources
    if (first_assignment or replacing_template) and hike.track_collection_id and not canonical:
        db.flush()
        start = hike.actual_start_at or datetime.min.replace(tzinfo=UTC)
        end = hike.actual_end_at or datetime.now(UTC)
        history = tracked_fixes(db, hike, start, end)
        if replacing_template or history:
            reconcile_stages(db, hike, compiled_route(db, hike), history, authoritative=True)
    return HikeSourceImport(
        id=hike.id,
        observations=outcomes,
        template_applied=template_applied,
        duplicate_submission=duplicate,
    )


def prior_import(db: Session, request_id: UUID | None, fingerprint: str) -> HikeSourceImport | None:
    previous = db.get(Hike, request_id) if request_id else None
    if previous is None:
        return None
    if (previous.import_sources or {}).get("creation_request") != fingerprint:
        raise HTTPException(409, "This request ID was already used for a different import")
    return HikeSourceImport(id=previous.id, duplicate_submission=True)


@router.post("", status_code=201)
def create_import(payload: HikeImport, db: DatabaseSession) -> HikeSourceImport:
    hike = Hike(
        id=payload.request_id or uuid4(), status=HikeStatus(payload.status), published=False
    )
    if hike.status == HikeStatus.ONGOING:
        lock_tracking(db)
    fingerprint = hashlib.sha256(payload.model_dump_json().encode()).hexdigest()
    if previous := prior_import(db, payload.request_id, fingerprint):
        return previous
    if hike.status == HikeStatus.ONGOING:
        prepare_start(db)
    db.add(hike)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        if previous := prior_import(db, payload.request_id, fingerprint):
            return previous
        raise
    try:
        result = apply_import(db, hike, payload, creating=True)
    except (ValueError, ParseError, FileNotFoundError) as error:
        raise HTTPException(
            422,
            "Selected trail file is missing"
            if isinstance(error, FileNotFoundError)
            else str(error),
        ) from error
    hike.import_sources = {**hike.import_sources, "creation_request": fingerprint}
    title = payload.title.strip()
    db.add(
        HikeTranslation(
            hike_id=hike.id,
            locale_code="en",
            title=title,
            slug=unique_slug(db, "en", title or str(hike.id), hike.id),
            summary_markdown="",
        )
    )
    db.commit()
    return result


@router.post("/{hike_id}/sources")
def supplement(
    hike_id: UUID, payload: HikeImport, db: DatabaseSession, expected: str | None = None
) -> HikeSourceImport:
    hike = db.get(Hike, hike_id, with_for_update=True)
    if not hike:
        raise HTTPException(404, "Hike not found")
    if expected is not None and expected != publication_revision(hike):
        raise HTTPException(412, {"code": "context_changed"})
    try:
        result = apply_import(db, hike, payload, creating=False)
    except (ValueError, ParseError, FileNotFoundError) as error:
        raise HTTPException(
            422,
            "Selected trail file is missing"
            if isinstance(error, FileNotFoundError)
            else str(error),
        ) from error
    db.commit()
    return result


@router.post("/{hike_id}/publish")
def publish(hike_id: UUID, db: DatabaseSession, expected: str | None = None) -> ImportedHike:
    hike = db.get(Hike, hike_id, with_for_update=True)
    if not hike:
        raise HTTPException(404, "Hike not found")
    if expected is not None and expected != publication_revision(hike):
        raise HTTPException(412, {"code": "context_changed"})
    if not hike.published:
        translations = {row.locale_code: row for row in hike.translations}
        blockers = [
            f"{locale}: {field}"
            for locale in ("en",)
            for field in ("title", "slug")
            if not getattr(translations.get(locale), field, "").strip()
        ]
        for locale, keys in publication_translation_blockers(db, hike).items():
            blockers.extend(f"{locale}: {key.removeprefix('hike.')}" for key in keys)
            if "hike.title" in keys and not getattr(translations.get(locale), "slug", "").strip():
                blockers.append(f"{locale}: slug")
        fields = {
            HikeStatus.PLANNED: ("planned_start_at", "planned_end_at"),
            HikeStatus.ONGOING: ("actual_start_at",),
            HikeStatus.ABORTED: ("actual_start_at", "actual_end_at"),
            HikeStatus.COMPLETED: ("actual_start_at", "actual_end_at"),
        }
        blockers.extend(field for field in fields[hike.status] if not getattr(hike, field))
        if not hike.track_collection_id:
            blockers.append("route")
        if blockers:
            if expected is not None:

                def issue(blocker: str) -> dict[str, Any]:
                    if ": " in blocker:
                        locale, key = blocker.split(": ")
                        return {
                            "loc": ["english", "title"]
                            if locale == "en"
                            else ["english", key]
                            if key
                            in ("title", "tagline", "summary_markdown", "description_markdown")
                            else ["translation_blockers", locale, key],
                            "msg": f"{locale}: {key} is required for publication",
                        }
                    return {
                        "loc": ["track_collection_id" if blocker == "route" else blocker],
                        "msg": "Required for publication",
                    }

                raise HTTPException(422, [issue(blocker) for blocker in blockers])
            raise HTTPException(422, blockers)
        hike.published = True
        db.commit()
    return ImportedHike(id=hike.id)
