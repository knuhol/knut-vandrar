"""Destination CRUD and reusable localized response construction."""

import hashlib
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel
from sqlalchemy import ColumnElement, delete, func, select, true
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.auth import AdminViewer
from knut_vandrar_backend.api.editing import (
    TranslatedSectionPatch,
    check_image_revision,
    editable_fields,
    require_editorial_completeness,
)
from knut_vandrar_backend.api.image_uploads import (
    IMAGE_RESPONSES,
    ImageBody,
    image_response,
    image_upload_error,
)
from knut_vandrar_backend.api.location_reads import COLLECTIONS, read_location, read_locations
from knut_vandrar_backend.api.schemas.location import (
    LocationCreate,
    LocationDetailRead,
    LocationRead,
    LocationWrite,
)
from knut_vandrar_backend.api.schemas.pagination import Limit, Offset, Page
from knut_vandrar_backend.database.dependencies import get_db, has_published_hikes
from knut_vandrar_backend.hikes.publication import normalize_discoveries
from knut_vandrar_backend.locations.geometry import read_polygon
from knut_vandrar_backend.locations.photos import retire_photos
from knut_vandrar_backend.locations.publication import publication_gaps
from knut_vandrar_backend.media.encoding import MAX_LOGO_PIXELS, ImageEncodingError, optimize_images
from knut_vandrar_backend.media.svg_logo import InvalidSVG, sanitize_svg_logo
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import (
    HikingLocation,
    LocationCountry,
    LocationLogo,
    LocationRating,
)
from knut_vandrar_backend.models.reference import Language
from knut_vandrar_backend.models.track import TrackCollection
from knut_vandrar_backend.tags.service import (
    assignments,
    write_assignments,
)
from knut_vandrar_backend.tracking.discovery import lock_tracking
from knut_vandrar_backend.translations.content import set_source
from knut_vandrar_backend.translations.fields import SOURCE
from knut_vandrar_backend.translations.lifecycle import retire_units
from knut_vandrar_backend.translations.public import location_missing

router = APIRouter(prefix="/api/locations", tags=["locations"])
DatabaseSession = Annotated[Session, Depends(get_db)]


def require_location(db: Session, location_id: UUID, *, for_update: bool = False) -> HikingLocation:
    entity = db.get(HikingLocation, location_id, with_for_update=for_update)
    if entity is None:
        raise HTTPException(404, "Location not found")

    return entity


def lock_location_media(db: Session, location_id: UUID, draft_only: bool) -> HikingLocation:
    entity = require_location(db, location_id, for_update=True)
    if draft_only and entity.published:
        raise HTTPException(412, {"code": "context_changed"})

    return entity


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
        exclude={"source", "ratings", "translation_changes", "tag_ids", *COLLECTIONS}
    )
    if payload.kind != "area" and entity.polygon is not None:
        raise HTTPException(
            409, "Remove the saved polygon before changing this hiking area to a trail."
        )
    if "main_template_id" not in payload.model_fields_set and payload.kind == "trail":
        fields.pop("main_template_id")
    elif payload.main_template_id:
        template = db.get(TrackCollection, payload.main_template_id, with_for_update=True)
        if payload.kind != "trail" or not template or template.location_id != entity.id:
            raise HTTPException(
                422,
                [
                    {
                        "loc": ["main_template_id"],
                        "msg": "Select a template belonging to this trail.",
                    }
                ],
            )

    if payload.official_url:
        fields["official_url"] = str(payload.official_url)
    else:
        fields["official_url"] = None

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

    set_source(db, "location", entity, payload.source.model_dump(), confirmed)


@router.get("", response_model=Page[LocationRead])
def list_locations(
    request: Request,
    db: DatabaseSession,
    admin: AdminViewer,
    locale: str = "en",
    limit: Limit = 10,
    offset: Offset = 0,
) -> Page[LocationRead]:
    visible: ColumnElement[bool] = true()
    if not admin:
        enabled = select(Language.code).where(Language.code == locale, Language.enabled).exists()
        visible = enabled & ~location_missing(db, HikingLocation.id, locale)

    entities = db.scalars(
        select(HikingLocation)
        .where(visible)
        .order_by(HikingLocation.published, HikingLocation.id)
        .limit(limit)
        .offset(offset)
    ).all()
    locations = read_locations(db, entities, request, [locale])

    return Page(
        items=[locations[entity.id, locale] for entity in entities],
        total=db.scalar(select(func.count()).select_from(HikingLocation).where(visible)) or 0,
        limit=limit,
        offset=offset,
    )


@router.post("", response_model=LocationDetailRead, status_code=201)
def create_location(
    payload: LocationCreate, request: Request, db: DatabaseSession
) -> LocationDetailRead:
    entity = HikingLocation(id=uuid4())
    finish_translations = payload.prepare_translations(db, entity.id, "location")
    save_location(db, entity, payload)
    result = read_location(db, entity, request, SOURCE, include_unnamed_tags=True)
    result.section_translations = finish_translations() or None
    require_editorial_completeness(db, "location", entity.id)
    db.commit()

    return result


@router.get("/{location_id}", response_model=LocationDetailRead)
def get_location(
    location_id: UUID, request: Request, db: DatabaseSession, admin: AdminViewer, locale: str = "en"
) -> LocationDetailRead:
    enabled = select(Language.code).where(Language.code == locale, Language.enabled).exists()
    if not admin and db.scalar(select(~enabled | location_missing(db, location_id, locale))):
        raise HTTPException(404, "Location translation not found")

    return read_location(
        db,
        require_location(db, location_id),
        request,
        locale,
        include_unnamed_tags=admin and locale == SOURCE,
    )


