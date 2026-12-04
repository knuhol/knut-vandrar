"""Publication checks shared by hike projections and their media."""

from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import and_, select
from sqlalchemy.orm import Session
from sqlalchemy.sql.elements import ColumnElement

from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.reference import Language
from knut_vandrar_backend.translations.public import available_hike_locale_sql

# Stored bytes can be reused after validation against current publication state.
PUBLIC_MEDIA_CACHE = "private, no-cache, must-revalidate"


def public_hike(db: Session, locale: str) -> ColumnElement[bool]:
    enabled = select(Language.code).where(Language.code == locale, Language.enabled).exists()
    return and_(Hike.published.is_(True), enabled, available_hike_locale_sql(db, locale))


def require_visible_hike(db: Session, hike_id: UUID, locale: str, admin: bool) -> Hike:
    query = select(Hike).where(Hike.id == hike_id)
    if not admin:
        query = query.where(public_hike(db, locale))
    hike = db.scalar(query)
    if hike is None:
        raise HTTPException(404, "Hike not found")
    return hike
