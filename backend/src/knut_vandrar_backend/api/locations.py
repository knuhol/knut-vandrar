"""Destination CRUD and reusable localized response construction."""

import hashlib
from typing import Annotated, Any
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.editing import (
    TranslatedSectionPatch,
    check_image_revision,
    editable_fields,
)
from knut_vandrar_backend.api.image_uploads import (
    IMAGE_RESPONSES,
    ImageBody,
    image_response,
    image_upload_error,
)
from knut_vandrar_backend.api.schemas.location import (
    DiscoveryBounds,
    LocationCreate,
    LocationRead,
    LocationWrite,
    RatingWrite,
    TranslationMetadata,
)
from knut_vandrar_backend.api.schemas.pagination import Limit, Offset, Page
from knut_vandrar_backend.api.tag_registry import tags_for
from knut_vandrar_backend.database.dependencies import get_db, has_published_hikes
from knut_vandrar_backend.hikes.publication import normalize_discoveries
from knut_vandrar_backend.media.encoding import MAX_LOGO_PIXELS, ImageEncodingError, optimize_images
from knut_vandrar_backend.media.svg_logo import InvalidSVG, sanitize_svg_logo
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import (
    HikingLocation,
    LocationCountry,
    LocationLogo,
    LocationMonth,
    LocationOvernightOption,
    LocationRating,
    LocationRestriction,
    LocationWaterSource,
)
from knut_vandrar_backend.tags.service import (
    assignments,
    write_assignments,
)
from knut_vandrar_backend.tracking.discovery import lock_tracking
from knut_vandrar_backend.translations.content import set_source
from knut_vandrar_backend.translations.lifecycle import retire_units
from knut_vandrar_backend.translations.public import localized_content, missing_for_location

router = APIRouter(prefix="/api/locations", tags=["locations"])
DatabaseSession = Annotated[Session, Depends(get_db)]
COLLECTIONS: dict[str, tuple[Any, str]] = {
    "country_codes": (LocationCountry, "country_code"),
    "hiking_months": (LocationMonth, "month"),
    "water_sources": (LocationWaterSource, "source_type"),
    "overnight_options": (LocationOvernightOption, "accommodation_type"),
    "overnight_restrictions": (LocationRestriction, "restriction_type"),
}
# Preserve unknown vs explicitly known months independently of the month rows.


def require_location(db: Session, location_id: UUID, *, for_update: bool = False) -> HikingLocation:
    entity = db.get(HikingLocation, location_id, with_for_update=for_update)
    if entity is None:
        raise HTTPException(404, "Location not found")
    return entity


def lock_logo_owner(db: Session, location_id: UUID, draft_only: bool) -> HikingLocation:
    entity = require_location(db, location_id, for_update=True)
    if draft_only and entity.published:
        raise HTTPException(412, {"code": "context_changed"})
    return entity


def read_location(
    db: Session,
    entity: HikingLocation,
    request: Request,
    locale: str,
) -> LocationRead:
    text, metadata = localized_content(db, "location", entity.id, locale)
    values: dict[str, Any] = {}
    for key, (model, column) in COLLECTIONS.items():
        values[key] = list(
            db.scalars(
                select(getattr(model, column))
                .where(model.location_id == entity.id)
                .order_by(getattr(model, column))
            ).all()
        )
    if not entity.hiking_months_known:
        values["hiking_months"] = None
    rating = db.get(LocationRating, entity.id)
    logo_revision = db.scalar(
        select(LocationLogo.sha256).where(LocationLogo.location_id == entity.id)
    )
    return LocationRead(
        image_revision=logo_revision,
        id=entity.id,
        kind=entity.kind,
        discovery_bounds=DiscoveryBounds.model_validate(entity.discovery_bounds)
        if entity.discovery_bounds is not None
        else None,
        published=entity.published,
        official_url=entity.official_url,
        logo_url=str(request.url_for("get_location_logo", location_id=str(entity.id)))
        if logo_revision
        else None,
        information_checked_at=entity.information_checked_at,
        water_sources_status=entity.water_sources_status,
        overnight_options_status=entity.overnight_options_status,
        overnight_restrictions_status=entity.overnight_restrictions_status,
        name=text.name,
        tags=tags_for(db, entity, locale),
        season_note=text.season_note,
        overnight_restrictions_note=text.overnight_restrictions_note,
        ratings=RatingWrite.model_validate(rating, from_attributes=True) if rating else None,
        translation=TranslationMetadata(**metadata),
        **values,
    )