@router.patch("/{location_id}", response_model=LocationDetailRead)
def patch_location(
    location_id: UUID, patch: TranslatedSectionPatch, request: Request, db: DatabaseSession
) -> LocationDetailRead:
    lock_tracking(db)
    entity = db.get(HikingLocation, location_id, with_for_update=True)
    if entity is None:
        raise HTTPException(404, "Location not found")

    current = editable_fields(
        LocationWrite,
        read_location(db, entity, request, SOURCE, include_unnamed_tags=True).model_dump(
            mode="json"
        ),
    )

    if patch.context:
        context = {"published": entity.published}
    else:
        context = None

    updated = patch.validate_values(LocationWrite, patch.apply(current, context=context))
    finish_translations = patch.prepare_translations(db, location_id, "location")
    save_location(
        db,
        entity,
        updated,
        patch.protected_translation_removals,
    )
    result = read_location(db, entity, request, SOURCE, include_unnamed_tags=True)
    result.section_translations = finish_translations() or None
    require_editorial_completeness(db, "location", entity.id)
    db.commit()

    return result


@router.put("/{location_id}", response_model=LocationDetailRead)
def update_location(
    location_id: UUID, payload: LocationWrite, request: Request, db: DatabaseSession
) -> LocationDetailRead:
    lock_tracking(db)
    entity = db.get(HikingLocation, location_id, with_for_update=True)
    if entity is None:
        raise HTTPException(404, "Location not found")

    save_location(db, entity, payload)
    require_editorial_completeness(db, "location", entity.id)
    db.commit()

    return read_location(db, entity, request, SOURCE, include_unnamed_tags=True)


class LocationPublication(BaseModel):
    published: bool


@router.post("/{location_id}/publication", response_model=LocationDetailRead)
def set_location_publication(
    location_id: UUID, payload: LocationPublication, request: Request, db: DatabaseSession
) -> LocationDetailRead:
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

    if payload.published and not entity.published:
        gaps = publication_gaps(db, entity, verify=True)
        if gaps:
            raise HTTPException(422, [{"loc": [key], "msg": msg} for key, msg in gaps.items()])

    entity.published = payload.published
    db.flush()
    if entity.published:
        require_editorial_completeness(db, "location", entity.id)
        normalize_discoveries(db, location_id=entity.id)

    result = read_location(db, entity, request, SOURCE, include_unnamed_tags=True)
    db.commit()

    return result


@router.delete("/{location_id}", status_code=204)
def delete_location(location_id: UUID, db: DatabaseSession) -> Response:

    lock_tracking(db)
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

    retire_photos(db, location_id=location_id)
    retire_units(db, "location", [location_id])
    db.delete(entity)
    db.commit()

    return Response(status_code=204)


@router.put(
    "/{location_id}/logo",
    response_model=LocationDetailRead,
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
) -> LocationDetailRead:
    entity = lock_location_media(db, location_id, draft_only)
    current = db.get(LocationLogo, location_id)
    revision = None
    if current:
        revision = current.sha256

    check_image_revision(expected, revision)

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

    return read_location(db, entity, request, SOURCE, include_unnamed_tags=True)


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
    lock_location_media(db, location_id, draft_only)
    logo = db.get(LocationLogo, location_id)
    revision = None
    if logo:
        revision = logo.sha256

    check_image_revision(expected, revision)

    if logo:
        db.delete(logo)

    db.commit()

    return Response(status_code=204)


def clear_polygon(location: HikingLocation) -> None:
    location.polygon = None
    location.area_m2 = None
    location.polygon_revision = None
    location.polygon_filename = None


def polygon_owner(
    db: Session, location_id: UUID, expected: str, draft_only: bool
) -> HikingLocation:
    lock_tracking(db)
    location = lock_location_media(db, location_id, draft_only)
    if location.kind != "area":
        raise HTTPException(422, "Only hiking areas support a boundary polygon.")
    if expected != str(location.polygon_revision or "none"):
        raise HTTPException(
            412,
            {
                "code": "polygon_changed",
                "polygon_filename": location.polygon_filename,
                "polygon_revision": str(location.polygon_revision or "none"),
            },
        )

    return location


@router.put(
    "/{location_id}/polygon",
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                "application/octet-stream": {"schema": {"type": "string", "format": "binary"}}
            },
        }
    },
)
def upload_polygon(
    location_id: UUID,
    content: ImageBody,
    db: DatabaseSession,
    request: Request,
    filename: Annotated[str, Query(min_length=1, max_length=255, pattern=r"^[^/\\\x00-\x1f]+$")],
    expected: str,
    optimize: bool = False,
    draft_only: bool = False,
) -> LocationDetailRead:
    try:
        polygon, area = read_polygon(content, optimize)
    except ValueError as error:
        raise HTTPException(422, str(error)) from error
    location = polygon_owner(db, location_id, expected, draft_only)
    location.polygon = polygon
    location.polygon_filename = filename
    location.polygon_revision = uuid4()
    location.area_m2 = area
    db.commit()

    return read_location(db, location, request, SOURCE, include_unnamed_tags=True)


@router.delete("/{location_id}/polygon", status_code=204)
def remove_polygon(
    location_id: UUID, db: DatabaseSession, expected: str, draft_only: bool = False
) -> Response:
    clear_polygon(polygon_owner(db, location_id, expected, draft_only))
    db.commit()

    return Response(status_code=204)
