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
from knut_vandrar_backend.tracking.credentials import protect_revision
from knut_vandrar_backend.tracking.garmin import MapShareFormatError, fetch_fixes

FailureStatus = Literal["authentication_failed", "feed_failed"]
ConnectionStatus = Literal["connected", "empty", "authentication_failed", "feed_failed"]
FEED_ERRORS = (OSError, ValueError, ParseError, client.HTTPException)
FIELD_TEST_VALIDITY = timedelta(hours=1)


class MapShareConnection(BaseModel):
    status: ConnectionStatus
    tested_at: datetime
    detail: str | None = None


class FieldTest(BaseModel):
    result: MapShareConnection | None = None
    valid_until: datetime | None = None


def _connection_digest(password: str) -> str:
    config = json.dumps([settings.garmin_feed_url, password]).encode()

    return hashlib.sha256(config).hexdigest()


def _public_revision(digest: str, password: str) -> str:
    """Protect any revision derived from a password before exposing it as a token."""
    if password:
        return protect_revision(digest)

    return digest


def connection_revision(password: str) -> str:
    digest = _connection_digest(password)

    return _public_revision(digest, password)


def poll_target(password: str, trigger: str) -> str:
    digest = hashlib.sha256(f"{_connection_digest(password)}:{trigger}".encode()).hexdigest()

    return _public_revision(digest, password)


AUTH_FAILURES = {
    code: f"Garmin rejected the MapShare credentials (HTTP {code})." for code in (401, 403)
}
HTTP_FAILURES = {
    code.value: f"Garmin returned HTTP {code.value} {code.phrase}." for code in HTTPStatus
}
BAD_FEED = "Garmin returned unreadable MapShare KML."
INVALID_RESPONSE = "Garmin returned an incomplete or invalid HTTP response."
TIMED_OUT = "The MapShare request timed out."
UNREACHABLE = "Could not reach MapShare."
UNREADABLE = "Could not read the MapShare feed."
FEED_DIAGNOSTICS = frozenset(
    {
        *AUTH_FAILURES.values(),
        *HTTP_FAILURES.values(),
        BAD_FEED,
        INVALID_RESPONSE,
        TIMED_OUT,
        UNREACHABLE,
        UNREADABLE,
        "The MapShare feed timed out.",
    }
)


def feed_error(error: Exception) -> tuple[FailureStatus, str]:
    if isinstance(error, HTTPError):
        if error.code in AUTH_FAILURES:
            return "authentication_failed", AUTH_FAILURES[error.code]

        return "feed_failed", HTTP_FAILURES.get(error.code, INVALID_RESPONSE)
    if isinstance(error, MapShareFormatError):
        return "feed_failed", str(error)
    if isinstance(error, (ValueError, ParseError)):
        return "feed_failed", BAD_FEED
    if isinstance(error, client.HTTPException):
        return "feed_failed", INVALID_RESPONSE

    if isinstance(error, URLError):
        cause = error.reason
    else:
        cause = error
    if isinstance(cause, TimeoutError):
        return "feed_failed", TIMED_OUT
    if isinstance(cause, OSError):
        return "feed_failed", UNREACHABLE

    return "feed_failed", UNREADABLE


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

    outcome: Literal["connected", "empty"] = "empty"
    if any(point.data.get("valid") for point in points):
        outcome = "connected"

    return MapShareConnection(
        status=outcome,
        tested_at=datetime.now(UTC),
    )


def require_connection(password: str) -> MapShareConnection:
    result = verify_connection(password)
    if result.status not in {"connected", "empty"}:
        raise HTTPException(409, result.detail)

    return result


def remember_verification(
    config: GarminSettings, result: MapShareConnection, *, field_test: bool = False
) -> None:
    evidence = (config.verification or {}).get("field_test")
    if field_test:
        evidence = {
            "revision": field_test_revision(config),
            "result": result.model_dump(mode="json"),
        }

    config.verification = {
        "revision": connection_revision(config.password),
        "result": result.model_dump(mode="json"),
        "field_test": evidence,
    }


def field_test_revision(config: GarminSettings | None) -> str:
    password = ""
    interval = None
    if config:
        password = config.password
        interval = config.tracking_interval_minutes

    inputs = [
        _connection_digest(password),
        interval,
        settings.garmin_poll_seconds,
    ]
    digest = hashlib.sha256(json.dumps(inputs).encode()).hexdigest()

    return _public_revision(digest, password)


def saved_field_test(config: GarminSettings | None) -> FieldTest:
    if not config:
        return FieldTest()

    evidence = (config.verification or {}).get("field_test")
    if not evidence or evidence["revision"] != field_test_revision(config):
        return FieldTest()

    result = MapShareConnection.model_validate(evidence["result"])
    valid_until = None
    if result.status in {"connected", "empty"}:
        valid_until = result.tested_at + FIELD_TEST_VALIDITY

    return FieldTest(result=result, valid_until=valid_until)


def require_field_test(config: GarminSettings | None, revision: str | None = None) -> None:
    if revision is not None and revision != field_test_revision(config):
        raise HTTPException(409, "The saved Garmin settings changed. Run the field test again.")

    valid_until = saved_field_test(config).valid_until
    if valid_until is None or valid_until <= datetime.now(UTC):
        raise HTTPException(409, "Run a successful field test before continuing.")


def saved_verification(config: GarminSettings | None, revision: str) -> MapShareConnection | None:
    if config and config.verification and config.verification.get("revision") == revision:
        return MapShareConnection.model_validate(config.verification["result"])

    return None
