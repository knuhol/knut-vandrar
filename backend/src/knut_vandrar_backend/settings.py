"""Validated, centralized backend settings."""

import os
import re
from dataclasses import dataclass, field
from pathlib import Path

from cryptography.fernet import Fernet
from pydantic import SecretStr
from sqlalchemy.engine import URL, make_url


def _required(name: str) -> str:
    value = os.getenv(name, "")
    if value == "":
        raise RuntimeError(f"Required configuration variable {name} is not set")

    return value


def _port(name: str) -> int:
    try:
        value = int(_required(name))
    except ValueError as exc:
        raise RuntimeError(f"Configuration variable {name} must be an integer port") from exc
    if not 1 <= value <= 65535:
        raise RuntimeError(f"Configuration variable {name} must be between 1 and 65535")

    return value


def _openai_timeout() -> int:
    name = "OPENAI_REQUEST_TIMEOUT_SECONDS"
    try:
        value = int(os.getenv(name, "600"))
    except ValueError as exc:
        raise RuntimeError(f"{name} must be a positive integer") from exc
    if value <= 0:
        raise RuntimeError(f"{name} must be a positive integer")

    return value


def _write_token() -> SecretStr | None:
    value = os.getenv("API_WRITE_TOKEN", "").strip()
    if not value:
        return None
    if re.fullmatch(r"[A-Za-z0-9_-]{43,128}", value) is None:
        raise RuntimeError(
            "API_WRITE_TOKEN must be a randomly generated URL-safe token of 43–128 characters"
        )

    return SecretStr(value)


def _garmin_encryption_key() -> SecretStr | None:
    name = "GARMIN_MAPSHARE_ENCRYPTION_KEY"
    value = os.getenv(name, "").strip()
    if not value:
        return None
    if re.fullmatch(r"[A-Za-z0-9_-]{43}=", value) is None:
        raise RuntimeError(f"{name} must be a Fernet key")
    try:
        Fernet(value)
    except ValueError:
        raise RuntimeError(f"{name} must be a Fernet key") from None

    return SecretStr(value)


def _database_url() -> URL:
    """Use the local URL on the host; derive the service URL in Compose."""
    database_url = os.getenv("DATABASE_URL", "").strip()
    if database_url:
        url = make_url(database_url)
        if not url.drivername.startswith("postgresql") or not url.host or not url.database:
            raise RuntimeError("DATABASE_URL must be a PostgreSQL connection URL")
        if url.drivername == "postgresql":
            url = url.set(drivername="postgresql+psycopg2")

        return url

    return URL.create(
        "postgresql+psycopg2",
        username=_required("POSTGRES_USER"),
        password=_required("POSTGRES_PASSWORD"),
        host=_required("DATABASE_SERVICE_HOST"),
        port=_port("POSTGRES_INTERNAL_PORT"),
        database=_required("POSTGRES_DATABASE"),
    )


DEFAULT_HIKE_TIME_ZONE = "Europe/Stockholm"
GARMIN_MAPSHARE_ORIGIN = "https://share.garmin.com"


@dataclass(frozen=True)
class Settings:
    media_root: Path = field(
        default_factory=lambda: Path(os.getenv("MEDIA_ROOT", ".media")).resolve(), kw_only=True
    )
    database_url: URL
    cors_origins: tuple[str, ...]
    api_host: str
    api_port: int
    openai_api_key: str | None
    openai_request_timeout_seconds: int
    api_write_token: SecretStr | None = field(repr=False)
    editorial_binding_key: SecretStr | None = field(default=None, repr=False)
    api_access_proxy_secret: SecretStr | None = field(default=None, repr=False)
    deployment_environment: str = "prod"
    local_preview: bool = False
    garmin_mapshare_username: str | None = None
    garmin_poll_seconds: int = 120
    garmin_encryption_key: SecretStr | None = field(default=None, repr=False)
    replay_root: Path = Path(__file__).resolve().parents[2] / "dev-data"

    @property
    def garmin_mapshare_url(self) -> str | None:
        if self.garmin_mapshare_username:
            return f"{GARMIN_MAPSHARE_ORIGIN}/{self.garmin_mapshare_username}"
        return None

    @property
    def garmin_feed_url(self) -> str | None:
        if self.garmin_mapshare_username:
            return f"{GARMIN_MAPSHARE_ORIGIN}/feed/share/{self.garmin_mapshare_username}"
        return None


def load_settings() -> Settings:
    origins = tuple(
        origin.strip() for origin in _required("CORS_ORIGINS").split(",") if origin.strip()
    )
    if not origins:
        raise RuntimeError("CORS_ORIGINS must contain at least one allowed origin")
    garmin_username = os.getenv("GARMIN_MAPSHARE_USERNAME", "").strip()
    if garmin_username and not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}", garmin_username):
        raise RuntimeError("GARMIN_MAPSHARE_USERNAME must be a MapShare username, not a URL")
    garmin_poll_seconds = int(os.getenv("GARMIN_POLL_SECONDS") or "120")
    if garmin_poll_seconds < 60:
        raise RuntimeError("GARMIN_POLL_SECONDS must be at least 60")
    environment = os.getenv("DEPLOYMENT_ENVIRONMENT", "prod")

    binding = os.getenv("EDITORIAL_BINDING_KEY", "")
    proxy = os.getenv("API_ACCESS_PROXY_SECRET", "")
    if binding or proxy:
        if os.getenv("DEPLOYMENT_ENVIRONMENT") not in {"local", "dev", "prod"}:
            raise RuntimeError("Set the editorial deployment environment explicitly.")
        for value in (binding, proxy):
            if not re.fullmatch(r"[A-Za-z0-9_-]{43,128}", value):
                raise RuntimeError("Set both randomly generated editorial keys.")
        if binding == proxy or {binding, proxy}.intersection(
            {
                os.getenv("API_WRITE_TOKEN"),
                os.getenv("GARMIN_MAPSHARE_ENCRYPTION_KEY"),
                os.getenv("POSTGRES_PASSWORD"),
            }
        ):
            raise RuntimeError("Use independent editorial keys.")

    return Settings(
        database_url=_database_url(),
        cors_origins=origins,
        api_host=_required("API_HOST"),
        api_port=_port("API_PORT"),
        openai_api_key=os.getenv("OPENAI_API_KEY", "").strip() or None,
        openai_request_timeout_seconds=_openai_timeout(),
        api_write_token=_write_token(),
        editorial_binding_key=SecretStr(binding),
        api_access_proxy_secret=SecretStr(proxy),
        deployment_environment=environment,
        local_preview=environment == "local" and os.getenv("KV_PREVIEW") == "1",
        garmin_mapshare_username=garmin_username or None,
        garmin_poll_seconds=garmin_poll_seconds,
        garmin_encryption_key=_garmin_encryption_key(),
    )


settings = load_settings()
