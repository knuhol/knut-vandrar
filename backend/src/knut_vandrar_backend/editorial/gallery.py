"""Hike-owned gallery operations for the editorial API."""

import hashlib
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.image_uploads import image_upload_error
from knut_vandrar_backend.api.photos import (
    apply_cover,
    apply_featured,
    apply_photo_order,
    remove_photo,
    store_gallery_photo,
)
from knut_vandrar_backend.api.schemas.photo import PhotoCoverWrite, PhotoFeaturedWrite, PhotoOrder
from knut_vandrar_backend.editorial.operations import (
    Condition,
    Db,
    hike_record,
    lock_hike,
    mutate,
    read_item,
)
from knut_vandrar_backend.editorial.schemas import (
    DeliveryReceipt,
    FieldRead,
    GallerySelection,
    Page,
    PhotoItem,
)
from knut_vandrar_backend.editorial.text import TextChange, change_text, text_item
from knut_vandrar_backend.media.encoding import ImageEncodingError
from knut_vandrar_backend.media.photos import GALLERY_VARIANTS, process_photo
from knut_vandrar_backend.media.storage import file_key, media_path
from knut_vandrar_backend.models.editorial import EditorialCredential
from knut_vandrar_backend.models.hike import Hike, HikeCover
from knut_vandrar_backend.models.photo import FEATURED_PHOTO_LIMIT, Photo
from knut_vandrar_backend.settings import settings

router = APIRouter(prefix="/hikes/{hike_id}")
PhotoField = Literal["caption", "alt"]
BINARY_IMAGE = {"schema": {"type": "string", "format": "binary"}}


def binary_upload(
    request: Request, body: Annotated[bytes, Body(media_type="application/octet-stream")]
) -> bytes:
    # Admission meters uploads by this exact content type.
    if request.headers.getlist("content-type") != ["application/octet-stream"]:
        raise HTTPException(415, "Send the original bytes as application/octet-stream.")

    return body


RawPhoto = Annotated[bytes, Depends(binary_upload)]


def photo_in(db: Session, hike_id: UUID, item_id: UUID) -> Photo:
    row = db.scalar(select(Photo).where(Photo.hike_id == hike_id, Photo.id == item_id))
    if row is None:
        raise HTTPException(404, "Photo not found in this hike.")

    return row


def photo_item(db: Session, hike: Hike, item_id: UUID) -> dict[str, Any]:
    row = photo_in(db, hike.id, item_id)
    cover = db.get(HikeCover, hike.id)

    return dict(
        id=row.id,
        digest=row.digest,
        width=row.width,
        height=row.height,
        type=row.original_type,
        position=row.sort_order,
        featured_slot=row.featured_slot,
        cover=bool(cover and cover.photo_id == row.id),
        variants={key: value.sha256 for key, value in row.derivatives.items()},
        caption=text_item(db, "photo", row.id, "caption"),
        alt=text_item(db, "photo", row.id, "alt"),
    )


def gallery_state(db: Session, hike: Hike) -> dict[str, Any]:
    photos = db.execute(
        select(Photo.id, Photo.digest, Photo.featured_slot)
        .where(Photo.hike_id == hike.id)
        .order_by(Photo.sort_order, Photo.id)
    ).all()
    featured = sorted(
        (row.featured_slot, row.id) for row in photos if row.featured_slot is not None
    )
    cover = db.get(HikeCover, hike.id)
    cover_id = None
    if cover:
        cover_id = cover.photo_id

    return dict(
        ids=[row.id for row in photos],
        digests=[row.digest for row in photos],
        featured=[identity for _, identity in featured],
        cover=cover_id,
    )


@router.get("/photos", response_model=Page[PhotoItem])
def list_gallery(
    db: Db,
    response: Response,
    hike_id: UUID,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, Any]:
    hike = hike_record(db, hike_id)
    state = read_item(response, hike, gallery_state(db, hike))

    return dict(
        items=[photo_item(db, hike, item) for item in state["ids"][offset : offset + limit]],
        total=len(state["ids"]),
        offset=offset,
        limit=limit,
    )


