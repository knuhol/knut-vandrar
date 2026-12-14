"""Own the storage and readiness rules for route templates."""

import hashlib
import json
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID, uuid4

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.maps.geometry import segments, track_bytes
from knut_vandrar_backend.media.transactions import protect_transaction
from knut_vandrar_backend.models.track import TrackCollection, TrackRoute
from knut_vandrar_backend.tracks.gpx import store
from knut_vandrar_backend.tracks.selection import template_usage
from knut_vandrar_backend.tracks.source_metrics import SOURCE_GEOMETRY_DIGEST


@dataclass(frozen=True)
class StageUpload:
    data: bytes
    number: str | None = None
    start: str | None = None
    end: str | None = None
    filename: str | None = None
    reverse_geometry: bool = False
    source_id: str | None = None
    source_order: int | None = None
    source_metadata: dict[str, str] | None = None


def stages_for(db: Session, template_id: UUID) -> list[TrackRoute]:
    return list(
        db.scalars(
            select(TrackRoute)
            .where(TrackRoute.collection_id == template_id)
            .order_by(TrackRoute.position)
        )
    )


def stage_fields(stage: TrackRoute) -> dict[str, str | None]:
    fields = stage.details | stage.overrides

    return {key: fields.get(key) for key in ("route_name", "stage", "start", "end")}


def itinerary_version(stages: list[TrackRoute]) -> str:
    snapshot = [
        (str(stage.id), stage.digest, stage.reverse_geometry, stage_fields(stage))
        for stage in stages
    ]

    return hashlib.sha256(json.dumps(snapshot, sort_keys=True).encode()).hexdigest()


def set_itinerary_order(db: Session, stages: list[TrackRoute]) -> None:
    if all(stage.position == position for position, stage in enumerate(stages)):
        return
    # Free the target position range before assigning positions under the unique constraint.
    offset = max(stage.position for stage in stages) + len(stages) + 1
    for stage in stages:
        stage.position += offset

    db.flush()
    for position, stage in enumerate(stages):
        stage.position = position


class TemplateNameError(ValueError):
    """The owner can correct this error in the template name field."""


def check_template_name(db: Session, value: str, template_id: UUID | None = None) -> str:
    name = value.strip()
    if not name:
        raise TemplateNameError("Enter the template name.")

    duplicate = select(TrackCollection.id).where(
        func.lower(func.trim(TrackCollection.name)) == name.lower()
    )
    if template_id:
        duplicate = duplicate.where(TrackCollection.id != template_id)
    if db.scalar(duplicate.limit(1)):
        raise TemplateNameError("A route template with this name already exists.")

    return name


def duplicate_template_name(db: Session, value: str) -> str:
    number = 1
    while True:
        if number == 1:
            suffix = " (copy)"
        else:
            suffix = f" (copy {number})"

        try:
            return check_template_name(db, value[: 300 - len(suffix)] + suffix)
        except TemplateNameError:
            number += 1


def add_stage(
    db: Session, template: TrackCollection, upload: StageUpload, position: int, root: Path
) -> TrackRoute:
    segments(upload.data)
    protect_transaction(db, root)
    digest = store(root, upload.data)

    details: dict[str, object] = {
        "route_name": None,
        "stage": upload.number,
        "start": upload.start,
        "end": upload.end,
    }
    if upload.source_metadata is not None:
        details.update(
            {
                "source_order": upload.source_order,
                "filename": upload.filename,
                "source": upload.source_metadata,
                SOURCE_GEOMETRY_DIGEST: digest,
            }
        )

    stage = TrackRoute(
        collection_id=template.id,
        source_id=upload.source_id or uuid4().hex,
        position=position,
        reverse_geometry=upload.reverse_geometry,
        digest=digest,
        details=details,
    )
    db.add(stage)

    return stage


def new_template(
    db: Session,
    name: str,
    uploads: list[StageUpload],
    root: Path,
    *,
    location_id: UUID | None = None,
    hike_id: UUID | None = None,
    template_id: UUID | None = None,
) -> TrackCollection:
    template = TrackCollection(
        id=template_id or uuid4(),
        location_id=location_id,
        hike_id=hike_id,
        name=check_template_name(db, name),
        source_id=uuid4().hex,
        published=False,
    )
    db.add(template)
    for position, upload in enumerate(uploads):
        add_stage(db, template, upload, position, root)

    return template


def readiness_issues(
    template: TrackCollection, stages: list[TrackRoute], root: Path
) -> dict[tuple[str, ...], str]:
    problems: dict[tuple[str, ...], str] = {}
    if not template.name.strip():
        problems[("name",)] = "Enter the template name."
    if not stages:
        problems[("stages",)] = "Add at least one stage."

    for stage in stages:
        fields = stage_fields(stage)
        for endpoint in ("start", "end"):
            if not (fields[endpoint] or "").strip():
                problems[("stages", str(stage.id), endpoint)] = "Enter an endpoint name."

        try:
            segments(track_bytes(root, stage.digest))
        except (OSError, ValueError):
            problems[("stages", str(stage.id), "geometry")] = "Upload valid GPX geometry."

    return problems


def used_by_hike(db: Session, template: TrackCollection, *, published_only: bool = False) -> bool:
    return bool(
        db.scalar(
            select(template_usage(published_only=published_only)).where(
                TrackCollection.id == template.id
            )
        )
    )


def can_edit_structure(db: Session, template: TrackCollection) -> bool:
    return (
        template.location_id is not None
        and not template.published
        and not used_by_hike(db, template)
    )
