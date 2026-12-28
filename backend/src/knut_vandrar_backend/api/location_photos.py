"""Location galleries use independent editorial text and share inherited image bytes."""

import hashlib
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import FileResponse
from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session, joinedload

from knut_vandrar_backend.api.auth import AdminViewer, require_admin_auth
from knut_vandrar_backend.api.editing import TranslatedSectionPatch, editable_fields
from knut_vandrar_backend.api.hike_visibility import PUBLIC_MEDIA_CACHE
from knut_vandrar_backend.api.hikes import cover_image_response
from knut_vandrar_backend.api.image_uploads import PhotoBody, image_upload_error
from knut_vandrar_backend.api.location_photo_editing import edit_photo, lock_gallery
from knut_vandrar_backend.api.locations import (
    DatabaseSession,
    lock_location_media,
    require_location,
)
from knut_vandrar_backend.api.photos import cover_conflict, publish_cover_files, repair_files
from knut_vandrar_backend.api.schemas.pagination import Limit, Offset
from knut_vandrar_backend.api.schemas.photo import (
    LocationGallery,
    LocationPhotoRead,
    LocationSelection,
    PhotoOrder,
    PhotoSource,
    PhotoWrite,
)
from knut_vandrar_backend.locations.classification import MOUNTAIN_LOCATION_TAG_ID
from knut_vandrar_backend.locations.photos import candidate_id
from knut_vandrar_backend.locations.publication import available_covers, usable_photo
from knut_vandrar_backend.media.covers import COVER_DERIVATIVE_TYPES, fallback_cover_asset
from knut_vandrar_backend.media.encoding import ImageEncodingError
from knut_vandrar_backend.media.photos import (
    GALLERY_VARIANTS,
    ORIGINAL_EXTENSIONS,
    REQUIRED_VARIANTS,
    process_photo,
    publish_derivatives,
)
from knut_vandrar_backend.media.storage import file_key, media_path, publish_bytes
from knut_vandrar_backend.media.transactions import protect_transaction
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.location_photo import (
    LocationCover,
    LocationCoverDerivative,
    LocationPhoto,
    LocationPhotoDerivative,
    LocationPhotoTranslation,
)
from knut_vandrar_backend.models.photo import Photo, PhotoTranslation
from knut_vandrar_backend.models.reference import Language
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tags.service import assignments
from knut_vandrar_backend.translations.content import set_source
from knut_vandrar_backend.translations.fields import SOURCE
from knut_vandrar_backend.translations.lifecycle import retire_units
from knut_vandrar_backend.translations.public import location_missing

router = APIRouter(prefix="/api/locations/{location_id}", tags=["locations"])
Locale = Literal["en", "cs", "sv"]


def require_access(db: Session, location_id: UUID, locale: str, admin: bool) -> None:
    location = require_location(db, location_id)
    if not admin and (
        not location.published
        or not db.scalar(select(Language.enabled).where(Language.code == locale))
        or db.scalar(select(location_missing(db, location_id, locale)))
    ):
        raise HTTPException(404, "Location not found")


def photo_read(
    location_id: UUID,
    photo: LocationPhoto | None,
    media: Photo | LocationPhoto,
    text: PhotoTranslation | LocationPhotoTranslation | None,
    locale: str,
    *,
    hike: Hike | None = None,
    title: str | None = None,
) -> LocationPhotoRead:
    if photo is None:
        assert hike and isinstance(media, Photo)
        key = candidate_id(location_id, hike, media)
        base = f"/api/photos/{media.id}"
    else:
        key = photo.id
        base = f"/api/locations/{location_id}/photos/{key}"
    if not REQUIRED_VARIANTS.issubset(media.derivatives) or not media.width or not media.height:
        raise HTTPException(503, "Missing photo metadata. Restore from a verified backup.")
    urls = {}
    sources: dict[int, str] = {}
    for kind in GALLERY_VARIANTS:
        if row := media.derivatives.get(kind):
            urls[kind] = f"{base}/images/{kind}/{row.sha256}?locale={locale}"
            sources.setdefault(row.width, urls[kind])
    result = LocationPhotoRead(
        id=key,
        visible=bool(photo and photo.visible),
        featured=bool(photo and photo.featured_slot),
        sort_order=media.sort_order,
        width=media.width,
        height=media.height,
        thumbnail_url=urls["thumbnail"],
        image_url=urls["fullscreen"],
        sources=[PhotoSource(width=w, url=sources[w]) for w in sorted(sources)],
        alt=getattr(text, "alt", ""),
        caption=getattr(text, "caption", None),
        translation={"locale": locale},
    )
    if hike:
        result.source_id = media.id
        result.hike_id = hike.id
        result.hike_title = title
        result.candidate = photo is None
        result.available = not hike.private
        result.pending_publication = not hike.private and not hike.published

    return result


