"""FastAPI application configuration."""

import asyncio
import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager, suppress
from time import monotonic
from typing import Any, Literal

from fastapi import Depends, FastAPI, Request, Response
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from knut_vandrar_backend.api.admin_listings import router as admin_listings_router
from knut_vandrar_backend.api.admin_locations import router as admin_locations_router
from knut_vandrar_backend.api.admin_search import router as admin_search_router
from knut_vandrar_backend.api.api_access import router as api_access_router
from knut_vandrar_backend.api.auth import READ_METHODS, require_write_auth
from knut_vandrar_backend.api.authored import (
    achievements_router,
    geographic_labels_router,
)
from knut_vandrar_backend.api.destinations import router as destinations_router
from knut_vandrar_backend.api.discovery import router as discovery_router
from knut_vandrar_backend.api.field import router as field_router
from knut_vandrar_backend.api.health import router as health_router
from knut_vandrar_backend.api.hike_imports import router as hike_imports_router
from knut_vandrar_backend.api.hikes import router as hikes_router
from knut_vandrar_backend.api.location_photos import router as location_photos_router
from knut_vandrar_backend.api.locations import router as locations_router
from knut_vandrar_backend.api.mapshare import router as mapshare_router
from knut_vandrar_backend.api.overnights import router as overnight_router
from knut_vandrar_backend.api.pages import admin_router as page_admin_router
from knut_vandrar_backend.api.pages import router as pages_router
from knut_vandrar_backend.api.photos import router as photos_router
from knut_vandrar_backend.api.replay import router as replay_router
from knut_vandrar_backend.api.tags import router as tags_router
from knut_vandrar_backend.api.tracking import router as tracking_router
from knut_vandrar_backend.api.tracks import router as tracks_router
from knut_vandrar_backend.api.translation_configurations import (
    router as translation_configurations_router,
)
from knut_vandrar_backend.api.translations import router as translations_router
from knut_vandrar_backend.database.revision import require_current_schema
from knut_vandrar_backend.database.session import SessionLocal, engine
from knut_vandrar_backend.editorial.access import purge_expired_events
from knut_vandrar_backend.editorial.admission import record_scope_denial
from knut_vandrar_backend.editorial.api import editorial
from knut_vandrar_backend.hikes.errors import (
    HikeConflict,
    HikeContextChanged,
    HikeEditError,
    HikeFieldError,
    HikeMissing,
    OversizedHikeFile,
)
from knut_vandrar_backend.hikes.publication import PublicationError
from knut_vandrar_backend.hikes.route_countries import refresh_route_country_batch
from knut_vandrar_backend.models.tracking import GarminSettings
from knut_vandrar_backend.overnights.osm import enrich_next
from knut_vandrar_backend.overnights.worker import advance
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tags.service import TagViolation
from knut_vandrar_backend.tracking.credentials import decrypt_password
from knut_vandrar_backend.tracking.diagnostics import POLL_TICK_SECONDS
from knut_vandrar_backend.tracking.discovery import enrich_discovery
from knut_vandrar_backend.tracking.fixtures import ReplaySourceError, ReplayUnavailable
from knut_vandrar_backend.tracking.replay import recover_replay, tick_replay
from knut_vandrar_backend.tracking.worker import poll
from knut_vandrar_backend.translations.errors import (
    TranslationConflict,
    TranslationContextChanged,
    TranslationError,
)

type JobName = Literal[
    "mapshare",
    "discovery",
    "overnights",
    "route_countries",
    "accommodation",
    "replay",
    "editorial_retention",
]
job_log = logging.getLogger("uvicorn.error.jobs")


async def run_periodically(
    stop: asyncio.Event, name: JobName, job: Callable[[], None], interval: int
) -> None:
    while not stop.is_set():
        with suppress(TimeoutError):
            await asyncio.wait_for(stop.wait(), timeout=interval)
        if stop.is_set():
            break

        started = monotonic()
        try:
            await asyncio.to_thread(job)
        except Exception:
            # Exceptions may contain a request URL, provider content or private parameters.
            result = "failed"
            level = logging.ERROR
        else:
            result = "completed"
            level = logging.INFO

        job_log.log(
            level,
            "job=%s result=%s duration_ms=%d",
            name,
            result,
            round((monotonic() - started) * 1000),
        )


def validate_garmin_credential() -> None:
    with SessionLocal() as db:
        require_current_schema(db.connection())
        config = db.get(GarminSettings, 1)
        if config is not None:
            decrypt_password(config.password_ciphertext)


def cleanup_editorial_history() -> None:
    with SessionLocal() as db:
        purge_expired_events(db)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    """Release SQLAlchemy pooled connections when the application stops."""
    await asyncio.to_thread(validate_garmin_credential)
    local_replay = settings.deployment_environment == "local"
    if local_replay:
        await asyncio.to_thread(recover_replay)

    await asyncio.to_thread(cleanup_editorial_history)
    stop = asyncio.Event()
    workers = [
        asyncio.create_task(
            run_periodically(stop, "editorial_retention", cleanup_editorial_history, interval=3600)
        ),
        asyncio.create_task(
            run_periodically(stop, "route_countries", refresh_route_country_batch, interval=15)
        ),
    ]
    if not settings.local_preview:
        workers.extend(
            [
                asyncio.create_task(
                    run_periodically(stop, "mapshare", poll, interval=POLL_TICK_SECONDS)
                ),
                asyncio.create_task(
                    run_periodically(stop, "discovery", enrich_discovery, interval=60)
                ),
                asyncio.create_task(run_periodically(stop, "overnights", advance, interval=30)),
                asyncio.create_task(
                    run_periodically(stop, "accommodation", enrich_next, interval=60)
                ),
            ]
        )
    if local_replay:
        workers.append(
            asyncio.create_task(run_periodically(stop, "replay", tick_replay, interval=1))
        )

    try:
        yield
    finally:
        stop.set()
        await asyncio.gather(*workers)
        engine.dispose()


