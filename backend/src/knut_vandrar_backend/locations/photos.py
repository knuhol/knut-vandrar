"""Copy-on-first-use location text and transactional source invalidation."""

from uuid import UUID, uuid5

from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location_photo import LocationPhoto, LocationPhotoTranslation
from knut_vandrar_backend.models.photo import Photo, PhotoTranslation
from knut_vandrar_backend.models.translation import FieldSourceRevision, FieldTranslation
from knut_vandrar_backend.translations.lifecycle import retire_units


def candidate_id(location_id: UUID, hike: Hike, photo: Photo) -> UUID:
    # A pending edit must not follow a replacement image or a changed association.
    return uuid5(
        location_id, f"{hike.id}:{hike.updated_at}:{photo.id}:{photo.digest}:{photo.updated_at}"
    )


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
