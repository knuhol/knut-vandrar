"""Bound route-import JSON requests before validation materializes the payload."""

from collections.abc import Callable, Coroutine
from typing import Any

from fastapi import HTTPException, Request, Response
from fastapi.routing import APIRoute
from starlette.types import Message

# The combined save can contain a 35 MB ZIP and 16 MiB KML as Base64, plus its edit data.
HIKE_PATCH_BYTES = 72_000_000
HIKE_IMPORT_BYTES = 100_000_000


class UploadBoundRoute(APIRoute):
    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handle = super().get_route_handler()
        if self.path.startswith("/api/hike-imports"):
            limit = HIKE_IMPORT_BYTES
        elif self.path == "/api/hikes/{hike_id}" and self.methods and "PATCH" in self.methods:
            limit = HIKE_PATCH_BYTES
        else:
            return handle

        def reject(size: int) -> None:
            if size > limit:
                raise HTTPException(
                    413, f"The upload is {size:,} bytes. The limit is {limit:,} bytes."
                )

        async def bounded(request: Request) -> Response:
            declared = request.headers.get("content-length", "")
            if declared.isascii() and declared.isdecimal():
                try:
                    reject(int(declared))
                except ValueError as exc:
                    raise HTTPException(400, "Invalid request length.") from exc
            size = 0

            async def receive() -> Message:
                nonlocal size
                message = await request.receive()
                if message["type"] == "http.request":
                    size += len(message.get("body", b""))
                    reject(size)

                return message

            return await handle(Request(request.scope, receive))

        return bounded
