"""Hike gallery uploads, localized metadata and bounded paginated delivery."""

import hashlib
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
from knut_vandrar_backend.media.covers import optimize_cover_images
from knut_vandrar_backend.media.encoding import ImageEncodingError
from knut_vandrar_backend.media.inventory import check_references
from knut_vandrar_backend.media.photos import (
    GALLERY_VARIANTS,
    ORIGINAL_EXTENSIONS,
    RESPONSIVE_VARIANTS,
    photo_derivatives,
    process_photo,
    store_responsive,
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
from knut_vandrar_backend.translations.content import set_source
from knut_vandrar_backend.translations.lifecycle import retire_units
from knut_vandrar_backend.translations.public import (
    has_missing_optional_translations,
    missing_for_owner,
    policies,
    project_row,
)

router = APIRouter(prefix="/api", tags=["photos"])
DatabaseSession = Annotated[Session, Depends(get_db)]
GALLERY_PAGE_SIZE = 24


def repair_upload(db: Session, photo: Photo, content: bytes) -> None:
    root = settings.media_root
    keys = {
        "original": file_key(photo.digest),
        "thumbnail": file_key(photo.thumbnail_sha256),
        "fullscreen": file_key(photo.fullscreen_sha256),
    }
    keys.update(
        (row.kind, file_key(row.sha256)) for row in photo_derivatives(db, [photo]).get(photo.id, [])
    )
    _, missing, corrupt = check_references(root, keys.values())
    damaged = set(missing + corrupt)
    if not damaged:
        return
    files = {"original": content}
    try:
        if damaged - {keys["original"]}:
            derivatives, _, _ = process_photo(content, responsive=True)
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
            PhotoTranslation.locale_code.in_({"en", locale}),
        )
    ).all()
    texts = {(text.photo_id, text.locale_code): text for text in translations}
    rules = policies(db)
    derivatives = photo_derivatives(db, photos)
    result = []
    for photo in photos:
        source = texts.get((photo.id, "en"))
        target = texts.get((photo.id, locale))
        selected = target or source
        if selected is None:
            raise HTTPException(409, "English photo source is missing")
        text = project_row("photo", source, target, locale, rules)
        metadata = dict(locale=selected.locale_code)
        base = f"/api/photos/{photo.id}/images"
        suffix = f"?locale={locale}"
        thumbnail_url = f"{base}/thumbnail/{photo.thumbnail_sha256}{suffix}"
        image_url = f"{base}/fullscreen/{photo.fullscreen_sha256}{suffix}"
        thumbnail_max = GALLERY_VARIANTS["thumbnail"][0]
        thumbnail_width = max(
            1, round(photo.width * min(1, thumbnail_max / max(photo.width, photo.height)))
        )
        # Small originals may yield several derivatives with the same intrinsic width.
        sources = {thumbnail_width: thumbnail_url}
        for derivative in derivatives.get(photo.id, []):
            sources.setdefault(
                derivative.width, f"{base}/{derivative.kind}/{derivative.sha256}{suffix}"
            )
        sources.setdefault(photo.width, image_url)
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
                thumbnail_url=thumbnail_url,
                image_url=image_url,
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
    return read_gallery_page(db, hike_id, locale, admin=admin, limit=limit, offset=offset)