class BackendAPI(FastAPI):
    """Document the global write policy without marking public reads as protected."""

    def openapi(self) -> dict[str, Any]:
        schema = super().openapi()
        for path in schema.get("paths", {}).values():
            for method, operation in path.items():
                if method.upper() in READ_METHODS and not operation.get("x-admin-only"):
                    operation.pop("security", None)
                elif method.upper() in {"POST", "PUT", "PATCH", "DELETE"} or operation.get(
                    "x-admin-only"
                ):
                    responses = operation.setdefault("responses", {})
                    responses.setdefault("401", {"description": "Missing or invalid Bearer token"})
                    responses.setdefault(
                        "503", {"description": "API write access is not configured"}
                    )

        return schema


app = BackendAPI(
    title="knut-vandrar API",
    version="0.1.0",
    lifespan=lifespan,
    dependencies=[Depends(require_write_auth)],
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.cors_origins),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(HikeEditError)
async def hike_edit_error(_: Request, exc: HikeEditError) -> JSONResponse:
    if isinstance(exc, HikeFieldError):
        if isinstance(exc, OversizedHikeFile):
            status = 413
        else:
            status = 422

        return JSONResponse(
            status_code=status, content={"detail": [{"loc": [exc.field], "msg": str(exc)}]}
        )

    status = {HikeMissing: 404, HikeConflict: 409, HikeContextChanged: 412}.get(type(exc), 422)

    return JSONResponse(status_code=status, content={"detail": exc.detail})


@app.exception_handler(PublicationError)
async def publication_error(_: Request, exc: PublicationError) -> JSONResponse:
    return JSONResponse(status_code=422, content={"detail": jsonable_encoder(exc.issues)})


@app.exception_handler(ReplaySourceError)
async def replay_source_error(_: Request, exc: ReplaySourceError) -> JSONResponse:
    if isinstance(exc, ReplayUnavailable):
        status = 404
    else:
        status = 503

    return JSONResponse(status_code=status, content={"detail": str(exc)})


@app.exception_handler(TagViolation)
async def tag_validation_error(_: Request, exc: TagViolation) -> JSONResponse:
    issue = {"loc": [exc.field], "msg": str(exc), **exc.context}

    return JSONResponse(status_code=422, content={"detail": jsonable_encoder([issue])})


@app.exception_handler(TranslationError)
async def translation_error(_: Request, exc: TranslationError) -> JSONResponse:
    if isinstance(exc, TranslationContextChanged):
        return JSONResponse(
            status_code=412, content={"detail": {"code": "context_changed", "field": exc.field}}
        )
    if isinstance(exc, TranslationConflict):
        return JSONResponse(status_code=409, content={"detail": exc.reason})

    return JSONResponse(status_code=422, content={"detail": str(exc)})


@app.exception_handler(RequestValidationError)
async def validation_errors(_: Request, exc: RequestValidationError) -> JSONResponse:
    # Form clients need the field paths and constraints. Input can contain credentials.
    issues = [
        {key: value for key, value in issue.items() if key != "input"} for issue in exc.errors()
    ]

    return JSONResponse(status_code=422, content={"detail": jsonable_encoder(issues)})


@app.middleware("http")
async def indexing_headers(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    response = await call_next(request)
    authorization = request.headers.get("authorization", "")
    if (
        response.status_code in {401, 403}
        and authorization.startswith("Bearer kve1.")
        and not request.url.path.startswith("/api/editorial/")
    ):
        correlation = await asyncio.to_thread(record_scope_denial, request, authorization[7:])
        if correlation:
            response.headers["X-Request-ID"] = str(correlation)
    if request.url.path.startswith(("/api/hikes", "/api/photos", "/api/locations")):
        response.headers.add_vary_header("Authorization")
        if "cache-control" not in response.headers:
            response.headers["Cache-Control"] = "private, no-store"
    if request.headers.get("authorization"):
        response.headers.add_vary_header("Authorization")
        if "cache-control" not in response.headers:
            response.headers["Cache-Control"] = "private, no-store"
    # Public image responses remain indexable; JSON endpoints are data, not pages.
    if response.headers.get("content-type", "").startswith("application/json"):
        response.headers["X-Robots-Tag"] = "noindex"

    return response


app.mount("/api/editorial/v1", editorial)
app.include_router(api_access_router)
app.include_router(admin_listings_router)
app.include_router(admin_search_router)
app.include_router(tags_router)
app.include_router(admin_locations_router)
app.include_router(photos_router)
app.include_router(discovery_router)
app.include_router(tracking_router)
app.include_router(overnight_router)
app.include_router(mapshare_router)
app.include_router(hike_imports_router)
app.include_router(replay_router)
app.include_router(hikes_router)
app.include_router(tracks_router)
app.include_router(destinations_router)
app.include_router(location_photos_router)
app.include_router(locations_router)
app.include_router(health_router)


app.include_router(geographic_labels_router)
app.include_router(achievements_router)
app.include_router(translations_router)
app.include_router(translation_configurations_router)

app.include_router(pages_router)
app.include_router(page_admin_router)
app.include_router(field_router)
