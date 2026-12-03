"""Bounded URL discovery without loading stories, photos, or related trail content."""

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import func, literal, select, union_all
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.schemas.hike import HikeDiscoveryRead, HikeSlugRead
from knut_vandrar_backend.api.schemas.pagination import Limit, Offset, Page
from knut_vandrar_backend.database.dependencies import get_db
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.translations.fields import SOURCE, TARGETS
from knut_vandrar_backend.translations.public import fallback_hike_slug, hike_locale_row_condition

router = APIRouter(prefix="/api/discovery", tags=["discovery"])


@router.get("/hikes", response_model=Page[HikeDiscoveryRead])
def discover_hikes(
    db: Annotated[Session, Depends(get_db)], limit: Limit = 100, offset: Offset = 0
) -> Page[HikeDiscoveryRead]:
    query = select(Hike.id).where(Hike.published.is_(True), Hike.translations.any())
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    ids = db.scalars(query.order_by(Hike.id).limit(limit).offset(offset)).all()
    translations: dict[str, list[HikeSlugRead]] = {str(hike_id): [] for hike_id in ids}
    if ids:
        localized = union_all(
            *(
                select(
                    HikeTranslation.hike_id,
                    literal(locale).label("locale"),
                    HikeTranslation.slug,
                    HikeTranslation.locale_code.label("stored_locale"),
                )
                .join(Hike)
                .where(HikeTranslation.hike_id.in_(ids), hike_locale_row_condition(db, locale))
                for locale in (SOURCE, *TARGETS)
            )
        ).subquery()
        for hike_id, locale, slug, stored_locale in db.execute(
            select(localized).order_by(localized.c.locale)
        ):
            public_slug = slug if locale == stored_locale else fallback_hike_slug(hike_id, slug)
            translations[str(hike_id)].append(HikeSlugRead(locale=locale, slug=public_slug))
    return Page(
        items=[
            HikeDiscoveryRead(id=hike_id, translations=translations[str(hike_id)])
            for hike_id in ids
        ],
        total=total,
        limit=limit,
        offset=offset,
    )