@router.get("/photos/order", response_model=GallerySelection)
@router.get("/photos/featured", response_model=GallerySelection)
@router.get("/cover", response_model=GallerySelection)
def read_selection(db: Db, response: Response, hike_id: UUID) -> dict[str, Any]:
    hike = hike_record(db, hike_id)
    return read_item(response, hike, gallery_state(db, hike))


class Selection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ids: list[UUID] = Field(max_length=10000)


class Featured(Selection):
    ids: list[UUID] = Field(max_length=FEATURED_PHOTO_LIMIT)


class Cover(BaseModel):
    model_config = ConfigDict(extra="forbid")
    photo_id: UUID | None


@router.put("/photos/order", response_model=DeliveryReceipt)
def order(db: Db, hike_id: UUID, body: Selection, condition: Condition) -> dict[str, Any]:
    def apply(hike: Hike) -> None:
        if not body.ids and not gallery_state(db, hike)["ids"]:
            return
        apply_photo_order(db, hike.id, PhotoOrder(ids=body.ids))

    return mutate(
        db,
        condition,
        hike_id,
        lock=lock_hike,
        operation="order_photos",
        payload=body,
        inspect=lambda hike: gallery_state(db, hike),
        apply=apply,
    )


@router.put("/photos/featured", response_model=DeliveryReceipt)
def featured(db: Db, hike_id: UUID, body: Featured, condition: Condition) -> dict[str, Any]:
    def apply(hike: Hike) -> None:
        previous = gallery_state(db, hike)["featured"]
        apply_featured(db, hike.id, PhotoFeaturedWrite(expected=previous, ids=body.ids))

    return mutate(
        db,
        condition,
        hike_id,
        lock=lock_hike,
        operation="select_featured",
        payload=body,
        inspect=lambda hike: gallery_state(db, hike),
        apply=apply,
    )


@router.put("/cover", response_model=DeliveryReceipt)
def cover(db: Db, hike_id: UUID, body: Cover, condition: Condition) -> dict[str, Any]:
    def apply(hike: Hike) -> UUID | None:
        previous = gallery_state(db, hike)["cover"]
        if body.photo_id:
            photo_in(db, hike.id, body.photo_id)
        apply_cover(db, hike.id, PhotoCoverWrite(expected=previous, photo_id=body.photo_id))

        return body.photo_id

    return mutate(
        db,
        condition,
        hike_id,
        lock=lock_hike,
        operation="select_cover",
        payload=body,
        inspect=lambda hike: gallery_state(db, hike),
        apply=apply,
        media=True,
    )


@router.get("/photos/{item_id:uuid}", response_model=PhotoItem)
def read_photo_item(db: Db, hike_id: UUID, item_id: UUID, response: Response) -> dict[str, Any]:
    hike = hike_record(db, hike_id)
    return read_item(response, hike, photo_item(db, hike, item_id))


@router.get(
    "/photos/{item_id:uuid}/images/{variant}",
    response_class=FileResponse,
    responses={200: {"content": {"image/webp": BINARY_IMAGE}}},
)
def image(db: Db, hike_id: UUID, item_id: UUID, variant: str) -> FileResponse:
    photo = photo_in(db, hike_id, item_id)
    if variant not in GALLERY_VARIANTS or variant not in photo.derivatives:
        raise HTTPException(404, "Processed image not found.")
    path = media_path(settings.media_root, file_key(photo.derivatives[variant].sha256))
    if not path.is_file():
        raise HTTPException(503, "The processed image is unavailable.")

    return FileResponse(path, media_type="image/webp")


@router.get("/photos/{item_id:uuid}/{field}", response_model=FieldRead)
def read_photo_text(
    db: Db, hike_id: UUID, item_id: UUID, field: PhotoField, response: Response
) -> dict[str, Any]:
    hike = hike_record(db, hike_id)
    photo_in(db, hike.id, item_id)

    return read_item(response, hike, text_item(db, "photo", item_id, field))


