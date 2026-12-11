"""Evaluate the publication predicate against the complete proposed state."""

import hashlib
from datetime import UTC, datetime
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfoNotFoundError

from pydantic import TypeAdapter
from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.hikes.lifecycle import duration, hike_zone, instant
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import HikingLocation
from knut_vandrar_backend.models.track import TrackCollection
from knut_vandrar_backend.tags.service import assignments
from knut_vandrar_backend.translations.public import publication_translation_blockers


def publication_revision(hike: Hike) -> str:
    fields = [
        str(hike.updated_at),
        str(hike.published),
        str(hike.status),
        str(hike.track_collection_id),
        *(
            str(instant(value)) if (value := getattr(hike, key)) else "None"
            for key in ("planned_start_at", "planned_end_at", "actual_start_at", "actual_end_at")
        ),
        *(
            repr((row.locale_code, row.title, row.slug, row.updated_at))
            for row in sorted(hike.translations, key=lambda row: row.locale_code)
        ),
    ]
    return hashlib.sha256(repr(fields).encode()).hexdigest()


class PublicationError(ValueError):
    def __init__(self, issues: list[dict[str, object]]):
        super().__init__("The hike cannot be published with these values.")
        self.issues = issues


def publication_issues(db: Session, hike: Hike) -> list[dict[str, object]]:
    issues: list[dict[str, object]] = []

    def require(field: str, message: str, valid: bool) -> None:
        if not valid:
            issues.append({"loc": [field], "msg": message})

    location = db.get(HikingLocation, hike.location_id) if hike.location_id else None
    template = (
        db.get(TrackCollection, hike.track_collection_id) if hike.track_collection_id else None
    )
    require(
        "english.title",
        "Enter the English hike title.",
        any(row.locale_code == "en" and bool(row.title.strip()) for row in hike.translations),
    )
    require("location_id", "Select a published location.", bool(location and location.published))
    require(
        "track_collection_id",
        "Select a published route template.",
        bool(template and template.published),
    )
    require("route_direction", "Choose a route direction.", hike.route_direction is not None)
    try:
        require("time_zone", "Enter a valid time zone.", hike_zone(hike) is not None)
    except (TypeError, ValueError, ZoneInfoNotFoundError):
        require("time_zone", "Enter a valid time zone.", False)
    start_field = "planned_start_at" if hike.status == HikeStatus.PLANNED else "actual_start_at"
    end_field = "planned_end_at" if hike.status == HikeStatus.PLANNED else "actual_end_at"
    require(start_field, "Enter a start date.", bool(hike.planned_start_at or hike.actual_start_at))
    require(end_field, "Enter an end date.", bool(hike.planned_end_at or hike.actual_end_at))
    if duration(hike, datetime.now(UTC)) is None:
        for field in (start_field, end_field):
            if hike.status != HikeStatus.ONGOING or field == start_field:
                require(
                    field,
                    "Enter dates that establish a positive duration for this lifecycle.",
                    False,
                )
    for endpoint in ("start", "end"):
        latitude = f"{endpoint}_latitude"
        longitude = f"{endpoint}_longitude"
        present = getattr(hike, latitude) is not None and getattr(hike, longitude) is not None
        require(latitude, "Enter complete coordinates.", present)
        require(longitude, "Enter complete coordinates.", present)
    require("tag_ids", "Assign at least one tag.", bool(assignments(db, hike)))
    for translation in publication_translation_blockers(db, hike):
        issues.append(
            {
                "loc": ["translation_blockers", translation["locale"], translation["field_type"]],
                "msg": f"{translation['field_label']} is required for publication.",
                "translation": TypeAdapter(dict[str, Any]).dump_python(translation, mode="json"),
            }
        )
    return issues


def validate_final_publication(db: Session, hike: Hike) -> None:
    if not hike.published:
        return
    issues = publication_issues(db, hike)
    if not issues:
        hike.provisional = False
        if hike.automation and "conflict" in hike.automation:
            hike.automation = {
                key: value for key, value in hike.automation.items() if key != "conflict"
            }
    elif not hike.provisional:
        raise PublicationError(issues)


def normalize_discoveries(
    db: Session, *, location_id: UUID | None = None, template_id: UUID | None = None
) -> None:
    query = select(Hike).where(Hike.published, Hike.provisional)
    if location_id is not None:
        query = query.where(Hike.location_id == location_id)
    if template_id is not None:
        query = query.where(Hike.track_collection_id == template_id)
    for hike in db.scalars(query.order_by(Hike.id).with_for_update()):
        validate_final_publication(db, hike)
