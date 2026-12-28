"""Hike gallery uploads, localized metadata and bounded paginated delivery."""

import hashlib
from datetime import UTC, datetime
from typing import Annotated, Any, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import FileResponse, RedirectResponse
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.auth import AdminViewer, require_admin_auth
from knut_vandrar_backend.api.editing import (
    TranslatedSectionPatch,
    editable_fields,
    require_draft_owner,
    require_editorial_completeness,
)
from knut_vandrar_backend.api.hike_visibility import (
    PUBLIC_MEDIA_CACHE,
    public_hike,
    require_visible_hike,
)
from knut_vandrar_backend.api.image_uploads import PhotoBody, image_upload_error
from knut_vandrar_backend.api.schemas.pagination import Limit, Offset, Page
from knut_vandrar_backend.api.schemas.photo import (
    PhotoCoverRead,
    PhotoCoverWrite,
    PhotoFeaturedRead,
    PhotoFeaturedWrite,
    PhotoGalleryPage,
    PhotoOrder,
    PhotoRead,
    PhotoWrite,
)
from knut_vandrar_backend.database.dependencies import get_db
from knut_vandrar_backend.locations.photos import append_source, retire_photos
from knut_vandrar_backend.media.covers import optimize_cover_images
from knut_vandrar_backend.media.encoding import ImageEncodingError
from knut_vandrar_backend.media.inventory import check_references
from knut_vandrar_backend.media.photos import (
    GALLERY_VARIANTS,
    ORIGINAL_EXTENSIONS,
    photo_derivatives,
    process_photo,
    publish_derivatives,
)
from knut_vandrar_backend.media.storage import (
    file_key,
    media_path,
    publish_bytes,
)
from knut_vandrar_backend.media.transactions import protect_transaction
from knut_vandrar_backend.models.hike import Hike, HikeCover, HikeCoverDerivative
from knut_vandrar_backend.models.photo import Photo, PhotoDerivative, PhotoTranslation
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking.discovery import lock_tracking
from knut_vandrar_backend.translations.content import set_source
from knut_vandrar_backend.translations.fields import SOURCE
from knut_vandrar_backend.translations.lifecycle import retire_units
from knut_vandrar_backend.translations.public import (
    has_missing_translations,
    project_row,
)

router = APIRouter(prefix="/api", tags=["photos"])
DatabaseSession = Annotated[Session, Depends(get_db)]
GALLERY_PAGE_SIZE = 24


def require_derivatives(photo: Photo) -> dict[str, PhotoDerivative]:
    try:
        return photo_derivatives(photo)
    except ValueError as error:
        raise HTTPException(503, str(error)) from error


def repair_upload(photo: Photo, content: bytes) -> None:
    keys = {kind: file_key(row.sha256) for kind, row in require_derivatives(photo).items()}
    repair_files(keys, photo.digest, content)


def repair_files(keys: dict[str, str], digest: str, content: bytes) -> None:
    root = settings.media_root
    keys["original"] = file_key(digest)
    _, missing, corrupt = check_references(root, keys.values())
    damaged = set(missing + corrupt)
    if not damaged:
        return

    files = {"original": content}
    try:
        if damaged - {keys["original"]}:
            derivatives, _, _ = process_photo(content)
            files.update(derivatives)

        repairs = {
            key: files[kind] for kind, key in keys.items() if key in damaged and kind in files
        }
        if repairs.keys() != damaged or any(
            file_key(hashlib.sha256(data).hexdigest()) != key for key, data in repairs.items()
        ):
            raise ValueError("The current encoder cannot reproduce the saved file versions")

        for data in repairs.values():
            publish_bytes(root, data)

        _, missing, corrupt = check_references(root, keys.values())
        if missing or corrupt:
            raise ValueError("The saved photo files failed verification after repair")
    except (ImageEncodingError, OSError, ValueError) as error:
        raise HTTPException(
            503,
            "The saved upload has missing or corrupted files. Restore its exact file versions "
            "from a verified media backup, then retry this upload.",
        ) from error


