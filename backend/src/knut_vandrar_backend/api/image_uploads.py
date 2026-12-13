"""HTTP request limits, image validation responses and conditional delivery."""

from collections.abc import Callable
from typing import Annotated, Any

from fastapi import Depends, HTTPException, Request, Response, status

from knut_vandrar_backend.media.encoding import MAX_PHOTO_BYTES, ImageEncodingError, ImageTooLarge

MAX_IMAGE_BYTES = 5 * 1024 * 1024


def image_upload_error(error: ImageEncodingError) -> HTTPException:
    if isinstance(error, ImageTooLarge):
        return HTTPException(413, str(error))

    return HTTPException(415, str(error))


async def read_image_body(request: Request, max_bytes: int = MAX_IMAGE_BYTES) -> bytes:
    """Read an image request body while enforcing the size limit during streaming."""
    content_length = request.headers.get("content-length")
    if content_length is not None:
        try:
            declared_size = int(content_length)
        except ValueError as error:
            raise HTTPException(status_code=400, detail="Invalid Content-Length") from error
        if declared_size > max_bytes:
            raise HTTPException(
                status_code=413, detail=f"Image must be {max_bytes} bytes or smaller"
            )

    chunks: list[bytes] = []
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > max_bytes:
            raise HTTPException(
                status_code=413, detail=f"Image must be {max_bytes} bytes or smaller"
            )

        chunks.append(chunk)

    return b"".join(chunks)


async def read_small_image_body(request: Request) -> bytes:
    return await read_image_body(request)


async def read_photo_body(request: Request) -> bytes:
    return await read_image_body(request, MAX_PHOTO_BYTES)


ImageBody = Annotated[bytes, Depends(read_small_image_body)]
PhotoBody = Annotated[bytes, Depends(read_photo_body)]
IMAGE_RESPONSES: dict[int | str, dict[str, Any]] = {
    200: {
        "description": "Image bytes",
        "content": {
            media_type: {}
            for media_type in (
                "image/png",
                "image/jpeg",
                "image/gif",
                "image/webp",
                "image/avif",
                "image/svg+xml",
            )
        },
    }
}


def image_response(
    content: bytes | Callable[[], bytes],
    content_type: str,
    sha256: str,
    request: Request,
    *,
    immutable: bool = False,
) -> Response:
    """Serve an image with cache headers and protections for SVG documents."""
    etag = f'"{sha256}"'
    cache_control = "public, max-age=0, must-revalidate"
    if immutable:
        cache_control = "public, max-age=31536000, immutable"

    headers = {
        "ETag": etag,
        "Cache-Control": cache_control,
        "X-Content-Type-Options": "nosniff",
    }
    if content_type == "image/svg+xml":
        headers["Content-Security-Policy"] = (
            "default-src 'none'; style-src 'unsafe-inline'; sandbox"
        )
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers=headers)

    if callable(content):
        content = content()

    return Response(
        content=content,
        media_type=content_type,
        headers=headers,
    )
