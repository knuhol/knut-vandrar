"""Authenticate and bound editorial traffic before FastAPI parses request bodies."""

from collections import OrderedDict
from contextlib import suppress
from logging import LogRecord, getLogger
from threading import Lock
from time import monotonic
from uuid import UUID, uuid4

from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError
from starlette.concurrency import run_in_threadpool
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from knut_vandrar_backend.database import dependencies
from knut_vandrar_backend.editorial.access import (
    InactiveCredential,
    authenticate,
    deployment,
    event,
    now,
)
from knut_vandrar_backend.editorial.credentials import Token
from knut_vandrar_backend.media.encoding import MAX_PHOTO_BYTES
from knut_vandrar_backend.models.editorial import EditorialCredential
from knut_vandrar_backend.models.location import HikingLocation
from knut_vandrar_backend.translations.fields import STORES

JSON_BYTES = 2 * 1024 * 1024


def omit_editorial_access_url(record: LogRecord) -> bool:
    # Uvicorn includes the raw URL in its access log. The scoped audit events carry safe labels.
    args = record.args

    return not (
        isinstance(args, tuple)
        and len(args) >= 3
        and isinstance(args[2], str)
        and args[2].startswith("/api/editorial/")
    )


class Budgets:
    """One bounded minute bucket per principal and operation class."""

    def __init__(self) -> None:
        self.lock = Lock()
        self.windows: OrderedDict[tuple[str, str], tuple[int, int]] = OrderedDict()

    def admit(self, principal: str, kind: str, limit: int) -> bool:
        minute = int(monotonic() // 60)
        key = (principal, kind)
        with self.lock:
            while self.windows and next(iter(self.windows.values()))[0] < minute:
                self.windows.popitem(last=False)
            if key not in self.windows and len(self.windows) >= 8192:
                return False
            _, previous = self.windows.get(key, (minute, 0))
            if previous >= limit:
                return False
            self.windows[key] = (minute, previous + 1)

            return True


def identify(raw: str) -> UUID:
    with dependencies.SessionLocal() as db:
        row = authenticate(db, deployment(), raw, lock=True)
        row.last_used_at = now(db)
        credential_id = row.id
        db.commit()

        return credential_id


def record_rejection(request: Request, status: int, reason: str) -> None:
    with dependencies.SessionLocal() as db:
        identity = getattr(request.state, "credential_id", None)
        row = None
        if identity:
            row = db.get(EditorialCredential, identity)
        outcome = "failed"
        if status in {401, 403, 404, 405, 429}:
            outcome = "denied"
        route = request.scope.get("route")
        operation = (
            getattr(request.state, "editorial_operation", None)
            or getattr(route, "name", None)
            or "editorial_request"
        )
        record = event(deployment(), operation, outcome, row)
        record.id = request.state.correlation
        record.reason = reason[:240]
        for name in ("hike_id", "location_id", "item_id"):
            value = request.path_params.get(name)
            if isinstance(value, (UUID, str)):
                with suppress(ValueError):
                    setattr(record, name, UUID(str(value)))
        if row and record.location_id:
            location = db.get(HikingLocation, record.location_id)
            if location:
                record.location_kind = location.kind
                record.location_name = STORES["location"].title(db, location.id, str(location.id))[
                    :200
                ]
        if row and record.hike_id:
            record.hike_name = STORES["hike"].title(db, record.hike_id, str(record.hike_id))[:200]
        record.field = getattr(request.state, "field_name", None)
        record.locales = getattr(request.state, "locales", None)
        db.add(record)
        db.commit()


scope_denials = Budgets()


def record_scope_denial(request: Request, raw: str) -> UUID | None:
    """Attribute a protected parent-route denial only after verifying the presented secret."""
    if Token.parse(raw) is None:
        return None
    source = "unknown"
    if request.client:
        source = request.client.host
    if not scope_denials.admit(source, "protected", 30):
        return None
    try:
        request.state.credential_id = identify(raw)
    except InactiveCredential as error:
        request.state.credential_id = error.identity
    except HTTPException:
        return None

    correlation = uuid4()
    request.state.correlation = correlation
    record_rejection(request, 401, "This operation requires an authorized human administrator.")

    return correlation


REASONS = {
    400: "Check the request headers.",
    401: "Use a valid credential for this deployment.",
    403: "Check the credential grants and current publication state.",
    404: "Check the operation, entity and item identifiers.",
    405: "Use a documented editorial operation.",
    409: "Read the operation receipt and current item before continuing.",
    412: "Read the changed item and resolve the conflict.",
    413: "Reduce the request size.",
    415: "Supply a supported content type.",
    422: "Check the content against the operation schema.",
    428: "Supply the revision returned by the item read.",
    429: "Wait before retrying.",
}


class EditorialAdmission:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app
        self.budgets = Budgets()
        getLogger("uvicorn.access").addFilter(omit_editorial_access_url)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        request = Request(scope, receive)
        request.state.correlation = uuid4()
        source = "unknown"
        if request.client:
            source = request.client.host

        async def send_private(message: Message) -> None:
            if message["type"] == "http.response.start":
                status = message["status"]
                if (
                    400 <= status < 500
                    or (status == 503 and getattr(request.state, "reason", None))
                ) and (
                    getattr(request.state, "credential_id", None)
                    or self.budgets.admit(source, "anonymous_event", 1)
                ):
                    reason = getattr(
                        request.state, "reason", REASONS.get(status, "Check the request.")
                    )
                    await run_in_threadpool(record_rejection, request, status, reason)
                message["headers"].extend(
                    [
                        (b"cache-control", b"private, no-store"),
                        (b"vary", b"Authorization"),
                        (b"x-request-id", str(request.state.correlation).encode()),
                    ]
                )
            await send(message)

        try:
            if (
                request.url.path == scope.get("root_path", "") + "/openapi.json"
                and request.method == "GET"
            ):
                await self.app(scope, receive, send_private)
                return
            if not self.budgets.admit(source, "source", 240):
                raise HTTPException(429, REASONS[429])
            target = deployment()
            if request.url.scheme != "https" and (
                target.environment != "local"
                or request.url.hostname not in {"127.0.0.1", "::1", "localhost"}
            ):
                raise HTTPException(403, "Remote editorial access requires HTTPS.")
            if (
                request.url.path == scope.get("root_path", "") + "/identity"
                and request.method == "GET"
            ):
                await self.app(scope, receive, send_private)
                return
            if any(
                name.lower() in {"access_token", "authorization", "token"}
                for name in request.query_params
            ):
                raise HTTPException(400, "Send credentials only in the Authorization header.")
            headers = request.headers.getlist("authorization")
            if len(headers) != 1 or not headers[0].startswith("Bearer "):
                raise HTTPException(401, REASONS[401])
            raw = headers[0][7:]
            identity = await run_in_threadpool(identify, raw)
            request.state.credential_id = identity
            if not self.budgets.admit(str(identity), "requests", 120):
                raise HTTPException(429, REASONS[429])
            if request.method in {"GET", "HEAD"}:
                await self.app(scope, receive, send_private)
                return
            if not self.budgets.admit(str(identity), "writes", 30):
                raise HTTPException(429, REASONS[429])
            limit = JSON_BYTES
            if request.headers.get("content-type") == "application/octet-stream":
                if not self.budgets.admit(str(identity), "uploads", 10):
                    raise HTTPException(429, REASONS[429])
                limit = MAX_PHOTO_BYTES
            length = request.headers.get("content-length", "0")
            if not length.isascii() or not length.isdigit() or len(length) > 15:
                raise HTTPException(400, REASONS[400])
            if int(length) > limit:
                raise HTTPException(413, REASONS[413])
            body = bytearray()
            async for chunk in request.stream():
                if len(body) + len(chunk) > limit:
                    raise HTTPException(413, REASONS[413])
                body.extend(chunk)

            delivered = False

            async def buffered() -> Message:
                nonlocal delivered
                if delivered:
                    return await receive()
                delivered = True

                return {"type": "http.request", "body": bytes(body), "more_body": False}

            await self.app(scope, buffered, send_private)
        except HTTPException as error:
            request.state.reason = str(error.detail)
            if isinstance(error, InactiveCredential):
                request.state.credential_id = error.identity
            response_headers: dict[str, str] = {}
            if error.status_code == 429:
                response_headers["Retry-After"] = "60"
            response = JSONResponse(
                {"detail": error.detail}, status_code=error.status_code, headers=response_headers
            )
            try:
                await response(scope, receive, send_private)
            except SQLAlchemyError:
                await JSONResponse(
                    {"detail": "Audit storage unavailable."},
                    status_code=503,
                    headers={"Cache-Control": "private, no-store"},
                )(scope, receive, send)
        except SQLAlchemyError:
            getLogger("uvicorn.error").warning(
                "Editorial storage unavailable, request %s", request.state.correlation
            )
            await JSONResponse(
                {"detail": "Storage unavailable. Reconcile the operation receipt."},
                status_code=503,
                headers={
                    "Cache-Control": "private, no-store",
                    "X-Request-ID": str(request.state.correlation),
                },
            )(scope, receive, send)