def read_photos(db: Session, photos: list[Photo], locale: str) -> list[dict[str, Any]]:
    if not photos:
        return []

    translations = db.scalars(
        select(PhotoTranslation).where(
            PhotoTranslation.photo_id.in_([photo.id for photo in photos]),
            PhotoTranslation.locale_code == locale,
        )
    ).all()
    texts = {(text.photo_id, text.locale_code): text for text in translations}
    result = []
    for photo in photos:
        text = project_row("photo", texts.get((photo.id, locale)))
        metadata = dict(locale=locale)
        base = f"/api/photos/{photo.id}/images"
        suffix = f"?locale={locale}"
        derivatives = require_derivatives(photo)
        urls = {}
        sources: dict[int, str] = {}
        for kind in GALLERY_VARIANTS:
            if derivative := derivatives.get(kind):
                urls[kind] = f"{base}/{kind}/{derivative.sha256}{suffix}"
                sources.setdefault(derivative.width, urls[kind])

        result.append(
            dict(
                id=photo.id,
                hike_id=photo.hike_id,
                sort_order=photo.sort_order,
                featured=photo.featured_slot is not None,
                width=photo.width,
                height=photo.height,
                alt=text.alt,
                caption=text.caption,
                thumbnail_url=urls["thumbnail"],
                image_url=urls["fullscreen"],
                sources=[dict(width=width, url=sources[width]) for width in sorted(sources)],
                translation=metadata,
            )
        )

    return result


def read_photo(db: Session, photo: Photo, locale: str) -> dict[str, Any]:
    return read_photos(db, [photo], locale)[0]


def require_photo(db: Session, photo_id: UUID) -> Photo:
    photo = db.get(Photo, photo_id)
    if photo is None:
        raise HTTPException(404, "Photo not found")

    return photo


def lock_hike(db: Session, hike_id: UUID) -> None:
    if db.scalar(select(Hike).where(Hike.id == hike_id).with_for_update()) is None:
        raise HTTPException(404, "Hike not found")


@router.get("/hikes/{hike_id}/photos", response_model=PhotoGalleryPage)
def list_photos(
    hike_id: UUID,
    db: DatabaseSession,
    admin: AdminViewer,
    locale: Literal["en", "sv", "cs"] = "en",
    limit: Limit = GALLERY_PAGE_SIZE,
    offset: Offset = 0,
) -> PhotoGalleryPage:
    require_visible_hike(db, hike_id, locale, admin)

    return read_gallery_page(db, hike_id, locale, limit=limit, offset=offset)


def read_gallery_page(
    db: Session,
    hike_id: UUID,
    locale: str,
    *,
    limit: int = GALLERY_PAGE_SIZE,
    offset: int = 0,
) -> PhotoGalleryPage:
    query = select(Photo).where(Photo.hike_id == hike_id)

    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = db.scalars(query.order_by(Photo.sort_order, Photo.id).limit(limit).offset(offset))

    return PhotoGalleryPage.model_validate(
        {
            "items": read_photos(db, list(rows), locale),
            "featured_ids": list(
                db.scalars(
                    query.with_only_columns(Photo.id)
                    .where(Photo.featured_slot.is_not(None))
                    .order_by(Photo.featured_slot)
                )
            ),
            "total": total,
            "limit": limit,
            "offset": offset,
        }
    )


@router.get(
    "/hikes/{hike_id}/photos/translations-missing",
    dependencies=[Depends(require_admin_auth)],
    openapi_extra={"x-admin-only": True},
)
def photo_translations_missing(hike_id: UUID, db: DatabaseSession) -> bool:
    require_visible_hike(db, hike_id, SOURCE, True)
    photos = select(Photo.id).where(Photo.hike_id == hike_id)

    return has_missing_translations(db, "photo", lambda key: key.in_(photos))


@router.post(
    "/hikes/{hike_id}/photos",
    response_model=PhotoRead,
    status_code=201,
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                "application/octet-stream": {"schema": {"type": "string", "format": "binary"}}
            },
        }
    },
)
def upload_photo(
    hike_id: UUID,
    content: PhotoBody,
    db: DatabaseSession,
    draft_owner: UUID | None = None,
    request_id: UUID | None = None,
) -> Any:
    digest = hashlib.sha256(content).hexdigest()
    protect_transaction(db, settings.media_root)
    lock_tracking(db)
    lock_hike(db, hike_id)
    require_draft_owner(db, draft_owner, hike_id)
    if request_id is not None and (saved := db.get(Photo, request_id)) is not None:
        if saved.hike_id != hike_id or saved.digest != digest:
            raise HTTPException(409, "This upload identifier already belongs to another photo.")

        repair_upload(saved, content)

        return read_photo(db, saved, SOURCE)

    try:
        variants, original_type, (width, height) = process_photo(content)
    except ImageEncodingError as error:
        raise image_upload_error(error) from error

    photo = store_gallery_photo(
        db,
        hike_id,
        content,
        variants,
        original_type,
        (width, height),
        digest,
        request_id=request_id,
    )
    db.commit()

    return read_photo(db, photo, SOURCE)


