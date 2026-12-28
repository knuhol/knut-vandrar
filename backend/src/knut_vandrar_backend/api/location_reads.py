"""Project location pages and the locations embedded in a page of hikes."""

from collections import defaultdict
from collections.abc import Collection, Sequence
from typing import Any
from uuid import UUID

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.schemas.location import (
    LocationDetailRead,
    LocationRead,
    RatingWrite,
    TranslationMetadata,
)
from knut_vandrar_backend.api.tag_registry import tags_for_owners
from knut_vandrar_backend.locations.publication import publication_gaps
from knut_vandrar_backend.models.location import (
    HikingLocation,
    LocationCountry,
    LocationLogo,
    LocationMonth,
    LocationOvernightOption,
    LocationRating,
    LocationRestriction,
    LocationTranslation,
    LocationWaterSource,
)
from knut_vandrar_backend.translations.public import project_row

COLLECTIONS: dict[str, tuple[Any, str]] = {
    "country_codes": (LocationCountry, "country_code"),
    "hiking_months": (LocationMonth, "month"),
    "water_sources": (LocationWaterSource, "source_type"),
    "overnight_options": (LocationOvernightOption, "accommodation_type"),
    "overnight_restrictions": (LocationRestriction, "restriction_type"),
}


def _collection_values(db: Session, ids: Collection[UUID]) -> dict[UUID, dict[str, Any]]:
    values: dict[UUID, dict[str, Any]] = {key: {} for key in ids}
    for name, (model, column) in COLLECTIONS.items():
        field = getattr(model, column)
        children: dict[UUID, list[Any]] = defaultdict(list)
        for key, value in db.execute(
            select(model.location_id, field)
            .where(model.location_id.in_(ids))
            .order_by(model.location_id, field)
        ):
            children[key].append(value)

        for key in ids:
            values[key][name] = children[key]

    return values


def read_locations(
    db: Session,
    entities: Sequence[HikingLocation],
    request: Request | None,
    locales: Collection[str],
    *,
    include_unnamed_tags: bool = False,
) -> dict[tuple[UUID, str], LocationRead]:
    if not entities:
        return {}

    ids = {entity.id for entity in entities}
    fields = _collection_values(db, ids)
    ratings = {
        row.location_id: RatingWrite.model_validate(row, from_attributes=True)
        for row in db.scalars(select(LocationRating).where(LocationRating.location_id.in_(ids)))
    }
    logos = {
        key: digest
        for key, digest in db.execute(
            select(LocationLogo.location_id, LocationLogo.sha256).where(
                LocationLogo.location_id.in_(ids)
            )
        )
    }
    translations = {
        (row.location_id, row.locale_code): row
        for row in db.scalars(
            select(LocationTranslation).where(
                LocationTranslation.location_id.in_(ids),
                LocationTranslation.locale_code.in_(locales),
            )
        )
    }
    tags = tags_for_owners(db, entities, locales, include_unnamed=include_unnamed_tags)
    result = {}
    for entity in entities:
        key = entity.id
        if not entity.hiking_months_known:
            fields[key]["hiking_months"] = None

        if request and key in logos:
            logo = str(request.url_for("get_location_logo", location_id=str(key)))
        else:
            logo = None

        for locale in locales:
            target = translations.get((key, locale))
            text = project_row("location", target)
            result[key, locale] = LocationRead(
                id=key,
                kind=entity.kind,
                main_template_id=entity.main_template_id,
                published=entity.published,
                official_url=entity.official_url,
                image_revision=logos.get(key),
                logo_url=logo,
                information_checked_at=entity.information_checked_at,
                water_sources_status=entity.water_sources_status,
                overnight_options_status=entity.overnight_options_status,
                overnight_restrictions_status=entity.overnight_restrictions_status,
                name=text.name,
                description_markdown=text.description_markdown,
                season_note=text.season_note,
                overnight_restrictions_note=text.overnight_restrictions_note,
                translation=TranslationMetadata(locale=locale),
                tags=tags.get((key, locale), []),
                ratings=ratings.get(key),
                **fields[key],
            )

    return result


def read_location(
    db: Session,
    entity: HikingLocation,
    request: Request,
    locale: str,
    *,
    include_unnamed_tags: bool = False,
) -> LocationDetailRead:
    location = read_locations(
        db, [entity], request, [locale], include_unnamed_tags=include_unnamed_tags
    )[entity.id, locale]
    # Keep the original upload name and write revision in the source editor.
    if include_unnamed_tags:
        location.polygon_filename = entity.polygon_filename
        location.polygon_revision = entity.polygon_revision
    gaps = []
    if not entity.published and include_unnamed_tags:
        gaps = list(publication_gaps(db, entity).values())

    return LocationDetailRead(**location.model_dump(), publication_gaps=gaps)
