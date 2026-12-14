"""Generate optional gallery profiles and recover exact referenced bytes from originals."""

import hashlib
from collections.abc import Callable
from pathlib import Path
from uuid import UUID

from sqlalchemy import func, select

from knut_vandrar_backend.database.revision import IncompatibleSchema, require_current_schema
from knut_vandrar_backend.database.session import SessionLocal
from knut_vandrar_backend.media.encoding import (
    ImageEncodingError,
    ImageTooLarge,
    encode_legacy_gallery,
)
from knut_vandrar_backend.media.inventory import check_references
from knut_vandrar_backend.media.photos import (
    GALLERY_VARIANTS,
    encode_gallery_images,
    photo_derivatives,
    publish_derivatives,
)
from knut_vandrar_backend.media.progress import Meter, ProgressSink
from knut_vandrar_backend.media.storage import file_key, media_path, publish_bytes
from knut_vandrar_backend.media.transactions import protect_transaction
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.photo import Photo


def backfill_photo(root: Path, hike_id: UUID, photo_id: UUID, *, dry_run: bool) -> int:
    with SessionLocal.begin() as db:
        require_current_schema(db.connection())
        if not dry_run:
            protect_transaction(db, root)
            if db.scalar(select(Hike.id).where(Hike.id == hike_id).with_for_update()) is None:
                return 0

        photo = db.get(Photo, photo_id)
        if photo is None:
            return 0

        saved = {kind: file_key(row.sha256) for kind, row in photo_derivatives(photo).items()}
        _, missing, corrupt = check_references(root, set(saved.values()))
        damaged = set(missing + corrupt)
        profiles = {
            kind: profile
            for kind, profile in GALLERY_VARIANTS.items()
            if kind not in saved or saved[kind] in damaged
        }
        if not profiles:
            return 0

        content = media_path(root, file_key(photo.digest)).read_bytes()
        if hashlib.sha256(content).hexdigest() != photo.digest:
            raise ValueError("Original checksum mismatch")
        if not dry_run:
            derivatives = _recover_derivatives(content, profiles, saved)
            for kind in profiles:
                if kind in saved:
                    publish_bytes(root, derivatives.pop(kind))

            photo.derivatives.update(publish_derivatives(root, derivatives))

        return len(profiles)


def _recover_derivatives(
    content: bytes, profiles: dict[str, tuple[int, int]], saved: dict[str, str]
) -> dict[str, bytes]:
    try:
        derivatives, _ = encode_gallery_images(content, profiles)
    except ImageTooLarge:
        # Stored legacy originals can exceed the current upload edge within the old pixel budget.
        derivatives, _ = encode_legacy_gallery(content, profiles)
    else:
        mismatched = {
            kind: profiles[kind]
            for kind, data in derivatives.items()
            if kind in saved and file_key(hashlib.sha256(data).hexdigest()) != saved[kind]
        }
        if mismatched:
            try:
                legacy, _ = encode_legacy_gallery(content, mismatched)
            except ImageEncodingError as error:
                raise ValueError(
                    "Restore the exact referenced derivative from a verified backup"
                ) from error

            derivatives.update(legacy)

    for kind in saved.keys() & derivatives.keys():
        if file_key(hashlib.sha256(derivatives[kind]).hexdigest()) != saved[kind]:
            raise ValueError("Restore the exact referenced derivative from a verified backup")

    return derivatives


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
        require_current_schema(db.connection())
        total = db.scalar(select(func.count()).select_from(pending.subquery())) or 0

    operation = "Generating responsive gallery images"
    if dry_run:
        operation = "Checking gallery originals"

    meter = Meter(operation, progress, files=total)
    while True:
        if cursor is None:
            batch = pending
        else:
            batch = pending.where(Photo.id > cursor)

        with SessionLocal() as db:
            require_current_schema(db.connection())
            rows = db.execute(batch.order_by(Photo.id).limit(100)).all()
        if not rows:
            break

        for photo_id, hike_id in rows:
            try:
                generated += backfill_photo(root, hike_id, photo_id, dry_run=dry_run)
            except IncompatibleSchema:
                raise
            except ValueError as error:
                failures += 1
                diagnostic(f"Photo {photo_id}: {error}")
            except (ImageEncodingError, OSError):
                failures += 1
                diagnostic(
                    f"Photo {photo_id}: check the preserved original and media storage, then retry."
                )

            checked += 1
            meter.advance(files=1)

        cursor = rows[-1].id

    meter.finish()

    return {"checked": checked, "derivatives": generated, "failed": failures}