def store_gallery_photo(
    db: Session,
    hike_id: UUID,
    content: bytes,
    variants: dict[str, bytes],
    original_type: str,
    dimensions: tuple[int, int],
    digest: str,
    *,
    request_id: UUID | None = None,
    existing: Photo | None = None,
) -> Photo:
    """Publish encoded bytes under the caller's media guard and database transaction."""
    try:
        publish_bytes(settings.media_root, content)
        derivatives = publish_derivatives(settings.media_root, variants)
    except (OSError, ValueError) as error:
        raise HTTPException(
            503, "Could not store photo files. Check media storage and retry."
        ) from error

    width, height = dimensions
    if existing is not None:
        retire_photos(db, source_id=existing.id)
        # A replacement is a new candidate even when all stored image attributes match.
        existing.updated_at = datetime.now(UTC)
        existing.digest = digest
        existing.original_type = original_type
        existing.width = width
        existing.height = height
        existing.derivatives = derivatives
        append_source(db, existing)

        return existing

    order = db.scalar(select(func.max(Photo.sort_order)).where(Photo.hike_id == hike_id))
    next_order = 0
    if order is not None:
        next_order = order + 1

    photo = Photo(
        id=request_id or uuid4(),
        hike_id=hike_id,
        sort_order=next_order,
        width=width,
        height=height,
        original_type=original_type,
        digest=digest,
        derivatives=derivatives,
    )
    db.add(photo)
    db.flush()
    append_source(db, photo)
    set_source(db, "photo", photo, {"alt": "", "caption": None})

    return photo


def visible_photo(db: Session, photo_id: UUID, locale: str, admin: bool) -> Photo:
    photo = require_photo(db, photo_id)
    require_visible_hike(db, photo.hike_id, locale, admin)

    return photo


@router.get("/photos/{photo_id}", response_model=PhotoRead)
def get_photo(
    photo_id: UUID,
    db: DatabaseSession,
    admin: AdminViewer,
    locale: Literal["en", "sv", "cs"] = "en",
) -> Any:
    return read_photo(db, visible_photo(db, photo_id, locale, admin), locale)


@router.patch("/photos/{photo_id}", response_model=PhotoRead)
def patch_photo(
    photo_id: UUID,
    patch: TranslatedSectionPatch,
    db: DatabaseSession,
    draft_owner: UUID | None = None,
) -> Any:
    lock_tracking(db)
    photo = require_photo(db, photo_id)
    lock_hike(db, photo.hike_id)
    db.refresh(photo, with_for_update=True)
    require_draft_owner(db, draft_owner, photo.hike_id)
    current = editable_fields(PhotoWrite, read_photo(db, photo, SOURCE))
    payload = patch.validate_values(PhotoWrite, patch.apply(current))
    finish_translations = patch.prepare_translations(db, photo_id, "photo")
    set_source(
        db, "photo", photo, payload.source.model_dump(), patch.protected_translation_removals
    )
    result = PhotoRead.model_validate(read_photo(db, photo, SOURCE))
    result.section_translations = finish_translations() or None
    require_editorial_completeness(db, "photo", photo.id)
    db.commit()

    return result


@router.put("/photos/{photo_id}", response_model=PhotoRead)
def update_photo(photo_id: UUID, payload: PhotoWrite, db: DatabaseSession) -> Any:
    lock_tracking(db)
    photo = require_photo(db, photo_id)
    lock_hike(db, photo.hike_id)
    db.refresh(photo)
    set_source(db, "photo", photo, payload.source.model_dump())
    require_editorial_completeness(db, "photo", photo.id)
    db.commit()

    return read_photo(db, photo, SOURCE)


@router.put("/hikes/{hike_id}/photos/order", status_code=204)
def reorder_photos(
    hike_id: UUID, payload: PhotoOrder, db: DatabaseSession, draft_owner: UUID | None = None
) -> Response:
    lock_hike(db, hike_id)
    require_draft_owner(db, draft_owner, hike_id)
    apply_photo_order(db, hike_id, payload)
    db.commit()

    return Response(status_code=204)


