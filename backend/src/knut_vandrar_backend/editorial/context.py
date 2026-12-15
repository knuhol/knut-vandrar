"""Read the route and metadata linked to the requested hike."""

import hashlib
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.editorial.operations import Db, hike_record
from knut_vandrar_backend.editorial.schemas import MetadataRead
from knut_vandrar_backend.media.storage import file_key, media_path
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import LocationTranslation
from knut_vandrar_backend.models.track import TrackCollection
from knut_vandrar_backend.models.tracking import HikeMapShareFile, HikeRecordedFile
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracks.download import download_gpx
from knut_vandrar_backend.tracks.itinerary import select_itinerary
from knut_vandrar_backend.tracks.service import stages_for

router = APIRouter(prefix="/hikes/{hike_id}")
TrackKind = Literal["planned", "recorded", "mapshare"]
MAX_DOWNLOAD = 25_000_000


def planned(db: Session, hike: Hike) -> list[tuple[str, bool]]:
    if not hike.track_collection_id:
        return []
    itinerary = select_itinerary(
        stages_for(db, hike.track_collection_id),
        hike.start_stage,
        hike.end_stage,
        hike.route_direction,
    )

    return [(stage.digest, itinerary.reverse_file(stage)) for stage in itinerary.stages]


@router.get("/context", response_model=MetadataRead)
def hike_context(db: Db, hike_id: UUID) -> dict[str, Any]:
    hike = hike_record(db, hike_id)
    location = None
    if hike.location_id:
        editions = db.scalars(
            select(LocationTranslation).where(LocationTranslation.location_id == hike.location_id)
        )
        location = dict(id=hike.location_id, names={row.locale_code: row.name for row in editions})
    template = None
    files: list[dict[str, Any]] = []
    if hike.track_collection_id:
        collection = db.get(TrackCollection, hike.track_collection_id)
        if collection:
            template = dict(
                id=collection.id,
                name=collection.name,
                stages=[stage.id for stage in stages_for(db, collection.id)],
                direction=hike.route_direction,
                start_stage=hike.start_stage,
                end_stage=hike.end_stage,
            )
        files.extend(dict(kind="planned", part=index) for index, _ in enumerate(planned(db, hike)))
    parts = db.scalars(
        select(HikeRecordedFile)
        .where(HikeRecordedFile.hike_id == hike_id)
        .order_by(HikeRecordedFile.position)
    )
    files.extend(
        dict(kind="recorded", part=part.position, filename=part.filename) for part in parts
    )
    kml = db.get(HikeMapShareFile, hike.id)
    if kml and kml.evidence_origin == "original-kml":
        files.append(
            dict(kind="mapshare", part=0, filename=kml.filename, origin=kml.evidence_origin)
        )

    return dict(
        id=hike_id,
        location=location,
        route_template=template,
        tracks=files,
        cards=[dict(type=card.type, order=card.sort_order, data=card.data) for card in hike.cards],
        planned_start_at=hike.planned_start_at,
        planned_end_at=hike.planned_end_at,
        actual_start_at=hike.actual_start_at,
        actual_end_at=hike.actual_end_at,
        distance_km=hike.distance_km,
        ascent_m=hike.ascent_m,
        time_zone=hike.time_zone,
    )


@router.get(
    "/tracks/{kind}/{part}",
    response_class=Response,
    responses={
        200: {
            "content": {
                mime: {"schema": {"type": "string", "format": "binary"}}
                for mime in ("application/gpx+xml", "application/vnd.google-earth.kml+xml")
            }
        }
    },
)
def read_track(db: Db, hike_id: UUID, kind: TrackKind, part: int) -> Response:
    hike = hike_record(db, hike_id)
    content = None
    mime = "application/gpx+xml"
    extension = "gpx"
    try:
        if kind == "planned":
            files = planned(db, hike)
            if 0 <= part < len(files):
                content = download_gpx((files[part],), settings.media_root)
        else:
            digest = None
            if kind == "mapshare":
                kml = db.get(HikeMapShareFile, hike_id)
                if part == 0 and kml and kml.evidence_origin == "original-kml":
                    digest = kml.digest
                mime = "application/vnd.google-earth.kml+xml"
                extension = "kml"
            else:
                gpx = db.get(HikeRecordedFile, (hike_id, part))
                if gpx:
                    digest = gpx.digest
            if digest:
                key = file_key(digest, kind="tracks")
                if kind == "mapshare":
                    key = file_key(digest, kind="mapshare")
                with media_path(settings.media_root, key).open("rb") as stream:
                    content = stream.read(MAX_DOWNLOAD + 1)
                if len(content) <= MAX_DOWNLOAD and hashlib.sha256(content).hexdigest() != digest:
                    raise ValueError("Checksum mismatch")
    except (ValueError, OSError) as exc:
        raise HTTPException(503, "The linked track file is unavailable.") from exc
    if content is None:
        raise HTTPException(404, "Track part not found in this hike.")
    if len(content) > MAX_DOWNLOAD:
        raise HTTPException(413, "The linked track exceeds the download limit.")

    return Response(
        content,
        media_type=mime,
        headers={"Content-Disposition": f'attachment; filename="track.{extension}"'},
    )