def save_location(
    db: Session,
    entity: HikingLocation,
    payload: LocationWrite,
    confirmed: dict[str, dict[str, UUID]] | None = None,
) -> None:
    validate_tags = entity.kind != payload.kind or set(assignments(db, entity)) != set(
        payload.tag_ids
    )
    fields = payload.model_dump(
        exclude={"english", "ratings", "translation_changes", "tag_ids", *COLLECTIONS}
    )
    if "discovery_bounds" not in payload.model_fields_set and payload.kind == "area":
        fields.pop("discovery_bounds", None)
    if payload.kind != "area":
        fields["discovery_bounds"] = None
    fields["official_url"] = str(payload.official_url) if payload.official_url else None
    for key, value in fields.items():
        setattr(entity, key, value)
    entity.hiking_months_known = payload.hiking_months is not None
    db.add(entity)
    db.flush()
    if validate_tags or len(set(payload.tag_ids)) != len(payload.tag_ids):
        write_assignments(db, entity, payload.tag_ids)
    for key, (model, column) in COLLECTIONS.items():
        db.execute(delete(model).where(model.location_id == entity.id))
        for value in getattr(payload, key) or []:
            db.add(model(location_id=entity.id, **{column: value}))
    rating = db.get(LocationRating, entity.id)
    if payload.ratings is None:
        if rating:
            db.delete(rating)
    else:
        if rating is None:
            rating = LocationRating(location_id=entity.id)
            db.add(rating)
        for key, value in payload.ratings.model_dump().items():
            setattr(rating, key, value)
    set_source(db, "location", entity, payload.english.model_dump(), confirmed)


@router.get("", response_model=Page[LocationRead])
def list_locations(
    request: Request, db: DatabaseSession, locale: str = "en", limit: Limit = 10, offset: Offset = 0
) -> Page[LocationRead]:
    entities = db.scalars(
        select(HikingLocation)
        .where(~missing_for_location(db, HikingLocation.id, locale))
        .order_by(HikingLocation.published, HikingLocation.id)
        .limit(limit)
        .offset(offset)
    ).all()
    return Page(
        items=[read_location(db, entity, request, locale) for entity in entities],
        total=db.scalar(
            select(func.count())
            .select_from(HikingLocation)
            .where(~missing_for_location(db, HikingLocation.id, locale))
        )
        or 0,
        limit=limit,
        offset=offset,
    )


@router.post("", response_model=LocationRead, status_code=201)
def create_location(payload: LocationCreate, request: Request, db: DatabaseSession) -> LocationRead:
    entity = HikingLocation(id=uuid4())
    finish_translations = payload.prepare_translations(db, entity.id, "location")
    save_location(db, entity, payload)
    result = read_location(db, entity, request, "en")
    result.section_translations = finish_translations() or None
    db.commit()
    return result


@router.get("/{location_id}", response_model=LocationRead)
def get_location(
    location_id: UUID, request: Request, db: DatabaseSession, locale: str = "en"
) -> LocationRead:
    if db.scalar(select(missing_for_location(db, location_id, locale))):
        raise HTTPException(404, "Location translation not found")
    return read_location(db, require_location(db, location_id), request, locale)


@router.patch("/{location_id}", response_model=LocationRead)
def patch_location(
    location_id: UUID, patch: TranslatedSectionPatch, request: Request, db: DatabaseSession
) -> LocationRead:
    entity = db.get(HikingLocation, location_id, with_for_update=True)
    if entity is None:
        raise HTTPException(404, "Location not found")
    current = editable_fields(
        LocationWrite, read_location(db, entity, request, "en").model_dump(mode="json")
    )
    context = {"published": entity.published} if patch.context else None
    updated = patch.validate_values(LocationWrite, patch.apply(current, context=context))
    finish_translations = patch.prepare_translations(db, location_id, "location")
    save_location(
        db,
        entity,
        updated,
        patch.protected_translation_removals,
    )
    result = read_location(db, entity, request, "en")
    result.section_translations = finish_translations() or None
    db.commit()
    return result


@router.put("/{location_id}", response_model=LocationRead)
def update_location(
    location_id: UUID, payload: LocationWrite, request: Request, db: DatabaseSession
) -> LocationRead:
    entity = db.get(HikingLocation, location_id, with_for_update=True)
    if entity is None:
        raise HTTPException(404, "Location not found")
    save_location(db, entity, payload)
    db.commit()
    return read_location(db, entity, request, "en")


