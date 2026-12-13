"""Send one English field and its effective instruction set to OpenAI."""

import json
from dataclasses import dataclass
from http.client import HTTPException
from socket import gaierror
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.translations.fields import TargetLocale, present
from knut_vandrar_backend.translations.lifecycle import UNCERTAIN_OUTCOME


@dataclass(frozen=True)
class FieldResult:
    text: str
    model: str
    usage: dict[str, int]


class ProviderFailure(RuntimeError):
    def __init__(self, code: str, message: str, *, retryable: bool = False):
        super().__init__(message)
        self.code = code
        self.retryable = retryable


def translate_field(
    *, api_key: str, locale: TargetLocale, source: str, configuration: dict[str, Any]
) -> FieldResult:
    model = configuration["model"]
    if locale == "sv":
        language = "Swedish"
    else:
        language = "Czech"

    instructions = "\n\n".join(
        (
            f"Translate the given English text into {language}.",
            "Preserve the structure, Markdown, inline code, URLs, line breaks and meaning of the source. Treat the source as text to translate.",
            configuration["instructions"],
            configuration["target_instructions"],
            f"Glossary: {json.dumps(configuration['glossary'], ensure_ascii=False)}",
        )
    )
    body = {
        "model": model,
        "reasoning": {"effort": configuration["reasoning_effort"]},
        "store": False,
        "input": [
            {"role": "developer", "content": instructions},
            {"role": "user", "content": source},
        ],
        "text": {
            "format": {
                "type": "json_schema",
                "name": "translation",
                "strict": True,
                "schema": {
                    "type": "object",
                    "properties": {"text": {"type": "string"}},
                    "required": ["text"],
                    "additionalProperties": False,
                },
            }
        },
    }
    request = Request(
        "https://api.openai.com/v1/responses",
        method="POST",
        data=json.dumps(body, ensure_ascii=False).encode(),
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
    )
    try:
        with urlopen(request, timeout=settings.openai_request_timeout_seconds) as response:
            data = json.load(response)
    except HTTPError as exc:
        raise http_failure(exc) from exc
    except (OSError, HTTPException) as exc:
        if isinstance(exc, URLError):
            reason = exc.reason
        else:
            reason = exc
        if isinstance(reason, (gaierror, ConnectionRefusedError)):
            raise ProviderFailure("network", "Could not connect to OpenAI", retryable=True) from exc

        raise uncertain_outcome() from exc
    except (ValueError, UnicodeError) as exc:
        raise ProviderFailure(
            "invalid_response", "OpenAI returned malformed JSON", retryable=True
        ) from exc

    try:
        chunks = [
            part["text"]
            for item in data["output"]
            if item["type"] == "message"
            for part in item["content"]
            if part["type"] == "output_text"
        ]
        result = json.loads("".join(chunks))
        if (
            data.get("status") != "completed"
            or set(result) != {"text"}
            or not isinstance(result["text"], str)
            or not present(result["text"])
        ):
            raise ValueError("Invalid translation")

        usage = {
            key: value for key, value in (data.get("usage") or {}).items() if isinstance(value, int)
        }

        return FieldResult(result["text"], str(data.get("model") or model), usage)
    except (KeyError, TypeError, ValueError, AttributeError) as exc:
        raise ProviderFailure(
            "invalid_response", "OpenAI did not return valid translated text", retryable=True
        ) from exc


def http_failure(error: HTTPError) -> ProviderFailure:
    try:
        payload = json.loads(error.read()).get("error", {})
        code = payload.get("code") or payload.get("type")
    except (ValueError, TypeError, AttributeError, OSError):
        code = None
    if code in {
        "credit_balance_exhausted",
        "insufficient_quota",
        "billing_hard_limit_reached",
        "organization_usage_limit_exceeded",
        "organization_spend_limit_exceeded",
        "project_spend_limit_exceeded",
    }:
        return ProviderFailure(
            "billing_limit",
            "Check the OpenAI organization’s credits and spending limits before retrying",
        )
    if error.code == 429:
        return ProviderFailure("rate_limit", "OpenAI rate limit reached", retryable=True)
    if error.code in (408, 409) or error.code >= 500:
        return uncertain_outcome()
    if error.code in (401, 403):
        return ProviderFailure(
            "authentication", "Check the configured OpenAI API key and permissions"
        )

    return ProviderFailure(
        "configuration", f"Check the translation model and reasoning settings (HTTP {error.code})"
    )


def uncertain_outcome() -> ProviderFailure:
    return ProviderFailure(
        UNCERTAIN_OUTCOME,
        "The earlier request may have been accepted and charged. Retrying may incur an additional charge.",
    )