def read_one(db: Session, photo: LocationPhoto) -> LocationPhotoRead:
    media = photo.source or photo
    text = db.get(LocationPhotoTranslation, (photo.id, SOURCE))
    hike = None
    title = None
    if isinstance(media, Photo):
        hike = db.get_one(Hike, media.hike_id)
        title = db.scalar(
            select(HikeTranslation.title).where(
                HikeTranslation.hike_id == hike.id, HikeTranslation.locale_code == SOURCE
            )
        )

    return photo_read(photo.location_id, photo, media, text, SOURCE, hike=hike, title=title)


def selection(
    db: Session, location_id: UUID, *, public: bool = False, include_unavailable: bool = True
) -> tuple[UUID | None, list[UUID]]:
    query = select(LocationPhoto.id).where(LocationPhoto.location_id == location_id)
    if public or not include_unavailable:
        query = query.where(usable_photo())
    if public:
        cover = available_covers(db, [location_id]).get(location_id)
    else:
        cover = db.scalar(query.join(LocationCover).where(LocationCover.location_id == location_id))
    featured = list(
        db.scalars(
            query.where(LocationPhoto.featured_slot.is_not(None)).order_by(
                LocationPhoto.featured_slot
            )
        )
    )

    return cover, featured


@router.get("/photos")
def location_gallery(
    location_id: UUID,
    db: DatabaseSession,
    admin: AdminViewer,
    locale: Locale = "en",
    limit: Limit = 24,
    offset: Offset = 0,
) -> LocationGallery:
    require_access(db, location_id, locale, admin)
    return gallery_page(
        db, location_id, locale, limit, offset, admin=admin, include_unavailable=admin
    )


def gallery_page(
    db: Session,
    location_id: UUID,
    locale: str,
    limit: int,
    offset: int,
    *,
    admin: bool,
    include_unavailable: bool,
) -> LocationGallery:
    inherited = (
        select(
            Photo,
            Hike,
            LocationPhoto,
            HikeTranslation.title,
            PhotoTranslation,
            LocationPhotoTranslation,
        )
        .select_from(Photo)
        .join(Hike, Photo.hike_id == Hike.id)
        .outerjoin(
            LocationPhoto,
            and_(LocationPhoto.source_id == Photo.id, LocationPhoto.location_id == location_id),
        )
        .outerjoin(
            HikeTranslation,
            and_(HikeTranslation.hike_id == Hike.id, HikeTranslation.locale_code == SOURCE),
        )
        .outerjoin(
            PhotoTranslation,
            and_(PhotoTranslation.photo_id == Photo.id, PhotoTranslation.locale_code == locale),
        )
        .outerjoin(
            LocationPhotoTranslation,
            and_(
                LocationPhotoTranslation.photo_id == LocationPhoto.id,
                LocationPhotoTranslation.locale_code == locale,
            ),
        )
        .where(Hike.location_id == location_id)
    )
    direct = (
        select(LocationPhoto, LocationPhotoTranslation)
        .outerjoin(
            LocationPhotoTranslation,
            and_(
                LocationPhotoTranslation.photo_id == LocationPhoto.id,
                LocationPhotoTranslation.locale_code == locale,
            ),
        )
        .where(LocationPhoto.location_id == location_id, LocationPhoto.source_id.is_(None))
    )
    if not include_unavailable:
        inherited = inherited.where(Hike.published, ~Hike.private)
    if not admin:
        inherited = inherited.where(LocationPhoto.visible)
        direct = direct.where(LocationPhoto.visible)
    linked_count = db.scalar(select(func.count()).select_from(inherited.subquery())) or 0
    direct_count = db.scalar(select(func.count()).select_from(direct.subquery())) or 0
    items = []
    if offset < linked_count:
        rows = db.execute(
            inherited.order_by(Hike.id, Photo.sort_order, Photo.id).offset(offset).limit(limit)
        )
        for media, hike, stored, title, original, local in rows:
            text = local
            if stored is None:
                text = original
            if admin:
                items.append(
                    photo_read(location_id, stored, media, text, locale, hike=hike, title=title)
                )
            else:
                items.append(photo_read(location_id, stored, media, text, locale))
    if len(items) < limit and direct_count:
        uploads = (
            direct.order_by(LocationPhoto.sort_order, LocationPhoto.id)
            .offset(max(0, offset - linked_count))
            .limit(limit - len(items))
        )
        for upload, translation in db.execute(uploads):
            items.append(photo_read(location_id, upload, upload, translation, locale))
    cover, featured = selection(
        db, location_id, public=not admin, include_unavailable=include_unavailable
    )

    return LocationGallery(
        items=items,
        total=linked_count + direct_count,
        limit=limit,
        offset=offset,
        cover_id=cover,
        featured_ids=featured,
    )


