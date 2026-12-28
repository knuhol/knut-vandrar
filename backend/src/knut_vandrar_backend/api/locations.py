"""Destination CRUD and reusable localized response construction."""

import hashlib
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import ColumnElement, delete, func, select, true
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.auth import AdminViewer, require_admin_auth
from knut_vandrar_backend.api.editing import (
    TranslatedSectionPatch,
    check_image_revision,
    editable_fields,
    require_editorial_completeness,
)
from knut_vandrar_backend.api.hike_imports import withdraw_hike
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
    LocationFacts,
    LocationRead,
    LocationWrite,
)
from knut_vandrar_backend.api.schemas.pagination import Limit, Offset, Page
from knut_vandrar_backend.database.dependencies import get_db
from knut_vandrar_backend.hikes.publication import (
    normalize_discoveries,
    publication_issues,
    publication_revision,
)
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
from knut_vandrar_backend.translations.fields import SOURCE, STORES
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
    changed_kind = entity.kind != payload.kind
    if payload.kind != "area" and entity.polygon is not None:
        raise HTTPException(
            409, "Remove the saved polygon before changing this hiking area to a trail."
        )
    if payload.main_template_id:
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

    entity.kind = payload.kind
    if "main_template_id" in payload.model_fields_set or payload.kind != "trail":
        entity.main_template_id = payload.main_template_id
    save_facts(db, entity, payload, changed_kind=changed_kind)
    set_source(db, "location", entity, payload.source.model_dump(), confirmed)


def save_facts(
    db: Session, entity: HikingLocation, payload: LocationFacts, *, changed_kind: bool = False
) -> None:
    validate_tags = changed_kind or set(assignments(db, entity)) != set(payload.tag_ids)
    fields = payload.model_dump(
        include=set(LocationFacts.model_fields) - {"ratings", "tag_ids", *COLLECTIONS}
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


class PublicationHike(BaseModel):
    id: UUID
    name: str


class PublicationOptions(BaseModel):
    published: bool
    name: str
    revision: str
    hikes: list[PublicationHike]


def publication_options(
    db: Session, entity: HikingLocation, *, lock: bool
) -> tuple[PublicationOptions, dict[UUID, Hike]]:
    query = (
        select(Hike)
        .where(Hike.location_id == entity.id, Hike.published == entity.published)
        .order_by(Hike.id)
    )
    if lock:
        query = query.with_for_update()
    name = STORES["location"].title(db, entity.id, str(entity.id))
    hikes = {}
    links = []
    revision = hashlib.sha256(repr((entity.id, entity.updated_at, entity.published, name)).encode())
    for hike in db.scalars(query):
        if not entity.published and publication_issues(db, hike, publishing_location_id=entity.id):
            continue
        hikes[hike.id] = hike
        revision.update(hike.id.bytes)
        revision.update(publication_revision(hike).encode())
        links.append(
            PublicationHike(id=hike.id, name=STORES["hike"].title(db, hike.id, str(hike.id)))
        )
    links.sort(key=lambda link: link.name.casefold())

    return PublicationOptions(
        published=entity.published, name=name, revision=revision.hexdigest(), hikes=links
    ), hikes


@router.get(
    "/{location_id}/publication",
    dependencies=[Depends(require_admin_auth)],
    openapi_extra={"x-admin-only": True},
)
def location_publication_options(location_id: UUID, db: DatabaseSession) -> PublicationOptions:
    options, _ = publication_options(db, require_location(db, location_id), lock=False)
    return options


class LocationPublication(BaseModel):
    model_config = ConfigDict(extra="forbid")
    published: bool
    revision: str | None = None
    hike_ids: list[UUID] = Field(default_factory=list)


@router.post("/{location_id}/publication", response_model=LocationDetailRead)
def set_location_publication(
    location_id: UUID, payload: LocationPublication, request: Request, db: DatabaseSession
) -> LocationDetailRead:
    lock_tracking(db)
    entity = db.get(HikingLocation, location_id, with_for_update=True)
    if entity is None:
        raise HTTPException(404, "Location not found")
    selected = set(payload.hike_ids)
    if len(selected) != len(payload.hike_ids):
        raise HTTPException(422, "Each hike may be selected once.")
    hikes: dict[UUID, Hike] = {}
    if payload.revision or selected or not payload.published:
        options, hikes = publication_options(db, entity, lock=True)
        if payload.revision:
            if payload.published == entity.published or options.revision != payload.revision:
                raise HTTPException(412, "The publication options changed. Review them again.")
        elif selected or (entity.published and hikes):
            raise HTTPException(409, "Confirm changes to linked hikes before continuing.")
        if not selected.issubset(hikes) or (
            not payload.published and entity.published and selected != hikes.keys()
        ):
            raise HTTPException(412, "Review the current linked hikes before continuing.")
    if payload.published and not db.scalar(
        select(LocationCountry.country_code)
        .where(LocationCountry.location_id == entity.id)
        .limit(1)
    ):
        raise HTTPException(
            422, [{"loc": ["country_codes"], "msg": "Select at least one country."}]
        )

    if payload.published and not entity.published:
        gaps = publication_gaps(db, entity)
        if gaps:
            raise HTTPException(422, [{"loc": [key], "msg": msg} for key, msg in gaps.items()])

    if not payload.published:
        for hike_id in selected:
            withdraw_hike(db, hikes[hike_id], with_location=True)
    entity.published = payload.published
    db.flush()
    if entity.published:
        require_editorial_completeness(db, "location", entity.id)
        for hike_id in selected:
            hike = hikes[hike_id]
            hike.published, hike.provisional = True, False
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

    store_logo(db, location_id, content)
    db.commit()

    return read_location(db, entity, request, SOURCE, include_unnamed_tags=True)


def store_logo(db: Session, location_id: UUID, content: bytes) -> None:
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
