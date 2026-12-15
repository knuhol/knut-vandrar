"""Shared CRUD and manual translation endpoints for authored entities."""

from typing import Annotated, Any
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.auth import AdminViewer
from knut_vandrar_backend.api.editing import (
    TranslatedSectionPatch,
    editable_fields,
    require_draft_owner,
    require_editorial_completeness,
)
from knut_vandrar_backend.api.hike_visibility import public_hike, require_visible_hike
from knut_vandrar_backend.api.schemas.hike import (
    HikeGeographicLabelRead,
)
from knut_vandrar_backend.api.schemas.location import (
    AchievementCreate,
    AchievementRead,
    AchievementWrite,
)
from knut_vandrar_backend.api.schemas.pagination import Limit, Offset, Page
from knut_vandrar_backend.database.dependencies import get_db
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.reference import Language
from knut_vandrar_backend.tracking.discovery import lock_tracking
from knut_vandrar_backend.translations.content import set_source
from knut_vandrar_backend.translations.fields import FIELDS_BY_OWNER, SOURCE, STORES
from knut_vandrar_backend.translations.lifecycle import retire_units
from knut_vandrar_backend.translations.public import localized_content, missing_for_owner

DatabaseSession = Annotated[Session, Depends(get_db)]


def read_authored(db: Session, kind: str, entity: Any, locale: str) -> dict[str, Any]:
    text, metadata = localized_content(db, kind, entity.id, locale)
    result = {field.name: getattr(text, field.name) for field in FIELDS_BY_OWNER[kind]}
    result.update(id=entity.id, translation=metadata)
    if kind == "photo":
        from knut_vandrar_backend.api.photos import read_photo

        return read_photo(db, entity, locale)
    if kind == "achievement":
        result.update(hike_id=entity.hike_id, icon=entity.icon, sort_order=entity.sort_order)

    return result


