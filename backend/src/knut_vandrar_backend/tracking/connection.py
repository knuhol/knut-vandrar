"""Read and classify the MapShare feed without importing tracking points."""

import hashlib
import json
from datetime import UTC, datetime, timedelta
from http import HTTPStatus, client
from typing import Literal
from urllib.error import HTTPError, URLError
from xml.etree.ElementTree import ParseError

from fastapi import HTTPException
from pydantic import BaseModel

from knut_vandrar_backend.models.tracking import GarminSettings
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking.garmin import fetch_fixes

FailureStatus = Literal["authentication_failed", "feed_failed"]
ConnectionStatus = Literal["connected", "empty", "authentication_failed", "feed_failed"]
FEED_ERRORS = (OSError, ValueError, ParseError, client.HTTPException)


class MapShareConnection(BaseModel):
    status: ConnectionStatus
    tested_at: datetime
    detail: str | None = None


def connection_revision(password: str) -> str:
    config = json.dumps([settings.garmin_feed_url, password]).encode()
    return hashlib.sha256(config).hexdigest()


def poll_target(password: str, trigger: str) -> str:
    return hashlib.sha256(f"{connection_revision(password)}:{trigger}".encode()).hexdigest()


def feed_error(error: Exception) -> tuple[FailureStatus, str]:
    if isinstance(error, HTTPError):
        if error.code in (401, 403):
            return (
                "authentication_failed",
                f"Garmin rejected the MapShare credentials (HTTP {error.code}).",
            )
        reason = HTTPStatus(error.code).phrase if error.code in HTTPStatus else ""
        return "feed_failed", f"Garmin returned HTTP {error.code} {reason}".rstrip() + "."
    if isinstance(error, (ParseError, UnicodeError)):
        return "feed_failed", "Garmin returned unreadable MapShare KML."
    if isinstance(error, client.HTTPException):
        return "feed_failed", "Garmin returned an incomplete or invalid HTTP response."
    if isinstance(error, ValueError):
        return "feed_failed", str(error)[:256]
    cause = error.reason if isinstance(error, URLError) else error
    if isinstance(cause, TimeoutError):
        return "feed_failed", "The MapShare request timed out."
    if isinstance(cause, OSError) and cause.strerror:
        return "feed_failed", f"Could not reach MapShare. {cause.strerror}"[:256]
    return "feed_failed", "Could not read the MapShare feed."


def verify_connection(password: str) -> MapShareConnection:
    feed_url = settings.garmin_feed_url
    now = datetime.now(UTC)
    if not feed_url:
        return MapShareConnection(
            status="feed_failed",
            tested_at=now,
            detail="Configure the Garmin MapShare account on the server.",
        )
    if not password.strip():
        return MapShareConnection(
            status="authentication_failed",
            tested_at=now,
            detail="Save the MapShare password before connecting.",
        )
    try:
        points = fetch_fixes(feed_url, password, now - timedelta(days=1), now)
    except FEED_ERRORS as error:
        status, detail = feed_error(error)
        return MapShareConnection(status=status, tested_at=datetime.now(UTC), detail=detail)
    return MapShareConnection(
        status="connected" if any(point.data.get("valid") for point in points) else "empty",
        tested_at=datetime.now(UTC),
    )


def require_connection(password: str) -> MapShareConnection:
    result = verify_connection(password)
    if result.status not in {"connected", "empty"}:
        raise HTTPException(409, result.detail)
    return result


def remember_verification(config: GarminSettings, result: MapShareConnection) -> None:
    config.verification = {
        "revision": connection_revision(config.password),
        "result": result.model_dump(mode="json"),
    }


def saved_verification(config: GarminSettings | None, revision: str) -> MapShareConnection | None:
    if config and config.verification and config.verification.get("revision") == revision:
        return MapShareConnection.model_validate(config.verification["result"])
    return None
