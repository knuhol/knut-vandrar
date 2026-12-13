"""OpenAI project availability and the capabilities required by field translation."""

import json
from collections.abc import Mapping
from datetime import UTC, date, datetime
from functools import lru_cache
from http.client import HTTPException
from time import monotonic
from typing import Literal
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from pydantic import BaseModel

from knut_vandrar_backend.settings import settings

# Vetted Responses models with strict structured output. Efforts come from the
# model cards and reasoning guide. https://developers.openai.com/api/docs/models/all
STANDARD = ("low", "medium", "high")
EXTENDED = (*STANDARD, "xhigh", "max")
MODEL_EFFORTS = {
    **dict.fromkeys(("gpt-6.2-astra", "gpt-6.2-sol", "gpt-6-astra", "gpt-6.1-sol"), EXTENDED),
    **dict.fromkeys(
        (
            "gpt-6.1-terra",
            "gpt-6-luna",
            "gpt-6-sol",
            "gpt-5.6-sol",
            "gpt-5.6-terra",
            "gpt-5.6-luna",
        ),
        ("none", *EXTENDED),
    ),
    **dict.fromkeys(
        ("gpt-5.5", "gpt-5.4", "gpt-5.4-mini", "gpt-5.2"), ("none", *STANDARD, "xhigh")
    ),
    **dict.fromkeys(("gpt-5", "gpt-5-mini", "gpt-5-nano"), ("minimal", *STANDARD)),
    "o3": STANDARD,
}

# Published dates also cover saved models the provider no longer lists or omits metadata for.
# https://developers.openai.com/api/docs/deprecations
PUBLISHED_SHUTDOWNS = {
    **dict.fromkeys(
        (
            "gpt-5",
            "gpt-5-2025-08-07",
            "gpt-5-mini",
            "gpt-5-mini-2025-08-07",
            "gpt-5-nano",
            "gpt-5-nano-2025-08-07",
            "gpt-5-pro",
            "gpt-5-pro-2025-10-06",
            "o3",
            "o3-2025-04-16",
            "o3-pro",
            "o3-pro-2025-06-10",
        ),
        date(2026, 12, 11),
    ),
    **dict.fromkeys(
        (
            "gpt-4o",
            "gpt-4o-2024-08-06",
            "gpt-4o-2024-11-20",
            "gpt-4o-mini",
            "gpt-4o-mini-2024-07-18",
            "gpt-4.1",
            "gpt-4.1-2025-04-14",
            "gpt-4.1-mini",
            "gpt-4.1-mini-2025-04-14",
        ),
        date(2027, 1, 14),
    ),
    **dict.fromkeys(("gpt-4", "gpt-3.5-turbo"), date(2026, 10, 23)),
}

CatalogError = Literal["missing_key", "authentication", "provider"]


class ModelListError(RuntimeError):
    def __init__(self, code: CatalogError):
        super().__init__(code)
        self.code = code


class TranslationModel(BaseModel):
    id: str
    compatible: bool
    available: bool | None
    shutdown_date: date | None
    reasoning_efforts: tuple[str, ...]

    @property
    def selectable(self) -> bool:
        return self.compatible and self.available is True and self.shutdown_date is None


def model_family(model: str) -> str:
    base, separator, snapshot = model.rpartition("-20")
    if separator:
        try:
            date.fromisoformat("20" + snapshot)

            return base
        except ValueError:
            pass

    return model


@lru_cache(maxsize=1)
def list_openai_models(api_key: str, cache_minute: int) -> dict[str, date | None]:
    request = Request(
        "https://api.openai.com/v1/models", headers={"Authorization": f"Bearer {api_key}"}
    )
    try:
        with urlopen(request, timeout=min(settings.openai_request_timeout_seconds, 10)) as response:
            data = json.load(response)["data"]
        if not isinstance(data, list):
            raise ValueError("Invalid model list")

        inventory = {}
        for model in data:
            shutdown = None
            if model.get("shutdown_date"):
                shutdown = date.fromisoformat(model["shutdown_date"])

            inventory[model["id"]] = shutdown

        return inventory
    except HTTPError as exc:
        if exc.code in (401, 403):
            raise ModelListError("authentication") from exc

        raise ModelListError("provider") from exc
    except (OSError, HTTPException, AttributeError, KeyError, TypeError, ValueError) as exc:
        raise ModelListError("provider") from exc


def model_inventory() -> tuple[dict[str, date | None] | None, CatalogError | None]:
    if not settings.openai_api_key:
        return None, "missing_key"

    try:
        return list_openai_models(settings.openai_api_key, int(monotonic() // 60)), None
    except ModelListError as exc:
        return None, exc.code


def model_status(model: str, inventory: Mapping[str, date | None] | None) -> TranslationModel:
    family = model_family(model)
    efforts = MODEL_EFFORTS.get(family, ())
    shutdown = (
        (inventory or {}).get(model)
        or PUBLISHED_SHUTDOWNS.get(model)
        or PUBLISHED_SHUTDOWNS.get(family)
    )

    if inventory is None:
        available = None
    else:
        available = model in inventory
    if shutdown and shutdown <= datetime.now(UTC).date():
        available = False

    return TranslationModel(
        id=model,
        compatible=bool(efforts),
        reasoning_efforts=efforts,
        available=available,
        shutdown_date=shutdown,
    )


class ModelCapabilityError(ValueError):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


def require_model(
    model: str,
    inventory: Mapping[str, date | None] | None,
    effort: str | None = None,
    *,
    configuring: bool = False,
) -> None:
    status = model_status(model, inventory)
    if status.available is None:
        raise ModelCapabilityError(
            503, "OpenAI model availability could not be verified. Try again."
        )
    if not status.compatible or not status.available:
        raise ModelCapabilityError(
            409, "This model is unavailable for translation. Select a supported model."
        )
    if configuring and status.shutdown_date:
        raise ModelCapabilityError(422, "This model is deprecated. Select a supported replacement.")
    if effort is not None and effort not in status.reasoning_efforts:
        raise ModelCapabilityError(
            422, f"{model} does not support reasoning effort '{effort}'. Correct the configuration."
        )
