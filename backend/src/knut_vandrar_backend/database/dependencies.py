"""FastAPI dependencies for database sessions."""

from collections.abc import Generator
from functools import cache
from secrets import compare_digest
from uuid import UUID

from fastapi import Request
from sqlalchemy import ColumnElement, event, or_, select
from sqlalchemy.orm import (
    InstrumentedAttribute,
    LoaderCriteriaOption,
    ORMExecuteState,
    Session,
    with_loader_criteria,
)

from knut_vandrar_backend.database.base import Base
from knut_vandrar_backend.database.session import SessionLocal as SessionLocal
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import (
    HikeGeographicLabel,
    HikingLocation,
)
from knut_vandrar_backend.settings import settings


def location_is_public(location_id: UUID | InstrumentedAttribute[UUID]) -> ColumnElement[bool]:
    locations = HikingLocation.__table__
    if isinstance(location_id, UUID):
        return (
            select(locations.c.published)
            .where(locations.c.id == location_id)
            .scalar_subquery()
            .is_(True)
        )

    return HikingLocation.published.is_(True)


def has_published_hikes(location_id: UUID | InstrumentedAttribute[UUID]) -> ColumnElement[bool]:
    return select(Hike.id).where(Hike.location_id == location_id, Hike.published).exists()


@cache
def visibility_options() -> tuple[LoaderCriteriaOption, ...]:
    hikes = Hike.__table__
    public = (
        select(hikes.c.id)
        .where(hikes.c.published.is_(True), hikes.c.private.is_(False))
        .correlate(None)
    )
    options = [with_loader_criteria(Hike, Hike.published & ~Hike.private, include_aliases=True)]
    for mapper in Base.registry.mappers:
        entity = mapper.class_
        if hasattr(entity, "hike_id"):
            column = entity.hike_id
            options.append(
                with_loader_criteria(
                    entity, or_(column.is_(None), column.in_(public)), include_aliases=True
                )
            )
    public_location = location_is_public(HikingLocation.id)
    options.append(with_loader_criteria(HikingLocation, public_location, include_aliases=True))
    location_ids = select(HikingLocation.__table__.c.id).where(public_location).correlate(None)
    options.append(
        with_loader_criteria(
            HikeGeographicLabel, HikeGeographicLabel.id.in_(public), include_aliases=True
        )
    )
    for mapper in Base.registry.mappers:
        entity = mapper.class_
        if hasattr(entity, "location_id") and entity is not Hike:
            column = entity.location_id
            options.append(
                with_loader_criteria(
                    entity, or_(column.is_(None), column.in_(location_ids)), include_aliases=True
                )
            )

    return tuple(options)


def public_visibility(state: ORMExecuteState) -> None:
    if state.is_select:
        state.statement = state.statement.options(*visibility_options())


def get_db(request: Request) -> Generator[Session, None, None]:
    db = SessionLocal()
    token = settings.api_write_token
    scheme, _, credential = request.headers.get("authorization", "").partition(" ")
    if (
        scheme.lower() != "bearer"
        or not token
        or not compare_digest(credential.encode(), token.get_secret_value().encode())
    ):
        event.listen(db, "do_orm_execute", public_visibility)
    try:
        yield db
    finally:
        db.close()
