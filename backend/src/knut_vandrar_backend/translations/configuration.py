"""Field policies and immutable snapshots of effective request configuration."""

import hashlib
import json
from typing import Any, Literal, cast

from sqlalchemy.orm import Session

from knut_vandrar_backend.models.translation import TranslationConfiguration, TranslationFieldPolicy
from knut_vandrar_backend.translations.fields import TargetLocale, TextField

MissingPolicy = Literal["required", "fallback", "optional"]


def policy_for(db: Session, field: TextField, *, lock: bool = False) -> TranslationFieldPolicy:
    policy = db.get(
        TranslationFieldPolicy,
        field.key,
        with_for_update={"read": True} if lock else None,
        populate_existing=lock,
    )
    if policy is None:
        raise LookupError(f"Translation policy is missing for {field.key}")
    return policy


def request_configuration(
    configuration: TranslationConfiguration, locale: TargetLocale
) -> dict[str, Any]:
    subset = configuration.swedish if locale == "sv" else configuration.czech
    return {
        "model": configuration.model,
        "reasoning_effort": configuration.reasoning_effort,
        "instructions": configuration.instructions,
        "target_instructions": subset["instructions"],
        "glossary": subset["glossary"],
    }


def configuration_fingerprint(snapshot: dict[str, Any]) -> str:
    return hashlib.sha256(
        json.dumps(snapshot, ensure_ascii=False, sort_keys=True).encode()
    ).hexdigest()


def missing_policy(policy: TranslationFieldPolicy) -> MissingPolicy:
    return cast(MissingPolicy, policy.missing)
