"""Versioned editorial REST application. Its credentials never enter the admin API."""

from typing import Annotated, Any, get_args
from uuid import UUID

from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import extract, func, or_, select
from starlette.exceptions import HTTPException as StarletteHTTPException

from knut_vandrar_backend.editorial.access import deployment, permissions
from knut_vandrar_backend.editorial.achievements import router as achievements_router
from knut_vandrar_backend.editorial.admission import EditorialAdmission
from knut_vandrar_backend.editorial.context import router as context_router
from knut_vandrar_backend.editorial.gallery import router as gallery_router
from knut_vandrar_backend.editorial.location_gallery import router as location_gallery_router
from knut_vandrar_backend.editorial.locations import router as locations_router
from knut_vandrar_backend.editorial.operations import (
    AccessDb,
    Condition,
    Db,
    hike_record,
    lock_hike,
    mutate,
    read_item,
    receipt,
)
from knut_vandrar_backend.editorial.schemas import (
    ContextRead,
    DeliveryReceipt,
    FieldRead,
    HikeDetail,
    HikeSummary,
)
from knut_vandrar_backend.editorial.text import HikeField, TextChange, change_text, text_item
from knut_vandrar_backend.hikes.errors import HikeMissing
from knut_vandrar_backend.models.editorial import EditorialCredential
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.translations.errors import (
    TranslationConflict,
    TranslationContextChanged,
    TranslationError,
)
from knut_vandrar_backend.translations.fields import SOURCE, TARGETS

editorial = FastAPI(
    title="Knut vandrar editorial API",
    version="1.0",
    docs_url=None,
    redoc_url=None,
    redirect_slashes=False,
    servers=[{"url": "/api/editorial/v1"}],
    description="Use a deployment-bound editorial bearer. Read the corresponding resource for its strong ETag. Each mutation requires If-Match and an Idempotency-Key (Unix UTC seconds, a period and 32 UUID hex digits). Reconcile uncertain outcomes with the credential’s exact receipt.",
)
editorial.add_middleware(EditorialAdmission)


def problem(request: Request, status: int, reason: str) -> JSONResponse:
    request.state.reason = reason
    return JSONResponse(
        {"detail": reason, "request_id": str(request.state.correlation)}, status_code=status
    )


@editorial.exception_handler(StarletteHTTPException)
async def http_problem(request: Request, error: StarletteHTTPException) -> JSONResponse:
    reason = "Check the operation and current item."
    if isinstance(error.detail, str):
        reason = error.detail

    return problem(request, error.status_code, reason)


@editorial.exception_handler(RequestValidationError)
async def invalid_request(request: Request, error: RequestValidationError) -> JSONResponse:
    return problem(
        request, 422, "Check the required fields, types and allowed values in the operation schema."
    )


@editorial.exception_handler(HikeMissing)
async def missing(request: Request, error: HikeMissing) -> JSONResponse:
    return problem(request, 404, "Hike not found.")


@editorial.exception_handler(TranslationError)
async def translation_problem(request: Request, error: TranslationError) -> JSONResponse:
    if isinstance(error, TranslationContextChanged):
        return problem(request, 412, "Read the current translation revision.")
    if isinstance(error, TranslationConflict):
        return problem(
            request, 409, "Check the source and acknowledge any protected translation removal."
        )

    return problem(request, 422, "Check the field length, Czech source and article origin.")


def summary(hike: Hike) -> dict[str, Any]:
    return dict(
        id=hike.id,
        titles={row.locale_code: row.title for row in hike.translations},
        slugs={row.locale_code: row.slug for row in hike.translations},
        location_id=hike.location_id,
        published=hike.published,
        status=hike.status,
        planned_start_at=hike.planned_start_at,
        planned_end_at=hike.planned_end_at,
        actual_start_at=hike.actual_start_at,
        actual_end_at=hike.actual_end_at,
    )


@editorial.get("/identity")
def identity() -> dict[str, str]:
    """Identify the deployment before sending a bearer credential."""
    target = deployment()
    return {"environment": target.environment, "issuer": target.issuer}


@editorial.get("/context", response_model=ContextRead)
def context(request: Request, db: AccessDb) -> dict[str, Any]:
    row = db.get(EditorialCredential, request.state.credential_id)
    if row is None:
        raise HTTPException(401, "Credential not found.")
    target = deployment()

    return dict(
        environment=target.environment,
        issuer=target.issuer,
        credential_id=row.id,
        permissions=permissions(row),
        locales=[SOURCE, *TARGETS],
    )


@editorial.get("/hikes", response_model=list[HikeSummary])
def hikes(
    db: Db,
    q: Annotated[str, Query(max_length=240)] = "",
    published: bool | None = None,
    year: Annotated[int | None, Query(ge=1, le=9999)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[dict[str, Any]]:
    query = select(Hike)
    if q:
        query = query.where(
            Hike.translations.any(
                or_(
                    HikeTranslation.title.icontains(q, autoescape=True),
                    HikeTranslation.slug.icontains(q, autoescape=True),
                )
            )
        )
    if year is not None:
        query = query.where(
            extract("year", func.coalesce(Hike.actual_start_at, Hike.planned_start_at)) == year
        )
    if published is not None:
        query = query.where(Hike.published == published)

    return [
        summary(hike) for hike in db.scalars(query.order_by(Hike.id).offset(offset).limit(limit))
    ]


@editorial.get("/hikes/{hike_id}", response_model=HikeDetail)
def hike_detail(db: Db, hike_id: UUID) -> dict[str, Any]:
    hike = hike_record(db, hike_id)
    return {
        **summary(hike),
        "distance_km": hike.distance_km,
        "ascent_m": hike.ascent_m,
        "time_zone": hike.time_zone,
        "route_template_id": hike.track_collection_id,
        "fields": {name: text_item(db, "hike", hike.id, name) for name in get_args(HikeField)},
    }


@editorial.get("/hikes/{hike_id}/text/{field}", response_model=FieldRead)
def read_text(db: Db, response: Response, hike_id: UUID, field: HikeField) -> dict[str, Any]:
    hike = hike_record(db, hike_id)
    return read_item(response, hike, text_item(db, "hike", hike_id, field))


@editorial.patch("/hikes/{hike_id}/text/{field}", response_model=DeliveryReceipt)
def write_text(
    db: Db, condition: Condition, hike_id: UUID, field: HikeField, body: TextChange
) -> dict[str, Any]:
    return mutate(
        db,
        condition,
        hike_id,
        lock=lock_hike,
        operation="update_hike_text",
        payload=body,
        inspect=lambda hike: text_item(db, "hike", hike.id, field),
        apply=lambda hike: change_text(db, "hike", hike, field, body),
        field=field,
        locales=tuple(body.values),
    )


@editorial.get("/receipts/{operation_id}", response_model=DeliveryReceipt)
def read_receipt(db: AccessDb, request: Request, operation_id: str) -> dict[str, object]:
    record = receipt(db, request.state.credential_id, operation_id)
    if not record or not record.receipt:
        raise HTTPException(404, "No committed receipt is available for this operation.")

    return record.receipt


editorial.include_router(locations_router)
editorial.include_router(location_gallery_router)
editorial.include_router(gallery_router)

editorial.include_router(achievements_router)
editorial.include_router(context_router)