def read_gallery_page(
    db: Session,
    hike_id: UUID,
    locale: str,
    *,
    admin: bool,
    limit: int = GALLERY_PAGE_SIZE,
    offset: int = 0,
) -> PhotoGalleryPage:
    query = select(Photo).where(Photo.hike_id == hike_id)
    if not admin:
        query = query.where(~missing_for_owner(db, "photo", Photo.id, locale))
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
    "/hikes/{hike_id}/photos/optional-translations-missing",
    dependencies=[Depends(require_admin_auth)],
    openapi_extra={"x-admin-only": True},
)
def photo_optional_translations_missing(hike_id: UUID, db: DatabaseSession) -> bool:
    require_visible_hike(db, hike_id, "en", True)
    photos = select(Photo.id).where(Photo.hike_id == hike_id)
    return has_missing_optional_translations(db, "photo", lambda key: key.in_(photos))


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
    lock_hike(db, hike_id)
    require_draft_owner(db, draft_owner, hike_id)
    if request_id is not None and (saved := db.get(Photo, request_id)) is not None:
        if saved.hike_id != hike_id or saved.digest != digest:
            raise HTTPException(409, "This upload identifier already belongs to another photo.")
        repair_upload(db, saved, content)
        return read_photo(db, saved, "en")
    try:
        variants, original_type, (width, height) = process_photo(content, responsive=True)
    except ImageEncodingError as error:
        raise image_upload_error(error) from error
    try:
        publish_bytes(settings.media_root, content)
        thumbnail = publish_bytes(settings.media_root, variants["thumbnail"])
        fullscreen = publish_bytes(settings.media_root, variants["fullscreen"])
    except (OSError, ValueError) as error:
        raise HTTPException(
            503, "Could not store photo files. Check media storage and retry."
        ) from error
    order = db.scalar(select(func.max(Photo.sort_order)).where(Photo.hike_id == hike_id))
    photo = Photo(
        id=request_id or uuid4(),
        hike_id=hike_id,
        sort_order=0 if order is None else order + 1,
        width=width,
        height=height,
        original_type=original_type,
        digest=digest,
        thumbnail_sha256=thumbnail,
        fullscreen_sha256=fullscreen,
    )
    db.add(photo)
    db.flush()
    try:
        store_responsive(db, settings.media_root, photo, variants)
    except (OSError, ValueError) as error:
        raise HTTPException(
            503, "Could not store photo files. Check media storage and retry."
        ) from error
    set_source(db, "photo", photo, {"alt": "", "caption": None})
    db.commit()
    return read_photo(db, photo, "en")


def visible_photo(db: Session, photo_id: UUID, locale: str, admin: bool) -> Photo:
    photo = require_photo(db, photo_id)
    require_visible_hike(db, photo.hike_id, locale, admin)
    if not admin and db.scalar(select(missing_for_owner(db, "photo", photo_id, locale))):
        raise HTTPException(404, "Photo translation not found")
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
    photo = require_photo(db, photo_id)
    lock_hike(db, photo.hike_id)
    db.refresh(photo, with_for_update=True)
    require_draft_owner(db, draft_owner, photo.hike_id)
    current = editable_fields(PhotoWrite, read_photo(db, photo, "en"))
    payload = patch.validate_values(PhotoWrite, patch.apply(current))
    finish_translations = patch.prepare_translations(db, photo_id, "photo")
    set_source(
        db, "photo", photo, payload.english.model_dump(), patch.protected_translation_removals
    )
    result = PhotoRead.model_validate(read_photo(db, photo, "en"))
    result.section_translations = finish_translations() or None
    db.commit()
    return result


@router.put("/photos/{photo_id}", response_model=PhotoRead)
def update_photo(photo_id: UUID, payload: PhotoWrite, db: DatabaseSession) -> Any:
    photo = require_photo(db, photo_id)
    lock_hike(db, photo.hike_id)
    db.refresh(photo)
    set_source(db, "photo", photo, payload.english.model_dump())
    db.commit()
    return read_photo(db, photo, "en")


@router.put("/hikes/{hike_id}/photos/order", status_code=204)
def reorder_photos(
    hike_id: UUID, payload: PhotoOrder, db: DatabaseSession, draft_owner: UUID | None = None
) -> Response:
    lock_hike(db, hike_id)
    require_draft_owner(db, draft_owner, hike_id)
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
    db.commit()
    return Response(status_code=204)


