"""Location-owned gallery edits and scoped access to inherited derivatives."""

import hashlib
from typing import Annotated, Any
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.location_photo_editing import edit_photo, lock_photo_edit
from knut_vandrar_backend.api.location_photos import (
    apply_location_order,
    apply_location_selection,
    gallery_page,
    remove_location_photo,
    selection,
    store_location_photo,
)
from knut_vandrar_backend.api.locations import require_location
from knut_vandrar_backend.api.schemas.photo import LocationSelection, PhotoOrder
from knut_vandrar_backend.editorial.gallery import BINARY_IMAGE, PhotoField, RawPhoto
from knut_vandrar_backend.editorial.operations import (
    Condition,
    LocationDb,
    lock_location,
    mutate,
    read_item,
)
from knut_vandrar_backend.editorial.schemas import DeliveryReceipt, FieldRead, Page
from knut_vandrar_backend.editorial.text import TextChange, change_text, text_item
from knut_vandrar_backend.locations.photos import candidate_id, candidate_key, gallery_entries
from knut_vandrar_backend.media.photos import GALLERY_VARIANTS
from knut_vandrar_backend.media.storage import file_key, media_path
from knut_vandrar_backend.models.editorial import EditorialCredential
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import HikingLocation
from knut_vandrar_backend.models.location_photo import LocationPhoto
from knut_vandrar_backend.models.photo import Photo
from knut_vandrar_backend.settings import settings

router = APIRouter(prefix="/locations/{location_id}/photos")


class Entry(BaseModel):
    id: UUID
    hike_id: UUID | None
    source_id: UUID | None
    candidate: bool
    visible: bool
    available: bool
    pending_publication: bool
    width: int
    height: int
    sort_order: int
    alt: str
    caption: str | None


class Gallery(Page[Entry]):
    cover_id: UUID | None
    featured_ids: list[UUID]


class GalleryOrder(PhotoOrder):
    """Use every Location entry ID returned across all pages, including hidden photos.

    Supply the observed sequence in expected and its complete permutation in ids.
    Inaccessible entries retain their slots. Reordering never edits the linked hike.
    """

    model_config = ConfigDict(extra="forbid")


def reads_hikes(db: Session, request: Request) -> bool:
    return db.get_one(EditorialCredential, request.state.credential_id).can_read


def gallery_state(db: Session, request: Request, location: HikingLocation) -> dict[str, Any]:
    include_unavailable = reads_hikes(db, request)
    query = gallery_entries(location.id, include_unavailable=include_unavailable)
    photos = []
    for row in db.execute(query):
        key = row.id or candidate_key(
            location.id, row.hike_id, row.hike_updated, row.source_id, row.digest, row.photo_updated
        )
        photos.append((key, row.source_id, row.visible, row.digest, row.published, row.private))
    cover, featured = selection(db, location.id, include_unavailable=include_unavailable)

    return dict(photos=photos, cover=cover, featured=featured)


@router.get("", response_model=Gallery)
def list_photos(
    db: LocationDb,
    request: Request,
    response: Response,
    location_id: UUID,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, Any]:
    location = require_location(db, location_id)
    page = gallery_page(
        db,
        location.id,
        "cs",
        limit,
        offset,
        admin=True,
        include_unavailable=reads_hikes(db, request),
    )
    read_item(response, location, gallery_state(db, request, location))

    return page.model_dump()


def resolve(
    db: Session, request: Request, location_id: UUID, item_id: UUID, source_id: UUID | None
) -> tuple[LocationPhoto | None, Photo | LocationPhoto, Hike | None]:
    """Resolve existing usage or the exact lazy candidate without materializing it."""
    local = db.scalar(
        select(LocationPhoto).where(
            LocationPhoto.location_id == location_id, LocationPhoto.id == item_id
        )
    )
    if local and not local.source_id:
        if source_id:
            raise HTTPException(412, "The source changed.")
        return local, local, None
    actual_source = source_id
    if local:
        actual_source = local.source_id
    if actual_source:
        query = (
            select(Photo, Hike)
            .join(Hike, Hike.id == Photo.hike_id)
            .where(Photo.id == actual_source, Hike.location_id == location_id)
        )
        if not reads_hikes(db, request):
            query = query.where(Hike.published, ~Hike.private)
        pair = db.execute(query).one_or_none()
        if pair:
            photo, hike = pair
            if source_id and photo.id != source_id:
                raise HTTPException(412, "The source changed.")
            if local or candidate_id(location_id, hike, photo) == item_id:
                return local, photo, hike
    raise HTTPException(404, "Photo not found in this location.")


def photo_state(
    db: Session, request: Request, location: HikingLocation, item_id: UUID, source_id: UUID | None
) -> dict[str, Any]:
    local, media, hike = resolve(db, request, location.id, item_id, source_id)
    if request.method != "GET":
        # Translation workers lock the text owner, not the gallery. Read its revision
        # under that same lock without materializing a candidate before If-Match.
        if isinstance(media, Photo):
            source_id = media.id
        lock_photo_edit(db, location.id, item_id, source_id)
    inherited = None
    if not local:
        inherited = media.id
    cover, featured = selection(db, location.id)

    return dict(
        id=item_id,
        candidate=not local,
        available=not hike or not hike.private,
        pending_publication=bool(hike and not hike.private and not hike.published),
        digest=media.digest,
        visible=bool(local and local.visible),
        cover=item_id == cover,
        featured=item_id in featured,
        variants=list(sorted(media.derivatives)),
        alt=text_item(db, "location_photo", item_id, "alt", inherited_from=inherited),
        caption=text_item(db, "location_photo", item_id, "caption", inherited_from=inherited),
    )