def apply_photo_order(db: Session, hike_id: UUID, payload: PhotoOrder) -> None:
    photos = list(
        db.scalars(
            select(Photo).where(Photo.hike_id == hike_id).order_by(Photo.sort_order, Photo.id)
        )
    )
    if payload.expected is not None and payload.expected != [photo.id for photo in photos]:
        raise HTTPException(412, {"code": "order_changed"})
    if len(set(payload.ids)) != len(payload.ids) or set(payload.ids) != {
        photo.id for photo in photos
    }:
        raise HTTPException(422, "Order must contain every photo from this hike exactly once")

    positions = {photo_id: index for index, photo_id in enumerate(payload.ids)}
    for photo in photos:
        photo.sort_order = positions[photo.id]


@router.put("/hikes/{hike_id}/photos/featured", response_model=PhotoFeaturedRead)
def set_featured(
    hike_id: UUID,
    payload: PhotoFeaturedWrite,
    db: DatabaseSession,
    draft_owner: UUID | None = None,
) -> PhotoFeaturedRead:
    lock_hike(db, hike_id)
    require_draft_owner(db, draft_owner, hike_id)
    apply_featured(db, hike_id, payload)
    db.commit()

    return PhotoFeaturedRead(ids=payload.ids)


def apply_featured(db: Session, hike_id: UUID, payload: PhotoFeaturedWrite) -> None:
    current = list(
        db.scalars(
            select(Photo)
            .where(Photo.hike_id == hike_id, Photo.featured_slot.is_not(None))
            .order_by(Photo.featured_slot)
        )
    )
    saved = [photo.id for photo in current]
    requested = set(payload.ids)
    if len(requested) != len(payload.ids):
        raise HTTPException(422, "Select each featured photo only once.")
    if payload.ids == saved:
        return
    if set(payload.expected) != set(saved):
        raise HTTPException(
            412,
            [
                {
                    "loc": ["featured"],
                    "msg": "The saved featured selection changed.",
                    "current": sorted(str(photo_id) for photo_id in saved),
                }
            ],
        )

    selected = {
        photo.id: photo
        for photo in db.scalars(
            select(Photo).where(Photo.hike_id == hike_id, Photo.id.in_(requested))
        )
    }
    if selected.keys() != requested:
        raise HTTPException(422, "Select photos belonging to this hike.")

    for photo in current:
        photo.featured_slot = None

    db.flush()
    for slot, photo_id in enumerate(payload.ids, start=1):
        selected[photo_id].featured_slot = slot


def _cover_photo_id(cover: HikeCover | None) -> UUID | None:
    if cover is None:
        return None

    return cover.photo_id


def publish_cover_files(digest: str) -> dict[str, str]:
    """Check the original and publish all variants before changing cover references."""
    try:
        original = media_path(settings.media_root, file_key(digest)).read_bytes()
        if hashlib.sha256(original).hexdigest() != digest:
            raise ValueError("Original checksum mismatch")

        derivatives = optimize_cover_images(original)

        return {
            kind: publish_bytes(settings.media_root, content)
            for kind, content in derivatives.items()
        }
    except ImageEncodingError as error:
        raise HTTPException(
            422, "The original could not be decoded. Restore the original and retry."
        ) from error
    except (OSError, ValueError) as error:
        raise HTTPException(
            503,
            "Could not generate the cover. Check the original and media storage, then retry.",
        ) from error


def cover_conflict(current: UUID | None) -> HTTPException:
    current_id = None
    if current is not None:
        current_id = str(current)

    return HTTPException(
        412,
        [
            {
                "loc": ["cover"],
                "msg": "The saved cover changed.",
                "current": current_id,
            }
        ],
    )


@router.put("/hikes/{hike_id}/photos/cover", response_model=PhotoCoverRead)
def set_cover(
    hike_id: UUID,
    payload: PhotoCoverWrite,
    db: DatabaseSession,
    draft_owner: UUID | None = None,
) -> PhotoCoverRead:
    protect_transaction(db, settings.media_root)
    lock_hike(db, hike_id)
    require_draft_owner(db, draft_owner, hike_id)
    apply_cover(db, hike_id, payload)

    try:
        db.commit()
    except SQLAlchemyError as error:
        db.rollback()
        raise HTTPException(503, "The cover could not be saved. Retry the cover change.") from error

    return PhotoCoverRead(photo_id=payload.photo_id)


