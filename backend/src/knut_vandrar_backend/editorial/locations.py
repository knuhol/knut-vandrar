"""Editorial projections of existing locations and their editable fields."""

import hashlib
from typing import Annotated, Any, Literal, get_args
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.destinations import trail_geometries
from knut_vandrar_backend.api.editing import FieldChange, SectionPatch
from knut_vandrar_backend.api.image_uploads import MAX_IMAGE_BYTES, image_response
from knut_vandrar_backend.api.location_reads import read_locations
from knut_vandrar_backend.api.locations import require_location, save_facts, store_logo
from knut_vandrar_backend.api.schemas.destination import AreaGeometry, TrailGeometry
from knut_vandrar_backend.api.schemas.location import LocationFacts, LocationRead
from knut_vandrar_backend.api.schemas.tag import PublishedTag
from knut_vandrar_backend.editorial.gallery import BINARY_IMAGE, RawPhoto
from knut_vandrar_backend.editorial.operations import (
    Condition,
    LocationDb,
    lock_location,
    mutate,
    read_item,
)
from knut_vandrar_backend.editorial.schemas import DeliveryReceipt, FieldRead
from knut_vandrar_backend.editorial.text import TextChange, change_text, text_item
from knut_vandrar_backend.locations.classification import TERRAIN, WAYMARKING, Terrain, Waymarking
from knut_vandrar_backend.models.enums import LocationKind
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.location import HikingLocation, LocationLogo, LocationTranslation
from knut_vandrar_backend.models.tag import Tag, TagGroup, TagTranslation
from knut_vandrar_backend.models.track import TrackCollection
from knut_vandrar_backend.tags.service import TagViolation, location_type
from knut_vandrar_backend.translations.fields import SOURCE

router = APIRouter(prefix="/locations")
LocationField = Literal[
    "name", "description_markdown", "season_note", "overnight_restrictions_note"
]


class LocationSummary(BaseModel):
    id: UUID
    kind: LocationKind
    published: bool
    names: dict[str, str]


class Link(BaseModel):
    id: UUID
    name: str | None


class LocationDetail(LocationSummary):
    fields: dict[str, FieldRead]
    facts: LocationFacts
    tags: list[PublishedTag]
    terrain: Terrain | None
    waymarking: Waymarking | None
    geometry: AreaGeometry | TrailGeometry | None
    main_template_id: UUID | None
    templates: list[Link]
    hikes: list[Link]
    logo_revision: str | None