class PhotoDetail(BaseModel):
    id: UUID
    candidate: bool
    available: bool
    pending_publication: bool
    digest: str
    visible: bool
    cover: bool
    featured: bool
    variants: list[str]
    alt: FieldRead
    caption: FieldRead


@router.get("/{item_id:uuid}", response_model=PhotoDetail)
def read_photo(
    db: LocationDb,
    request: Request,
    response: Response,
    location_id: UUID,
    item_id: UUID,
    source_id: UUID | None = None,
) -> dict[str, Any]:
    location = require_location(db, location_id)
    return read_item(response, location, photo_state(db, request, location, item_id, source_id))


@router.get(
    "/{item_id:uuid}/images/{variant}",
    response_class=FileResponse,
    responses={200: {"content": {"image/webp": BINARY_IMAGE}}},
)
def read_variant(
    db: LocationDb,
    request: Request,
    location_id: UUID,
    item_id: UUID,
    variant: str,
    source_id: UUID | None = None,
) -> FileResponse:
    _, media, _ = resolve(db, request, location_id, item_id, source_id)
    if variant not in GALLERY_VARIANTS or variant not in media.derivatives:
        raise HTTPException(404, "Processed image not found.")
    path = media_path(settings.media_root, file_key(media.derivatives[variant].sha256))
    if not path.is_file():
        raise HTTPException(503, "The processed image is unavailable.")

    return FileResponse(path, media_type="image/webp")


@router.patch("/{item_id:uuid}/{field}", response_model=DeliveryReceipt)
def edit_text(
    db: LocationDb,
    condition: Condition,
    location_id: UUID,
    item_id: UUID,
    field: PhotoField,
    body: TextChange,
    source_id: UUID | None = None,
) -> dict[str, Any]:
    def apply(location: HikingLocation) -> UUID:
        photo = edit_photo(db, location.id, item_id, source_id)
        return change_text(db, "location_photo", photo, field, body)

    return mutate(
        db,
        condition,
        location_id,
        lock=lock_location,
        operation="update_location_photo_text",
        payload=[source_id, body],
        inspect=lambda location: photo_state(db, condition.request, location, item_id, source_id),
        apply=apply,
        item_id=item_id,
        field=field,
        locales=tuple(body.values),
    )


@router.post("", response_model=DeliveryReceipt)
def upload(
    db: LocationDb, condition: Condition, location_id: UUID, body: RawPhoto
) -> dict[str, Any]:
    digest = hashlib.sha256(body).hexdigest()

    def apply(location: HikingLocation) -> UUID:
        return store_location_photo(db, location.id, body, uuid4(), digest).id

    return mutate(
        db,
        condition,
        location_id,
        lock=lock_location,
        operation="upload_location_photo",
        payload=digest,
        inspect=lambda location: gallery_state(db, condition.request, location),
        apply=apply,
        media=True,
    )


@router.put("/order", response_model=DeliveryReceipt)
def reorder(
    db: LocationDb, condition: Condition, location_id: UUID, body: GalleryOrder
) -> dict[str, Any]:
    return mutate(
        db,
        condition,
        location_id,
        lock=lock_location,
        operation="order_location_photos",
        payload=body,
        inspect=lambda location: gallery_state(db, condition.request, location),
        apply=lambda location: apply_location_order(
            db, location.id, body, include_unavailable=reads_hikes(db, condition.request)
        ),
    )


@router.put("/selection", response_model=DeliveryReceipt)
def select_photos(
    db: LocationDb, condition: Condition, location_id: UUID, body: LocationSelection
) -> dict[str, Any]:
    def apply(location: HikingLocation) -> None:
        for change in body.visibility:
            resolve(db, condition.request, location.id, change.id, change.source_id)
        if not reads_hikes(db, condition.request):
            # A Locations-only grant cannot replace a hidden selection or guess a draft photo ID.
            cover, featured = selection(db, location.id)
            keys: set[UUID] = set()
            if body.cover:
                keys.update(key for key in (cover, body.cover.photo_id) if key)
            if body.featured:
                keys.update(featured + body.featured.ids)
            for key in keys.difference(change.id for change in body.visibility):
                resolve(db, condition.request, location.id, key, None)
        apply_location_selection(db, location.id, body)

    return mutate(
        db,
        condition,
        location_id,
        lock=lock_location,
        operation="select_location_photos",
        payload=body,
        inspect=lambda location: gallery_state(db, condition.request, location),
        apply=apply,
        media=True,
    )


@router.delete("/{item_id:uuid}", response_model=DeliveryReceipt)
def delete_photo(
    db: LocationDb, condition: Condition, location_id: UUID, item_id: UUID, was_cover: bool = False
) -> dict[str, Any]:
    return mutate(
        db,
        condition,
        location_id,
        lock=lock_location,
        operation="delete_location_photo",
        payload=was_cover,
        inspect=lambda location: photo_state(db, condition.request, location, item_id, None),
        apply=lambda location: remove_location_photo(db, location.id, item_id, was_cover),
        item_id=item_id,
        media=True,
    )
