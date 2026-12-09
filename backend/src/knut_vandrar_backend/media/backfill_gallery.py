"""Generate missing responsive gallery images from the preserved originals."""

import hashlib
from collections.abc import Callable
from pathlib import Path
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select

from knut_vandrar_backend.api.image_uploads import reproduce_legacy_gallery_webp
from knut_vandrar_backend.database.session import SessionLocal
from knut_vandrar_backend.media.inventory import check_references
from knut_vandrar_backend.media.photos import (
    RESPONSIVE_VARIANTS,
    encode_gallery_images,
    store_responsive,
)
from knut_vandrar_backend.media.progress import Meter, ProgressSink
from knut_vandrar_backend.media.storage import file_key, media_path, publish_bytes
from knut_vandrar_backend.media.transactions import protect_transaction
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.photo import Photo, PhotoDerivative


def backfill_photo(root: Path, hike_id: UUID, photo_id: UUID, *, dry_run: bool) -> int:
    with SessionLocal.begin() as db:
        if not dry_run:
            protect_transaction(db, root)
            if db.scalar(select(Hike.id).where(Hike.id == hike_id).with_for_update()) is None:
                return 0
        photo = db.get(Photo, photo_id)
        if photo is None:
            return 0
        saved = {
            row.kind: file_key(row.sha256)
            for row in db.scalars(
                select(PhotoDerivative).where(
                    PhotoDerivative.photo_id == photo_id,
                    PhotoDerivative.kind.in_(RESPONSIVE_VARIANTS),
                )
            )
        }
        _, missing, corrupt = check_references(root, set(saved.values()))
        damaged = set(missing + corrupt)
        profiles = {
            kind: profile
            for kind, profile in RESPONSIVE_VARIANTS.items()
            if kind not in saved or saved[kind] in damaged
        }
        if not profiles:
            return 0
        content = media_path(root, file_key(photo.digest)).read_bytes()
        if hashlib.sha256(content).hexdigest() != photo.digest:
            raise ValueError("Original checksum mismatch")
        if not dry_run:
            derivatives, _ = encode_gallery_images(content, profiles)
            repairs = {kind: data for kind, data in derivatives.items() if kind in saved}
            for kind, data in repairs.items():
                if file_key(hashlib.sha256(data).hexdigest()) == saved[kind]:
                    continue
                try:
                    legacy = reproduce_legacy_gallery_webp(content, profiles[kind])
                except HTTPException as error:
                    raise ValueError(
                        "Restore the exact referenced derivative from a verified backup"
                    ) from error
                if file_key(hashlib.sha256(legacy).hexdigest()) != saved[kind]:
                    raise ValueError(
                        "Restore the exact referenced derivative from a verified backup"
                    )
                repairs[kind] = legacy
            for kind, data in repairs.items():
                publish_bytes(root, data)
                del derivatives[kind]
            store_responsive(db, root, photo, derivatives)
        return len(profiles)


def backfill_gallery(
    root: Path,
    *,
    dry_run: bool,
    progress: ProgressSink,
    diagnostic: Callable[[str], None],
) -> dict[str, int]:
    cursor: UUID | None = None
    generated = failures = checked = 0
    pending = select(Photo.id, Photo.hike_id)
    with SessionLocal() as db:
        total = db.scalar(select(func.count()).select_from(pending.subquery())) or 0
    meter = Meter(
        "Checking gallery originals" if dry_run else "Generating responsive gallery images",
        progress,
        files=total,
    )
    while True:
        batch = pending if cursor is None else pending.where(Photo.id > cursor)
        with SessionLocal() as db:
            rows = db.execute(batch.order_by(Photo.id).limit(100)).all()
        if not rows:
            break
        for photo_id, hike_id in rows:
            try:
                generated += backfill_photo(root, hike_id, photo_id, dry_run=dry_run)
            except ValueError as error:
                failures += 1
                diagnostic(f"Photo {photo_id}: {error}")
            except (HTTPException, OSError):
                failures += 1
                diagnostic(
                    f"Photo {photo_id}: check the preserved original and media storage, then retry."
                )
            checked += 1
            meter.advance(files=1)
        cursor = rows[-1].id
    meter.finish()
    return {"checked": checked, "derivatives": generated, "failed": failures}