@router.get("")
def locations(
    db: LocationDb,
    q: Annotated[str, Query(max_length=240)] = "",
    published: bool | None = None,
    kind: LocationKind | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[LocationSummary]:
    query = select(HikingLocation.id, HikingLocation.kind, HikingLocation.published)
    if q:
        query = query.where(
            HikingLocation.id.in_(
                select(LocationTranslation.location_id).where(
                    LocationTranslation.name.icontains(q, autoescape=True)
                )
            )
        )
    if kind:
        query = query.where(HikingLocation.kind == kind)
    if published is not None:
        query = query.where(HikingLocation.published == published)
    items = {
        row.id: LocationSummary(id=row.id, kind=row.kind, published=row.published, names={})
        for row in db.execute(query.order_by(HikingLocation.id).offset(offset).limit(limit))
    }
    for row in db.scalars(
        select(LocationTranslation).where(LocationTranslation.location_id.in_(items.keys()))
    ):
        items[row.location_id].names[row.locale_code] = row.name

    return list(items.values())


class TagOption(Link):
    group_id: UUID | None
    terrain: Terrain | None
    waymarking: Waymarking | None


@router.get("/{location_id}/tags")
def tag_options(db: LocationDb, location_id: UUID) -> list[TagOption]:
    """Assignable IDs only. Registry usage and other entities are private."""
    kind = location_type(require_location(db, location_id).kind)
    rows = db.execute(
        select(Tag, TagGroup, TagTranslation.name)
        .outerjoin(TagGroup, Tag.group_id == TagGroup.id)
        .outerjoin(
            TagTranslation,
            (TagTranslation.tag_id == Tag.id) & (TagTranslation.locale_code == SOURCE),
        )
        .order_by(Tag.id)
    )
    result = []
    for tag, group, name in rows:
        applicable = tag.applies_to
        if group:
            applicable = group.applies_to
        if applicable is None or kind in applicable:
            result.append(
                TagOption(
                    id=tag.id,
                    name=name,
                    group_id=tag.group_id,
                    terrain=TERRAIN.get(tag.id),
                    waymarking=WAYMARKING.get(tag.id),
                )
            )

    return result


def facts(db: Session, location: HikingLocation) -> dict[str, Any]:
    row = read_locations(db, [location], None, [SOURCE], include_unnamed_tags=True)[
        location.id, SOURCE
    ]
    return fact_values(row)


def fact_values(row: LocationRead) -> dict[str, Any]:
    values = row.model_dump(mode="json", include=set(LocationFacts.model_fields))
    values["tag_ids"] = [str(tag.id) for tag in row.tags]

    return values


@router.get("/{location_id}", response_model=LocationDetail)
def detail(db: LocationDb, location_id: UUID) -> dict[str, Any]:
    location = require_location(db, location_id)
    row = read_locations(db, [location], None, [SOURCE], include_unnamed_tags=True)[
        location.id, SOURCE
    ]
    templates = list(
        db.execute(
            select(TrackCollection.id, TrackCollection.name)
            .where(TrackCollection.location_id == location_id)
            .order_by(TrackCollection.id)
        )
    )
    geometry: AreaGeometry | TrailGeometry | None = None
    if location.polygon:
        geometry = AreaGeometry.model_validate(location.polygon)
    elif location.main_template_id and any(t.id == location.main_template_id for t in templates):
        geometry = trail_geometries(db, {location.main_template_id}).get(location.main_template_id)
    hikes = db.execute(
        select(Hike.id, HikeTranslation.title)
        .outerjoin(
            HikeTranslation,
            (HikeTranslation.hike_id == Hike.id) & (HikeTranslation.locale_code == SOURCE),
        )
        .where(Hike.location_id == location.id)
        .order_by(Hike.id)
    )
    fields = {
        name: text_item(db, "location", location.id, name) for name in get_args(LocationField)
    }

    return dict(
        id=location.id,
        kind=location.kind,
        published=location.published,
        names={k: v for k, v in fields["name"]["values"].items() if v},
        fields=fields,
        facts=fact_values(row),
        tags=row.tags,
        terrain=next((TERRAIN[tag.id] for tag in row.tags if tag.id in TERRAIN), None),
        waymarking=next((WAYMARKING[tag.id] for tag in row.tags if tag.id in WAYMARKING), None),
        geometry=geometry,
        main_template_id=location.main_template_id,
        templates=[Link(id=t.id, name=t.name) for t in templates],
        hikes=[Link(id=h.id, name=h.title) for h in hikes],
        logo_revision=row.image_revision,
    )


@router.get("/{location_id}/facts", response_model=LocationFacts)
def read_facts(db: LocationDb, location_id: UUID, response: Response) -> dict[str, Any]:
    location = require_location(db, location_id)
    return read_item(response, location, facts(db, location))


class FactsChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    changes: list[FieldChange] = Field(min_length=1, max_length=512)


@router.patch("/{location_id}/facts", response_model=DeliveryReceipt)
def write_facts(
    db: LocationDb, location_id: UUID, body: FactsChange, condition: Condition
) -> dict[str, Any]:
    def apply(location: HikingLocation) -> None:
        patch = SectionPatch(changes=body.changes)
        updated = patch.validate_values(LocationFacts, patch.apply(facts(db, location)))
        try:
            save_facts(db, location, updated)
        except TagViolation as error:
            raise HTTPException(422, "Check tag availability and group membership.") from error

    return mutate(
        db,
        condition,
        location_id,
        lock=lock_location,
        operation="update_location_facts",
        payload=body,
        inspect=lambda location: facts(db, location),
        apply=apply,
    )


@router.get("/{location_id}/text/{field}", response_model=FieldRead)
def read_location_text(
    db: LocationDb, response: Response, location_id: UUID, field: LocationField
) -> dict[str, Any]:
    location = require_location(db, location_id)
    return read_item(response, location, text_item(db, "location", location_id, field))


@router.patch("/{location_id}/text/{field}", response_model=DeliveryReceipt)
def write_location_text(
    db: LocationDb, condition: Condition, location_id: UUID, field: LocationField, body: TextChange
) -> dict[str, Any]:
    return mutate(
        db,
        condition,
        location_id,
        lock=lock_location,
        operation="update_location_text",
        payload=body,
        inspect=lambda location: text_item(db, "location", location.id, field),
        apply=lambda location: change_text(db, "location", location, field, body),
        field=field,
        locales=tuple(body.values),
    )


def logo_state(db: Session, location: HikingLocation) -> dict[str, Any]:
    return {
        "digest": db.scalar(
            select(LocationLogo.sha256).where(LocationLogo.location_id == location.id)
        )
    }


@router.get("/{location_id}/logo")
def logo(db: LocationDb, location_id: UUID, response: Response) -> dict[str, str | None]:
    location = require_location(db, location_id)
    return read_item(response, location, logo_state(db, location))


@router.get(
    "/{location_id}/logo/image",
    response_class=Response,
    responses={200: {"content": {"image/webp": BINARY_IMAGE, "image/svg+xml": BINARY_IMAGE}}},
)
def logo_image(db: LocationDb, request: Request, location_id: UUID) -> Response:
    row = db.get(LocationLogo, location_id)
    if not row:
        raise HTTPException(404, "Logo not found.")
    result = image_response(row.content, row.content_type, row.sha256, request)
    del result.headers["cache-control"]

    return result


@router.put("/{location_id}/logo", response_model=DeliveryReceipt)
def replace_logo(
    db: LocationDb, condition: Condition, location_id: UUID, body: RawPhoto
) -> dict[str, Any]:
    if len(body) > MAX_IMAGE_BYTES:
        raise HTTPException(413, "Logo exceeds 5 MiB.")
    return mutate(
        db,
        condition,
        location_id,
        lock=lock_location,
        operation="replace_location_logo",
        payload=hashlib.sha256(body).hexdigest(),
        inspect=lambda location: logo_state(db, location),
        apply=lambda location: store_logo(db, location.id, body),
    )


@router.delete("/{location_id}/logo", response_model=DeliveryReceipt)
def remove_logo(db: LocationDb, condition: Condition, location_id: UUID) -> dict[str, Any]:
    def apply(location: HikingLocation) -> None:
        row = db.get(LocationLogo, location.id)
        if row:
            db.delete(row)

    return mutate(
        db,
        condition,
        location_id,
        lock=lock_location,
        operation="remove_location_logo",
        payload=None,
        inspect=lambda location: logo_state(db, location),
        apply=apply,
    )
