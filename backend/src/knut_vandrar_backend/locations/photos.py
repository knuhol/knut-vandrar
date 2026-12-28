"""Copy-on-first-use location text and transactional source invalidation."""

from datetime import datetime
from typing import Any
from uuid import UUID, uuid5

from sqlalchemy import Select, and_, delete, func, literal, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import HikingLocation
from knut_vandrar_backend.models.location_photo import (
    LocationPhoto,
    LocationPhotoPosition,
    LocationPhotoTranslation,
)
from knut_vandrar_backend.models.photo import Photo, PhotoTranslation
from knut_vandrar_backend.models.translation import FieldSourceRevision, FieldTranslation
from knut_vandrar_backend.translations.lifecycle import retire_units


def next_position(db: Session, location_id: UUID) -> int:
    # Serialize appends from both upload paths with edits to this gallery.
    db.execute(select(HikingLocation.id).where(HikingLocation.id == location_id).with_for_update())
    linked = db.scalar(
        select(func.max(LocationPhotoPosition.sort_order)).where(
            LocationPhotoPosition.location_id == location_id
        )
    )
    direct = db.scalar(
        select(func.max(LocationPhoto.sort_order)).where(
            LocationPhoto.location_id == location_id, LocationPhoto.source_id.is_(None)
        )
    )

    return max((value for value in (linked, direct) if value is not None), default=-1) + 1


def append_source(db: Session, photo: Photo) -> None:
    location_id = db.get_one(Hike, photo.hike_id).location_id
    if location_id:
        db.add(
            LocationPhotoPosition(
                location_id=location_id,
                source_id=photo.id,
                sort_order=next_position(db, location_id),
            )
        )


def relink_photos(db: Session, hike_id: UUID, location_id: UUID | None) -> None:
    """A changed link or individual withdrawal starts a new set of candidates."""
    retire_photos(db, hike_id=hike_id)
    ids = list(
        db.scalars(
            select(Photo.id).where(Photo.hike_id == hike_id).order_by(Photo.sort_order, Photo.id)
        )
    )
    if not ids:
        return
    db.execute(delete(LocationPhotoPosition).where(LocationPhotoPosition.source_id.in_(ids)))
    if location_id:
        first = next_position(db, location_id)
        for index, key in enumerate(ids, first):
            db.add(LocationPhotoPosition(location_id=location_id, source_id=key, sort_order=index))


def candidate_id(location_id: UUID, hike: Hike, photo: Photo) -> UUID:
    return candidate_key(
        location_id, hike.id, hike.updated_at, photo.id, photo.digest, photo.updated_at
    )


def candidate_key(
    location_id: UUID,
    hike_id: UUID,
    hike_updated: datetime,
    photo_id: UUID,
    digest: str,
    photo_updated: datetime,
) -> UUID:
    # A pending edit must not follow a replacement image or a changed association.
    return uuid5(location_id, f"{hike_id}:{hike_updated}:{photo_id}:{digest}:{photo_updated}")


def gallery_entries(
    location_id: UUID, *, include_unavailable: bool, public: bool = False
) -> Select[Any]:
    """Filter before paging. A linked slot survives the first local text or visibility edit."""
    linked = (
        select(
            LocationPhotoPosition.sort_order,
            LocationPhoto.id,
            Photo.id.label("source_id"),
            LocationPhoto.visible,
            Photo.digest,
            Hike.published,
            Hike.private,
            Hike.id.label("hike_id"),
            Hike.updated_at.label("hike_updated"),
            Photo.updated_at.label("photo_updated"),
        )
        .select_from(LocationPhotoPosition)
        .join(Photo, Photo.id == LocationPhotoPosition.source_id)
        .join(Hike, Hike.id == Photo.hike_id)
        .outerjoin(
            LocationPhoto,
            and_(LocationPhoto.source_id == Photo.id, LocationPhoto.location_id == location_id),
        )
        .where(LocationPhotoPosition.location_id == location_id, Hike.location_id == location_id)
    )
    uploads = select(
        LocationPhoto.sort_order,
        LocationPhoto.id,
        LocationPhoto.source_id,
        LocationPhoto.visible,
        LocationPhoto.digest,
        literal(None),
        literal(None),
        literal(None),
        literal(None),
        literal(None),
    ).where(LocationPhoto.location_id == location_id, LocationPhoto.source_id.is_(None))
    if not include_unavailable:
        linked = linked.where(Hike.published, ~Hike.private)
    if public:
        linked = linked.where(LocationPhoto.visible)
        uploads = uploads.where(LocationPhoto.visible)
    entries = linked.union_all(uploads).subquery()

    return select(entries).order_by(entries.c.sort_order, entries.c.id, entries.c.source_id)


def inherit(db: Session, location_id: UUID, key: UUID, source: Photo) -> LocationPhoto:
    photo = LocationPhoto(location_id=location_id, id=key, source_id=source.id, visible=False)
    db.add(photo)
    db.flush()
    for row in db.scalars(select(PhotoTranslation).where(PhotoTranslation.photo_id == source.id)):
        db.add(
            LocationPhotoTranslation(
                photo_id=key, locale_code=row.locale_code, alt=row.alt, caption=row.caption
            )
        )

    # Preserve the observed translation context for a simultaneous first text edit.
    # No jobs, history or pending requests are transferred.
    for model in (FieldSourceRevision, FieldTranslation):
        for state in db.scalars(
            select(model).where(
                model.owner_id == source.id, model.field_type.in_(["photo.alt", "photo.caption"])
            )
        ):
            assert isinstance(state, (FieldSourceRevision, FieldTranslation))
            values = {
                col.name: getattr(state, col.name)
                for col in model.__table__.columns
                if col.name not in {"field_type", "owner_id", "retranslation_requested"}
            }
            db.add(model(owner_id=key, field_type="location_" + state.field_type, **values))
    db.flush()
    db.refresh(photo)

    return photo


def retire_photos(
    db: Session,
    *,
    hike_id: UUID | None = None,
    source_id: UUID | None = None,
    location_id: UUID | None = None,
) -> None:
    query = select(LocationPhoto)
    if hike_id:
        query = query.where(
            LocationPhoto.source_id.in_(select(Photo.id).where(Photo.hike_id == hike_id))
        )
    elif source_id:
        db.execute(
            delete(LocationPhotoPosition).where(LocationPhotoPosition.source_id == source_id)
        )
        query = query.where(LocationPhoto.source_id == source_id)
    elif location_id:
        query = query.where(LocationPhoto.location_id == location_id)
    else:
        raise ValueError("Missing photo owner")
    rows = list(db.scalars(query.order_by(LocationPhoto.id).with_for_update()))
    retire_units(db, "location_photo", [row.id for row in rows])
    for row in rows:
        db.delete(row)
    if rows:
        db.flush()
