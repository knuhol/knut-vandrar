"""Publication checks shared by hike projections and their media."""

from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.translations.public import public_hike as public_hike

# Stored bytes can be reused after validation against current publication state.
PUBLIC_MEDIA_CACHE = "private, no-cache, must-revalidate"


def require_visible_hike(db: Session, hike_id: UUID, locale: str, admin: bool) -> Hike:
    query = select(Hike).where(Hike.id == hike_id)
    if not admin:
        query = query.where(public_hike(db, locale))
    hike = db.scalar(query)
    if hike is None:
        raise HTTPException(404, "Hike not found")

    return hike