class LocationPublication(BaseModel):
    published: bool


@router.post("/{location_id}/publication", response_model=LocationRead)
def set_location_publication(
    location_id: UUID, payload: LocationPublication, request: Request, db: DatabaseSession
) -> LocationRead:
    lock_tracking(db)
    entity = db.get(HikingLocation, location_id, with_for_update=True)
    if entity is None:
        raise HTTPException(404, "Location not found")
    if not payload.published and db.scalar(select(has_published_hikes(entity.id))):
        raise HTTPException(
            409, "Unpublish or reassign linked hikes before reverting this location to draft."
        )
    if payload.published and not db.scalar(
        select(LocationCountry.country_code)
        .where(LocationCountry.location_id == entity.id)
        .limit(1)
    ):
        raise HTTPException(
            422, [{"loc": ["country_codes"], "msg": "Select at least one country."}]
        )
    entity.published = payload.published
    db.flush()
    if entity.published:
        normalize_discoveries(db, location_id=entity.id)
    result = read_location(db, entity, request, "en")
    db.commit()
    return result


@router.delete("/{location_id}", status_code=204)
def delete_location(location_id: UUID, db: DatabaseSession) -> Response:
    from knut_vandrar_backend.models.track import TrackCollection

    entity = db.get(HikingLocation, location_id, with_for_update=True)
    if entity is None:
        raise HTTPException(404, "Location not found")
    if db.scalar(select(Hike.id).where(Hike.location_id == location_id).limit(1)):
        raise HTTPException(
            409, "Change the location on linked hikes before deleting this location."
        )
    if db.scalar(
        select(TrackCollection.id).where(TrackCollection.location_id == location_id).limit(1)
    ):
        raise HTTPException(
            409, "Delete or replace linked route templates before deleting this location."
        )
    retire_units(db, "location", [location_id])
    db.delete(entity)
    db.commit()
    return Response(status_code=204)


@router.put(
    "/{location_id}/logo",
    response_model=LocationRead,
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                "application/octet-stream": {"schema": {"type": "string", "format": "binary"}}
            },
        }
    },
)
def upload_location_logo(
    location_id: UUID,
    content: ImageBody,
    request: Request,
    db: DatabaseSession,
    expected: str | None = None,
    draft_only: bool = False,
) -> LocationRead:
    entity = lock_logo_owner(db, location_id, draft_only)
    current = db.get(LocationLogo, location_id)
    check_image_revision(expected, current.sha256 if current else None)
    if content.lstrip().startswith((b"<", b"\x00<", b"\xef\xbb\xbf", b"\xff\xfe", b"\xfe\xff")):
        try:
            content = sanitize_svg_logo(content)
        except InvalidSVG as error:
            raise HTTPException(415, str(error)) from error
        mime = "image/svg+xml"
    else:
        try:
            variants, _ = optimize_images(
                content, {"logo": (512, 82)}, lossless=True, max_pixels=MAX_LOGO_PIXELS
            )
        except ImageEncodingError as error:
            raise image_upload_error(error) from error
        content, mime = variants["logo"], "image/webp"
    logo = db.get(LocationLogo, location_id) or LocationLogo(location_id=location_id)
    logo.content, logo.content_type, logo.sha256 = (
        content,
        mime,
        hashlib.sha256(content).hexdigest(),
    )
    db.add(logo)
    db.commit()
    return read_location(db, entity, request, "en")


@router.get(
    "/{location_id}/logo",
    name="get_location_logo",
    response_class=Response,
    responses=IMAGE_RESPONSES,
)
def get_location_logo(location_id: UUID, request: Request, db: DatabaseSession) -> Response:
    logo = db.get(LocationLogo, location_id)
    if logo is None:
        raise HTTPException(404, "Logo not found")
    return image_response(logo.content, logo.content_type, logo.sha256, request)


@router.delete("/{location_id}/logo", status_code=204)
def delete_location_logo(
    location_id: UUID, db: DatabaseSession, expected: str | None = None, draft_only: bool = False
) -> Response:
    lock_logo_owner(db, location_id, draft_only)
    logo = db.get(LocationLogo, location_id)
    check_image_revision(expected, logo.sha256 if logo else None)
    if logo:
        db.delete(logo)
    db.commit()
    return Response(status_code=204)