@router.patch("/photos/{item_id:uuid}/{field}", response_model=DeliveryReceipt)
def write_photo_text(
    db: Db, hike_id: UUID, item_id: UUID, field: PhotoField, body: TextChange, condition: Condition
) -> dict[str, Any]:
    def inspect(hike: Hike) -> dict[str, Any]:
        photo_in(db, hike.id, item_id)
        return text_item(db, "photo", item_id, field)

    return mutate(
        db,
        condition,
        hike_id,
        lock=lock_hike,
        operation="update_photo_text",
        payload=body,
        inspect=inspect,
        apply=lambda hike: change_text(db, "photo", photo_in(db, hike.id, item_id), field, body),
        child=Photo,
        item_id=item_id,
        field=field,
        locales=tuple(body.values),
    )


def upload(
    db: Session, hike_id: UUID, item_id: UUID | None, body: bytes, condition: Condition
) -> dict[str, Any]:
    request = condition.request
    hike = hike_record(db, hike_id)
    credential = db.get(EditorialCredential, request.state.credential_id)
    if (
        not credential
        or (hike.published and not credential.write_published)
        or (not hike.published and not credential.write_draft)
    ):
        raise HTTPException(403, "A write grant for this hike's publication state is required.")
    db.rollback()
    digest = hashlib.sha256(body).hexdigest()
    try:
        variants, content_type, dimensions = process_photo(body)
    except ImageEncodingError as error:
        raise image_upload_error(error) from error

    def inspect(hike: Hike) -> dict[str, Any]:
        if item_id:
            return photo_item(db, hike, item_id)
        return gallery_state(db, hike)

    def apply(hike: Hike) -> UUID:
        matching = db.scalar(
            select(Photo.id).where(
                Photo.hike_id == hike.id, Photo.digest == digest, Photo.id != item_id
            )
        )
        if matching:
            raise HTTPException(
                409, f"These bytes already belong to photo {matching} in this hike."
            )
        existing = None
        if item_id:
            existing = photo_in(db, hike.id, item_id)
        record = store_gallery_photo(
            db, hike.id, body, variants, content_type, dimensions, digest, existing=existing
        )
        cover = db.get(HikeCover, hike.id)
        if cover and cover.photo_id == record.id:
            apply_cover(
                db, hike.id, PhotoCoverWrite(expected=record.id, photo_id=record.id), rebuild=True
            )

        return record.id

    operation = "add_photo"
    if item_id:
        operation = "replace_photo"

    return mutate(
        db,
        condition,
        hike_id,
        lock=lock_hike,
        operation=operation,
        payload=digest,
        inspect=inspect,
        apply=apply,
        media=True,
        child=Photo,
        item_id=item_id,
    )


@router.post("/photos", status_code=201, response_model=DeliveryReceipt)
def add_photo(db: Db, hike_id: UUID, body: RawPhoto, condition: Condition) -> dict[str, Any]:
    return upload(db, hike_id, None, body, condition)


@router.put("/photos/{item_id:uuid}", response_model=DeliveryReceipt)
def replace_photo(
    db: Db, hike_id: UUID, item_id: UUID, body: RawPhoto, condition: Condition
) -> dict[str, Any]:
    return upload(db, hike_id, item_id, body, condition)


@router.delete("/photos/{item_id:uuid}", response_model=DeliveryReceipt)
def delete_photo(
    db: Db,
    hike_id: UUID,
    item_id: UUID,
    condition: Condition,
    remove_cover: bool = False,
    remove_featured: bool = False,
) -> dict[str, Any]:
    def apply(hike: Hike) -> None:
        photo = photo_in(db, hike.id, item_id)
        if (photo.featured_slot is not None) != remove_featured:
            raise HTTPException(409, "Acknowledge removing this photo from the featured selection.")
        remove_photo(db, photo, remove_cover)

    return mutate(
        db,
        condition,
        hike_id,
        lock=lock_hike,
        operation="delete_photo",
        payload=[remove_cover, remove_featured],
        inspect=lambda hike: photo_item(db, hike, item_id),
        apply=apply,
        media=True,
        child=Photo,
        item_id=item_id,
    )