@router.post(
    "/photos",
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
def upload(
    location_id: UUID,
    content: PhotoBody,
    db: DatabaseSession,
    request_id: UUID | None = None,
    draft_owner: UUID | None = None,
) -> LocationPhotoRead:
    protect_transaction(db, settings.media_root)
    lock_location_media(db, location_id, draft_owner is not None)
    if draft_owner and draft_owner != location_id:
        raise HTTPException(412, {"code": "context_changed"})
    digest = hashlib.sha256(content).hexdigest()
    if request_id and (saved := db.get(LocationPhoto, request_id)):
        if saved.location_id != location_id or saved.digest != digest:
            raise HTTPException(409, "This upload identifier already belongs to another photo.")
        repair_files(
            {kind: file_key(row.sha256) for kind, row in saved.derivatives.items()}, digest, content
        )

        return read_one(db, saved)
    photo = store_location_photo(db, location_id, content, request_id or uuid4(), digest)
    result = read_one(db, photo)
    db.commit()

    return result


def store_location_photo(
    db: Session, location_id: UUID, content: bytes, photo_id: UUID, digest: str
) -> LocationPhoto:
    try:
        variants, mime, (width, height) = process_photo(content)
        publish_bytes(settings.media_root, content)
        derivatives = publish_derivatives(settings.media_root, variants)
    except ImageEncodingError as error:
        raise image_upload_error(error) from error
    except (OSError, ValueError) as error:
        raise HTTPException(503, "Could not store photo files. Check storage and retry.") from error
    last = db.scalar(
        select(func.max(LocationPhoto.sort_order)).where(LocationPhoto.location_id == location_id)
    )
    photo = LocationPhoto(
        id=photo_id,
        location_id=location_id,
        visible=True,
        sort_order=(last or 0) + 1,
        original_type=mime,
        digest=digest,
        width=width,
        height=height,
        derivatives={
            k: LocationPhotoDerivative(kind=k, sha256=v.sha256, width=v.width)
            for k, v in derivatives.items()
        },
    )
    db.add(photo)
    db.flush()
    set_source(db, "location_photo", photo, {"alt": "", "caption": None})

    return photo


@router.patch("/photos/{photo_id}")
def edit_text(
    location_id: UUID,
    photo_id: UUID,
    patch: TranslatedSectionPatch,
    db: DatabaseSession,
    source_id: UUID | None = None,
    draft_owner: UUID | None = None,
) -> LocationPhotoRead:
    lock_gallery(db, location_id, draft_owner)
    photo = edit_photo(db, location_id, photo_id, source_id)
    current = editable_fields(PhotoWrite, read_one(db, photo).model_dump())
    payload = patch.validate_values(PhotoWrite, patch.apply(current))
    finish = patch.prepare_translations(db, photo_id, "location_photo")
    set_source(
        db,
        "location_photo",
        photo,
        payload.source.model_dump(),
        patch.protected_translation_removals,
    )
    result = read_one(db, photo)
    result.section_translations = finish() or None
    db.commit()

    return result


@router.put("/photos/order", status_code=204)
def reorder(
    location_id: UUID, payload: PhotoOrder, db: DatabaseSession, draft_owner: UUID | None = None
) -> Response:
    lock_gallery(db, location_id, draft_owner)
    apply_location_order(db, location_id, payload)
    db.commit()

    return Response(status_code=204)


def apply_location_order(db: Session, location_id: UUID, payload: PhotoOrder) -> None:
    direct = list(
        db.scalars(
            select(LocationPhoto)
            .where(LocationPhoto.location_id == location_id, LocationPhoto.source_id.is_(None))
            .order_by(LocationPhoto.sort_order, LocationPhoto.id)
        )
    )
    saved = [p.id for p in direct]
    if saved != payload.ids:
        if saved != payload.expected:
            raise HTTPException(412, "The gallery order changed.")
        if len(saved) != len(payload.ids) or set(saved) != set(payload.ids):
            raise HTTPException(422, "Include each uploaded photo exactly once.")
        positions = {key: index for index, key in enumerate(payload.ids)}
        for photo in direct:
            photo.sort_order = positions[photo.id]


def write_cover(db: Session, location_id: UUID, selected: LocationPhoto | None) -> None:
    cover = db.get(LocationCover, location_id)
    if not selected:
        if cover:
            db.delete(cover)
        return
    media = selected.source or selected
    if not media.digest:
        raise HTTPException(412, "The original is missing.")
    files = publish_cover_files(media.digest)
    if cover is None:
        cover = LocationCover(location_id=location_id)
        db.add(cover)
    cover.photo_id = selected.id
    cover.sha256 = files.pop("image")
    for kind, digest in files.items():
        if kind in cover.assets:
            cover.assets[kind].sha256 = digest
        else:
            cover.assets[kind] = LocationCoverDerivative(kind=kind, sha256=digest)


@router.put("/photos/selection", status_code=204)
def save_selection(
    location_id: UUID,
    payload: LocationSelection,
    db: DatabaseSession,
    draft_owner: UUID | None = None,
) -> Response:
    protect_transaction(db, settings.media_root)
    lock_gallery(db, location_id, draft_owner)
    apply_location_selection(db, location_id, payload)
    db.commit()

    return Response(status_code=204)


def apply_location_selection(db: Session, location_id: UUID, payload: LocationSelection) -> None:
    cover, featured = selection(db, location_id)
    hidden = set()
    for change in payload.visibility:
        photo = edit_photo(db, location_id, change.id, change.source_id)
        if change.visible and photo.source_id:
            if not photo.source:
                raise HTTPException(412, "The source changed.")
            hike = db.get_one(Hike, photo.source.hike_id)
            if hike.private or hike.location_id != location_id:
                raise HTTPException(422, "Choose a photo from a linked, non-private hike.")
        if not change.visible:
            if photo.visible and (
                change.was_cover != (photo.id == cover)
                or change.was_featured != (photo.id in featured)
            ):
                raise HTTPException(
                    412,
                    "Cover or featured selection changed. Reload the gallery before hiding this photo.",
                )
            hidden.add(photo.id)
            photo.featured_slot = None
        photo.visible = change.visible
    db.flush()
    next_cover = cover
    if cover in hidden:
        next_cover = None
    if payload.cover:
        next_cover = payload.cover.photo_id
        if next_cover != cover and payload.cover.expected != cover:
            raise cover_conflict(cover)
    ids = [key for key in featured if key not in hidden]
    if payload.featured:
        ids = payload.featured.ids
        if ids != featured and payload.featured.expected != featured:
            raise HTTPException(
                412,
                [
                    {
                        "loc": ["featured"],
                        "msg": "The featured selection changed.",
                        "current": [str(k) for k in featured],
                    }
                ],
            )
    requested = set(ids)
    if len(requested) != len(ids):
        raise HTTPException(422, "Select each photo once.")
    if next_cover:
        requested.add(next_cover)
    selected = {
        p.id: p
        for p in db.scalars(
            select(LocationPhoto)
            .where(
                LocationPhoto.location_id == location_id,
                LocationPhoto.id.in_(requested),
                usable_photo(allow_drafts=True),
            )
            .order_by(LocationPhoto.id)
            .with_for_update()
        )
    }
    if selected.keys() != requested:
        raise HTTPException(422, "Select visible photos from this location.")
    if next_cover != cover:
        chosen = None
        if next_cover:
            chosen = selected[next_cover]
        write_cover(db, location_id, chosen)
    if ids != featured:
        for old in featured:
            db.get_one(LocationPhoto, old).featured_slot = None
        db.flush()
        for slot, key in enumerate(ids, 1):
            selected[key].featured_slot = slot


@router.delete("/photos/{photo_id}", status_code=204)
def delete_upload(
    location_id: UUID,
    photo_id: UUID,
    db: DatabaseSession,
    was_cover: bool = False,
    draft_owner: UUID | None = None,
) -> Response:
    protect_transaction(db, settings.media_root)
    lock_gallery(db, location_id, draft_owner)
    remove_location_photo(db, location_id, photo_id, was_cover)
    db.commit()

    return Response(status_code=204)


def remove_location_photo(db: Session, location_id: UUID, photo_id: UUID, was_cover: bool) -> None:
    photo = edit_photo(db, location_id, photo_id)
    if photo.source_id:
        raise HTTPException(422, "Hide linked photos instead of deleting them.")
    current, _ = selection(db, location_id)
    if (current == photo_id) != was_cover:
        raise cover_conflict(current)
    retire_units(db, "location_photo", [photo_id])
    db.delete(photo)


def image_owner(
    db: Session, location_id: UUID, photo_id: UUID, admin: bool
) -> Photo | LocationPhoto:
    query = (
        select(LocationPhoto)
        .where(LocationPhoto.id == photo_id, LocationPhoto.location_id == location_id)
        .options(joinedload(LocationPhoto.source))
    )
    if not admin:
        query = query.where(usable_photo())
    photo = db.scalar(query)
    if photo is None or (photo.source_id and not photo.source):
        raise HTTPException(404, "Photo not found")

    return photo.source or photo


@router.get(
    "/photos/{photo_id}/original",
    dependencies=[Depends(require_admin_auth)],
    openapi_extra={"x-admin-only": True},
)
def original(location_id: UUID, photo_id: UUID, db: DatabaseSession) -> FileResponse:
    media = image_owner(db, location_id, photo_id, True)
    if not media.digest or not media.original_type:
        raise HTTPException(404, "Original not found")
    path = media_path(settings.media_root, file_key(media.digest))
    if not path.is_file():
        raise HTTPException(404, "Original not found")

    return FileResponse(
        path,
        media_type=media.original_type,
        filename=f"{photo_id}{ORIGINAL_EXTENSIONS.get(media.original_type, '')}",
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.get("/photos/{photo_id}/images/{variant}/{digest}", response_class=FileResponse)
def image(
    location_id: UUID,
    photo_id: UUID,
    variant: str,
    digest: str,
    db: DatabaseSession,
    admin: AdminViewer,
    locale: Locale = "en",
) -> FileResponse:
    require_access(db, location_id, locale, admin)
    media = image_owner(db, location_id, photo_id, admin)
    row = media.derivatives.get(variant)
    if variant not in GALLERY_VARIANTS or not row or row.sha256 != digest:
        raise HTTPException(404, "Image not found")
    path = media_path(settings.media_root, file_key(row.sha256))
    if not path.is_file():
        raise HTTPException(404, "Image not found")
    cache = PUBLIC_MEDIA_CACHE
    if admin:
        cache = "private, no-store"

    return FileResponse(
        path,
        media_type="image/webp",
        headers={"Cache-Control": cache, "X-Content-Type-Options": "nosniff"},
    )


@router.get("/cover-image", response_class=Response)
def location_cover(
    location_id: UUID,
    request: Request,
    db: DatabaseSession,
    admin: AdminViewer,
    variant: Literal["thumbnail", "card", "mobile", "desktop", "wide"] | None = None,
    v: str | None = None,
    locale: Locale = "en",
) -> Response:
    require_access(db, location_id, locale, admin)
    cover = db.get(LocationCover, location_id)
    if not cover:
        raise HTTPException(404, "Location cover not found")
    if location_id not in available_covers(
        db, [location_id], requested=variant or "image", allow_drafts=admin
    ):
        location = require_location(db, location_id)
        terrain = "lowland"
        if MOUNTAIN_LOCATION_TAG_ID in assignments(db, location):
            terrain = "mountain"
        path, mime, checksum = fallback_cover_asset(variant or "image", terrain)

        return cover_image_response(path, mime, checksum, request, None, "no-store")
    media = image_owner(db, location_id, cover.photo_id, admin)
    checksum = cover.sha256
    mime = "image/webp"
    if variant == "thumbnail":
        checksum = media.derivatives["thumbnail"].sha256
    elif variant:
        asset = cover.assets.get(variant)
        if not asset:
            raise HTTPException(404, "Cover variant not found")
        checksum = asset.sha256
        mime = COVER_DERIVATIVE_TYPES[variant]
    cache = PUBLIC_MEDIA_CACHE
    if admin:
        cache = "private, no-store"

    return cover_image_response(
        media_path(settings.media_root, file_key(checksum)), mime, checksum, request, v, cache
    )
