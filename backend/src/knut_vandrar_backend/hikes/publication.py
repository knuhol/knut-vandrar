"""Evaluate the publication predicate against the complete proposed state."""

import hashlib
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from pydantic import TypeAdapter
from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.hikes.lifecycle import duration, hike_zone, optional_instant
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import HikingLocation
from knut_vandrar_backend.models.track import TrackCollection
from knut_vandrar_backend.tags.service import assignments
from knut_vandrar_backend.translations.fields import SOURCE, present
from knut_vandrar_backend.translations.public import publication_translation_blockers


def publication_revision(hike: Hike) -> str:
    """Preserve field order and the literal None marker in optimistic concurrency tokens."""
    fields = [
        str(hike.updated_at),
        str(hike.published),
        str(hike.status),
        str(hike.track_collection_id),
    ]
    for key in ("planned_start_at", "planned_end_at", "actual_start_at", "actual_end_at"):
        timestamp = optional_instant(getattr(hike, key))
        fields.append(str(timestamp))

    for row in sorted(hike.translations, key=lambda row: row.locale_code):
        fields.append(repr((row.locale_code, row.title, row.slug, row.updated_at)))

    return hashlib.sha256(repr(fields).encode()).hexdigest()


class PublicationError(ValueError):
    def __init__(self, issues: list[dict[str, object]]):
        super().__init__("The hike cannot be published with these values.")
        self.issues = issues


def publication_issues(
    db: Session, hike: Hike, *, publishing_location_id: UUID | None = None
) -> list[dict[str, object]]:
    issues: list[dict[str, object]] = []

    def require(field: str, message: str, valid: bool) -> None:
        if not valid:
            issues.append({"loc": [field], "msg": message})

    if hike.location_id:
        location = db.get(HikingLocation, hike.location_id)
    else:
        location = None

    template = None
    if hike.track_collection_id:
        template = db.get(TrackCollection, hike.track_collection_id)

    require(
        "source.title",
        "Enter the Czech hike title.",
        any(row.locale_code == SOURCE and present(row.title) for row in hike.translations),
    )
    require(
        "location_id",
        "Select a published location.",
        bool(location and (location.published or location.id == publishing_location_id)),
    )
    require(
        "track_collection_id",
        "Select a published route template.",
        bool(template and template.published),
    )
    require("route_direction", "Choose a route direction.", hike.route_direction is not None)
    require("time_zone", "Enter a valid time zone.", hike_zone(hike) is not None)
    if hike.status == HikeStatus.PLANNED:
        start_field, end_field = "planned_start_at", "planned_end_at"
    else:
        start_field, end_field = "actual_start_at", "actual_end_at"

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
        coordinates_present = (
            getattr(hike, latitude) is not None and getattr(hike, longitude) is not None
        )
        require(latitude, "Enter complete coordinates.", coordinates_present)
        require(longitude, "Enter complete coordinates.", coordinates_present)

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
    else:
        # Discovery can lack a location and route details, but its public text must be complete.
        blockers = [
            issue
            for issue in issues
            if "translation" in issue or (hike.location_id and issue["loc"] == ["location_id"])
        ]
        if blockers:
            raise PublicationError(blockers)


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
