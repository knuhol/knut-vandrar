"""Fail-closed authentication for every non-read API operation."""

from secrets import compare_digest
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from knut_vandrar_backend.settings import settings

READ_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
bearer = HTTPBearer(auto_error=False, scheme_name="AdminBearer")


def require_write_auth(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> None:
    if request.method in READ_METHODS:
        return
    require_admin_auth(credentials)


def require_admin_auth(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> None:
    """Protect explicitly private reads as well as writes."""
    token = settings.api_write_token
    if token is None:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "API write access is not configured",
        )
    if not authenticated_admin(credentials):
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED,
            "Valid Bearer authentication is required",
            headers={"WWW-Authenticate": "Bearer"},
        )


def authenticated_admin(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> bool:
    token = settings.api_write_token
    return bool(
        credentials
        and token
        and compare_digest(
            credentials.credentials.encode("utf-8"), token.get_secret_value().encode("utf-8")
        )
    )


AdminViewer = Annotated[bool, Depends(authenticated_admin)]
