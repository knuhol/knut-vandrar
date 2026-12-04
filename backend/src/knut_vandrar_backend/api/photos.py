"""Hike gallery uploads, localized metadata and bounded paginated delivery."""

import hashlib
import logging
import shutil
from io import BytesIO
from pathlib import Path
from stat import S_ISDIR
from typing import Annotated, Any, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import FileResponse
from PIL import Image
from sqlalchemy import event, func, select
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
from knut_vandrar_backend.api.image_uploads import PhotoBody, optimize_image
from knut_vandrar_backend.api.schemas.pagination import Limit, Offset, Page
from knut_vandrar_backend.api.schemas.photo import PhotoOrder, PhotoRead, PhotoWrite
from knut_vandrar_backend.database.dependencies import get_db
from knut_vandrar_backend.media.storage import photo_files_directory
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.photo import Photo, PhotoTranslation
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.translations.content import set_source
from knut_vandrar_backend.translations.lifecycle import retire_units
from knut_vandrar_backend.translations.public import missing_for_owner, policies, project_row

router = APIRouter(prefix="/api", tags=["photos"])
DatabaseSession = Annotated[Session, Depends(get_db)]
VARIANTS = {"thumbnail": 640, "fullscreen": 2560}
logger = logging.getLogger(__name__)


def photo_directory(photo_id: UUID) -> Path:
    return settings.media_root / "photos" / str(photo_id)


def directory_identity(path: Path) -> tuple[int, int] | None:
    try:
        info = path.lstat()
    except OSError:
        return None
    return (info.st_dev, info.st_ino) if S_ISDIR(info.st_mode) else None


def remove_owned_directory(path: Path, identity: tuple[int, int] | None) -> None:
    if identity is not None and directory_identity(path) == identity:
        try:
            shutil.rmtree(path)
        except FileNotFoundError:
            pass
        except OSError:
            logger.exception("Could not remove photo directory %s", path)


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
        result.append(
            dict(
                id=photo.id,
                hike_id=photo.hike_id,
                sort_order=photo.sort_order,
                width=photo.width,
                height=photo.height,
                alt=text.alt,
                caption=text.caption,
                thumbnail_url=f"{base}/thumbnail/{photo.digest}{suffix}",
                image_url=f"{base}/fullscreen/{photo.digest}{suffix}",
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


@router.get("/hikes/{hike_id}/photos", response_model=Page[PhotoRead])
def list_photos(
    hike_id: UUID,
    db: DatabaseSession,
    admin: AdminViewer,
    locale: Literal["en", "sv", "cs"] = "en",
    limit: Limit = 24,
    offset: Offset = 0,
) -> Any:
    require_visible_hike(db, hike_id, locale, admin)
    query = select(Photo).where(Photo.hike_id == hike_id)
    if not admin:
        query = query.where(~missing_for_owner(db, "photo", Photo.id, locale))
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = db.scalars(query.order_by(Photo.sort_order, Photo.id).limit(limit).offset(offset))
    return dict(
        items=read_photos(db, list(rows), locale),
        total=total,
        limit=limit,
        offset=offset,
    )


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
    # Decode/validate and generate all derivatives before publishing any metadata.
    variants = {
        name: optimize_image(content, max_dimension=size, allow_heif=True)[0]
        for name, size in VARIANTS.items()
    }
    with Image.open(BytesIO(content)) as source:
        original_type = (
            "image/jpeg"
            if source.format == "MPO"
            else Image.MIME.get(source.format or "", "image/heic")
        )
    with Image.open(BytesIO(variants["fullscreen"])) as image:
        width, height = image.size
    lock_hike(db, hike_id)
    require_draft_owner(db, draft_owner, hike_id)
    digest = hashlib.sha256(content).hexdigest()
    if request_id is not None and (saved := db.get(Photo, request_id)) is not None:
        if saved.hike_id != hike_id or saved.digest != digest:
            raise HTTPException(409, "This upload identifier already belongs to another photo.")
        return read_photo(db, saved, "en")
    order = db.scalar(select(func.max(Photo.sort_order)).where(Photo.hike_id == hike_id))
    photo = Photo(
        id=request_id or uuid4(),
        hike_id=hike_id,
        sort_order=0 if order is None else order + 1,
        width=width,
        height=height,
        original_type=original_type,
        digest=digest,
    )
    photo_id = photo.id
    directory = photo_directory(photo_id)
    try:
        directory.mkdir(parents=True, mode=0o700)
    except FileExistsError as error:
        raise HTTPException(
            409,
            "This upload directory already exists. Select the file again to retry with a new upload identifier.",
        ) from error
    identity = directory_identity(directory)
    committing = False
    try:
        (directory / "original").write_bytes(content)
        for name, value in variants.items():
            (directory / name).write_bytes(value)
        db.add(photo)
        db.flush()
        set_source(db, "photo", photo, {"alt": "", "caption": None})
        committing = True
        db.commit()
    except Exception:
        db.rollback()
        try:
            if not committing or db.get(Photo, photo_id) is None:
                remove_owned_directory(directory, identity)
        except SQLAlchemyError:
            logger.warning("Could not verify the failed photo upload %s", photo_id, exc_info=True)
        raise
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


@router.delete("/photos/{photo_id}", status_code=204)
def delete_photo(photo_id: UUID, db: DatabaseSession) -> Response:
    photo = require_photo(db, photo_id)
    lock_hike(db, photo.hike_id)
    db.refresh(photo, with_for_update=True)
    retire_units(db, "photo", [photo_id])
    db.delete(photo)
    db.commit()
    return Response(status_code=204)


@router.get("/photos/{photo_id}/images/{variant}/{digest}", response_class=FileResponse)
def get_image(
    photo_id: UUID,
    variant: Literal["thumbnail", "fullscreen"],
    digest: str,
    db: DatabaseSession,
    admin: AdminViewer,
    request: Request,
    locale: Literal["en", "sv", "cs"] = "en",
) -> Response:
    photo = visible_photo(db, photo_id, locale, admin)
    path = photo_files_directory(settings.media_root, photo.id, photo.digest) / variant
    if digest != photo.digest or not path.is_file():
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
    path = photo_files_directory(settings.media_root, photo.id, photo.digest) / "original"
    if not path.is_file():
        raise HTTPException(404, "Original not found")
    extension = {
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/webp": ".webp",
        "image/heif": ".heif",
        "image/heic": ".heic",
        "image/gif": ".gif",
    }.get(photo.original_type, "")
    return FileResponse(
        path,
        media_type=photo.original_type,
        filename=f"{photo.id}{extension}",
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


@event.listens_for(Session, "after_flush")
def collect_deleted_files(db: Session, _: Any) -> None:
    paths = db.info.setdefault("deleted_photo_paths", {})
    for entity in db.deleted:
        if isinstance(entity, Photo):
            path = photo_directory(entity.id)
            paths[path] = directory_identity(path)


@event.listens_for(Session, "after_commit")
def delete_committed_files(db: Session) -> None:
    for path, identity in db.info.pop("deleted_photo_paths", {}).items():
        remove_owned_directory(path, identity)


@event.listens_for(Session, "after_rollback")
def keep_rolled_back_files(db: Session) -> None:
    db.info.pop("deleted_photo_paths", None)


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
