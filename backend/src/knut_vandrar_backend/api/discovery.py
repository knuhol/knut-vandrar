"""Bounded URL discovery without loading stories, photos, or related trail content."""

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.schemas.hike import HikeDiscoveryRead, HikeSlugRead
from knut_vandrar_backend.api.schemas.pagination import Limit, Offset, Page
from knut_vandrar_backend.database.dependencies import get_db
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.reference import Language
from knut_vandrar_backend.translations.fields import SOURCE, TARGETS
from knut_vandrar_backend.translations.public import public_hike

router = APIRouter(prefix="/api/discovery", tags=["discovery"])


@router.get("/hikes", response_model=Page[HikeDiscoveryRead])
def discover_hikes(
    db: Annotated[Session, Depends(get_db)], limit: Limit = 100, offset: Offset = 0
) -> Page[HikeDiscoveryRead]:
    query = select(Hike.id).where(public_hike(SOURCE))
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    ids = db.scalars(query.order_by(Hike.id).limit(limit).offset(offset)).all()
    translations: dict[str, list[HikeSlugRead]] = {str(hike_id): [] for hike_id in ids}
    if ids:
        localized = (
            select(HikeTranslation.hike_id, HikeTranslation.locale_code, HikeTranslation.slug)
            .join(Language, Language.code == HikeTranslation.locale_code)
            .where(
                HikeTranslation.hike_id.in_(ids),
                HikeTranslation.locale_code.in_((SOURCE, *TARGETS)),
                Language.enabled,
            )
            .order_by(HikeTranslation.locale_code)
        )
        for hike_id, locale, slug in db.execute(localized):
            translations[str(hike_id)].append(HikeSlugRead(locale=locale, slug=slug))

    return Page(
        items=[
            HikeDiscoveryRead(id=hike_id, translations=translations[str(hike_id)])
            for hike_id in ids
        ],
        total=total,
        limit=limit,
        offset=offset,
    )