@router.put("/hikes/{hike_id}/photos/featured", response_model=PhotoFeaturedRead)
def set_featured(
    hike_id: UUID,
    payload: PhotoFeaturedWrite,
    db: DatabaseSession,
    draft_owner: UUID | None = None,
) -> PhotoFeaturedRead:
    lock_hike(db, hike_id)
    require_draft_owner(db, draft_owner, hike_id)
    current = list(
        db.scalars(select(Photo).where(Photo.hike_id == hike_id, Photo.featured_slot.is_not(None)))
    )
    saved = {photo.id for photo in current}
    requested = set(payload.ids)
    if len(requested) != len(payload.ids):
        raise HTTPException(422, "Select each featured photo only once.")
    if requested == saved:
        return PhotoFeaturedRead(ids=payload.ids)
    if set(payload.expected) != saved:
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
    db.commit()
    return PhotoFeaturedRead(ids=payload.ids)


def cover_conflict(current: UUID | None) -> HTTPException:
    return HTTPException(
        412,
        [
            {
                "loc": ["cover"],
                "msg": "The saved cover changed.",
                "current": str(current) if current else None,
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
    cover = db.get(HikeCover, hike_id)
    current = cover.photo_id if cover else None
    if current == payload.photo_id:
        return PhotoCoverRead(photo_id=current)
    if current != payload.expected:
        raise cover_conflict(current)
    if payload.photo_id is None:
        if cover is not None:
            db.delete(cover)
    else:
        photo = require_photo(db, payload.photo_id)
        if photo.hike_id != hike_id:
            raise HTTPException(422, "Select a photo belonging to this hike.")
        try:
            original = media_path(settings.media_root, file_key(photo.digest)).read_bytes()
            if hashlib.sha256(original).hexdigest() != photo.digest:
                raise ValueError("Original checksum mismatch")
            derivatives = optimize_cover_images(original)
            files = {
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
    try:
        db.commit()
    except SQLAlchemyError as error:
        db.rollback()
        raise HTTPException(503, "The cover could not be saved. Retry the cover change.") from error
    return PhotoCoverRead(photo_id=payload.photo_id)


@router.delete("/photos/{photo_id}", status_code=204)
def delete_photo(
    photo_id: UUID,
    db: DatabaseSession,
    was_cover: bool = False,
    draft_owner: UUID | None = None,
) -> Response:
    protect_transaction(db, settings.media_root)
    hike_id = require_photo(db, photo_id).hike_id
    lock_hike(db, hike_id)
    photo = db.get(Photo, photo_id, populate_existing=True)
    if photo is None:
        raise HTTPException(404, "Photo not found")
    require_draft_owner(db, draft_owner, hike_id)
    cover = db.get(HikeCover, hike_id)
    removes_cover = cover is not None and cover.photo_id == photo.id
    if removes_cover != was_cover:
        raise cover_conflict(cover.photo_id if cover else None)
    if removes_cover and cover is not None:
        db.delete(cover)
        db.flush()
    retire_units(db, "photo", [photo_id])
    db.delete(photo)
    db.commit()
    return Response(status_code=204)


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
    if variant in RESPONSIVE_VARIANTS:
        derivative = db.get(PhotoDerivative, (photo.id, variant))
        if derivative is None:
            raise HTTPException(404, "Image not found")
        checksum = derivative.sha256
    elif variant == "thumbnail":
        checksum = photo.thumbnail_sha256
    elif variant == "fullscreen":
        checksum = photo.fullscreen_sha256
    else:
        raise HTTPException(404, "Image not found")
    if digest == photo.digest and checksum != digest:
        url = request.url
        current = url.replace(path=f"{url.path.rsplit('/', 1)[0]}/{checksum}")
        return RedirectResponse(
            f"{current.path}?{current.query}", headers={"Cache-Control": "no-store"}
        )
    path = media_path(settings.media_root, file_key(checksum))
    if digest != checksum or not path.is_file():
        raise HTTPException(404, "Image not found")
    headers = {
        "Cache-Control": "private, no-store" if admin else PUBLIC_MEDIA_CACHE,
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
        query = query.join(Hike).where(
            public_hike(db, locale), ~missing_for_owner(db, "photo", Photo.id, locale)
        )
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = db.scalars(query.order_by(Photo.created_at.desc(), Photo.id).limit(limit).offset(offset))
    return dict(
        items=read_photos(db, list(rows), locale),
        total=total,
        limit=limit,
        offset=offset,
    )