def authored_router(
    kind: str, path: str, write_schema: Any, read_schema: Any, create_schema: Any
) -> APIRouter:
    spec = STORES[kind]
    router = APIRouter(prefix=path, tags=[kind])

    def require(db: Session, entity_id: UUID) -> Any:
        entity = db.get(spec.owner, entity_id)
        if entity is None:
            raise HTTPException(404, "Content not found")

        return entity

    def save(
        db: Session,
        entity: Any,
        payload: Any,
        confirmed: dict[str, dict[str, UUID]] | None = None,
    ) -> None:
        for key, value in payload.model_dump(exclude={"source", "translation_changes"}).items():
            setattr(entity, key, value)
        if kind == "achievement" and db.get(Hike, entity.hike_id) is None:
            raise HTTPException(422, "Hike not found")

        db.add(entity)
        db.flush()
        set_source(db, kind, entity, payload.source.model_dump(), confirmed)

    def create(
        payload: Any,
        db: DatabaseSession,
        draft_owner: UUID | None = None,
        request_id: UUID | None = None,
    ) -> Any:
        lock_tracking(db)
        owner = getattr(payload, "hike_id", None)
        require_draft_owner(db, draft_owner, owner)
        if owner is not None:
            db.get(Hike, owner, with_for_update=True)
        if (
            request_id is not None
            and (existing := db.get(spec.owner, request_id, with_for_update=True)) is not None
        ):
            result = read_schema.model_validate(read_authored(db, kind, existing, SOURCE))
            if editable_fields(write_schema, result.model_dump(mode="json")) != payload.model_dump(
                mode="json", exclude={"translation_changes"}
            ):
                raise HTTPException(
                    409,
                    "This creation request already saved different values. Reopen the saved record to edit it.",
                )

            result.section_translations = (
                payload.acknowledge_creation(db, existing.id, kind) or None
            )

            return result

        entity = spec.owner(id=request_id or uuid4())
        finish_translations = payload.prepare_translations(db, entity.id, kind)
        save(db, entity, payload)
        result = read_schema.model_validate(read_authored(db, kind, entity, SOURCE))
        result.section_translations = finish_translations() or None
        require_editorial_completeness(db, kind, entity.id)
        db.commit()

        return result

    def update(entity_id: UUID, payload: Any, db: DatabaseSession) -> Any:
        lock_tracking(db)
        entity = require(db, entity_id)
        if kind == "achievement":
            db.get(Hike, payload.hike_id, with_for_update=True)
        save(db, entity, payload)
        require_editorial_completeness(db, kind, entity.id)
        db.commit()

        return read_authored(db, kind, entity, SOURCE)

    @router.patch("/{entity_id}", response_model=read_schema, name=f"patch_{kind}")
    def patch_record(
        entity_id: UUID,
        patch: TranslatedSectionPatch,
        db: DatabaseSession,
        draft_owner: UUID | None = None,
    ) -> Any:
        lock_tracking(db)
        require_draft_owner(db, draft_owner, draft_owner)
        entity = db.get(spec.owner, entity_id, with_for_update=True)
        if entity is None:
            raise HTTPException(404, "Content not found")

        require_draft_owner(db, draft_owner, getattr(entity, "hike_id", None))
        detail = read_schema.model_validate(read_authored(db, kind, entity, SOURCE)).model_dump(
            mode="json"
        )
        payload = patch.validate_values(
            write_schema, patch.apply(editable_fields(write_schema, detail))
        )
        finish_translations = patch.prepare_translations(db, entity_id, kind)
        save(db, entity, payload, patch.protected_translation_removals)
        result = read_schema.model_validate(read_authored(db, kind, entity, SOURCE))
        result.section_translations = finish_translations() or None
        require_editorial_completeness(db, kind, entity.id)
        db.commit()

        return result

    def listing(
        db: DatabaseSession,
        admin: AdminViewer,
        locale: str = "en",
        limit: Limit = 10,
        offset: Offset = 0,
        hike_id: UUID | None = None,
    ) -> Any:
        query = select(spec.owner)
        if not admin:
            query = query.where(~missing_for_owner(db, kind, spec.owner.id, locale))
        if kind == "achievement":
            if not admin:
                query = query.join(Hike).where(public_hike(db, locale))
            if hike_id is not None:
                query = query.where(spec.owner.hike_id == hike_id)

        total = db.scalar(select(func.count()).select_from(query.subquery())) or 0

        ordering: tuple[Any, ...]
        if kind == "achievement":
            ordering = (spec.owner.sort_order, spec.owner.id)
        else:
            ordering = (spec.owner.id,)

        return {
            "items": [
                read_authored(db, kind, entity, locale)
                for entity in db.scalars(query.order_by(*ordering).limit(limit).offset(offset))
            ],
            "total": total,
            "limit": limit,
            "offset": offset,
        }

    def get(entity_id: UUID, db: DatabaseSession, admin: AdminViewer, locale: str = "en") -> Any:
        entity = require(db, entity_id)
        if kind == "achievement":
            require_visible_hike(db, entity.hike_id, locale, admin)
        if not admin and db.scalar(select(missing_for_owner(db, kind, entity_id, locale))):
            raise HTTPException(404, "Content translation not found")

        return read_authored(db, kind, entity, locale)

    def remove(entity_id: UUID, db: DatabaseSession) -> Response:
        lock_tracking(db)
        entity = db.get(spec.owner, entity_id, with_for_update=True)
        if entity is None:
            raise HTTPException(404, "Content not found")

        retire_units(db, kind, [entity.id])
        db.delete(entity)
        db.commit()

        return Response(status_code=204)

    create.__annotations__["payload"] = create_schema
    update.__annotations__["payload"] = write_schema
    router.add_api_route(
        "",
        create,
        methods=["POST"],
        response_model=read_schema,
        status_code=201,
        name=f"create_{kind}",
    )
    router.add_api_route(
        "", listing, methods=["GET"], response_model=Page[read_schema], name=f"list_{kind}"
    )
    router.add_api_route(
        "/{entity_id}", get, methods=["GET"], response_model=read_schema, name=f"get_{kind}"
    )
    router.add_api_route(
        "/{entity_id}", update, methods=["PUT"], response_model=read_schema, name=f"update_{kind}"
    )
    router.add_api_route(
        "/{entity_id}", remove, methods=["DELETE"], status_code=204, name=f"delete_{kind}"
    )

    return router


achievements_router = authored_router(
    "achievement", "/api/achievements", AchievementWrite, AchievementRead, AchievementCreate
)

geographic_labels_router = APIRouter(prefix="/api/hike-geographic-labels")


@geographic_labels_router.get("/{entity_id}", response_model=HikeGeographicLabelRead)
def read_geographic_label(
    entity_id: UUID, db: DatabaseSession, admin: AdminViewer, locale: str = "en"
) -> Any:
    require_visible_hike(db, entity_id, locale, admin)
    kind = "hike_geographic_label"
    entity = db.get(STORES[kind].owner, entity_id)
    language = db.get(Language, locale)
    if entity is None or language is None or not language.enabled:
        raise HTTPException(404, "Content or language not found")
    if not admin and db.scalar(select(missing_for_owner(db, kind, entity_id, locale))):
        raise HTTPException(404, "Geographic label translation not found")

    return read_authored(db, kind, entity, locale)