def apply_cover(
    db: Session, hike_id: UUID, payload: PhotoCoverWrite, *, rebuild: bool = False
) -> None:
    cover = db.get(HikeCover, hike_id)

    current = _cover_photo_id(cover)
    if current == payload.photo_id and not rebuild:
        return
    if current != payload.expected:
        raise cover_conflict(current)

    if payload.photo_id is None:
        if cover is not None:
            db.delete(cover)
    else:
        photo = require_photo(db, payload.photo_id)
        if photo.hike_id != hike_id:
            raise HTTPException(422, "Select a photo belonging to this hike.")

        files = publish_cover_files(photo.digest)
        if cover is None:
            cover = HikeCover(hike_id=hike_id)
            db.add(cover)

        cover.photo_id = photo.id
        cover.content_type = "image/webp"
        cover.sha256 = files.pop("image")
        for kind, digest in files.items():
            if kind in cover.assets:
                cover.assets[kind].sha256 = digest
            else:
                cover.assets[kind] = HikeCoverDerivative(kind=kind, sha256=digest)


@router.delete("/photos/{photo_id}", status_code=204)
def delete_photo(
    photo_id: UUID,
    db: DatabaseSession,
    was_cover: bool = False,
    draft_owner: UUID | None = None,
) -> Response:
    protect_transaction(db, settings.media_root)
    lock_tracking(db)
    hike_id = require_photo(db, photo_id).hike_id
    lock_hike(db, hike_id)
    photo = db.get(Photo, photo_id, populate_existing=True)
    if photo is None:
        raise HTTPException(404, "Photo not found")

    require_draft_owner(db, draft_owner, hike_id)
    remove_photo(db, photo, was_cover)
    db.commit()

    return Response(status_code=204)


def remove_photo(db: Session, photo: Photo, was_cover: bool) -> None:
    cover = db.get(HikeCover, photo.hike_id)
    current_id = _cover_photo_id(cover)
    removes_cover = cover is not None and current_id == photo.id
    if removes_cover != was_cover:
        raise cover_conflict(current_id)

    if removes_cover and cover is not None:
        db.delete(cover)
        db.flush()

    retire_photos(db, source_id=photo.id)
    retire_units(db, "photo", [photo.id])
    db.delete(photo)


@router.get("/photos/{photo_id}/images/{variant}/{digest}", response_class=FileResponse)
def get_image(
    photo_id: UUID,
    variant: str,
    digest: str,
    db: DatabaseSession,
    admin: AdminViewer,
    request: Request,
    locale: Literal["en", "sv", "cs"] = "en",
) -> Response:
    photo = visible_photo(db, photo_id, locale, admin)
    if variant not in GALLERY_VARIANTS or variant not in photo.derivatives:
        raise HTTPException(404, "Image not found")

    checksum = photo.derivatives[variant].sha256
    if digest == photo.digest and checksum != digest:
        url = request.url
        current = url.replace(path=f"{url.path.rsplit('/', 1)[0]}/{checksum}")

        return RedirectResponse(
            f"{current.path}?{current.query}", headers={"Cache-Control": "no-store"}
        )

    path = media_path(settings.media_root, file_key(checksum))
    if digest != checksum or not path.is_file():
        raise HTTPException(404, "Image not found")

    cache_control = PUBLIC_MEDIA_CACHE
    if admin:
        cache_control = "private, no-store"

    headers = {
        "Cache-Control": cache_control,
        "ETag": f'"{digest}-{variant}"',
        "X-Content-Type-Options": "nosniff",
    }
    if request.headers.get("if-none-match") == headers["ETag"]:
        return Response(status_code=304, headers=headers)

    return FileResponse(path, media_type="image/webp", headers=headers)


@router.get(
    "/photos/{photo_id}/original",
    response_class=FileResponse,
    dependencies=[Depends(require_admin_auth)],
    openapi_extra={"x-admin-only": True},
)
def get_original(photo_id: UUID, db: DatabaseSession) -> FileResponse:
    photo = require_photo(db, photo_id)
    path = media_path(settings.media_root, file_key(photo.digest))
    if not path.is_file():
        raise HTTPException(404, "Original not found")

    extension = ORIGINAL_EXTENSIONS.get(photo.original_type, "")

    return FileResponse(
        path,
        media_type=photo.original_type,
        filename=f"{photo.id}{extension}",
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.get("/photos", response_model=Page[PhotoRead])
def all_photos(
    db: DatabaseSession,
    admin: AdminViewer,
    locale: Literal["en", "sv", "cs"] = "en",
    limit: Limit = 24,
    offset: Offset = 0,
) -> Any:
    query = select(Photo)
    if not admin:
        query = query.join(Hike).where(public_hike(locale))

    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = db.scalars(query.order_by(Photo.created_at.desc(), Photo.id).limit(limit).offset(offset))

    return dict(
        items=read_photos(db, list(rows), locale),
        total=total,
        limit=limit,
        offset=offset,
    )
