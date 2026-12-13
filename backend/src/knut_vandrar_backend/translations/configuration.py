"""Field policies and immutable snapshots of effective request configuration."""

import hashlib
import json
from typing import Any

from sqlalchemy.orm import Session

from knut_vandrar_backend.models.translation import TranslationConfiguration, TranslationFieldPolicy
from knut_vandrar_backend.translations.fields import FIELDS, MissingPolicy, TargetLocale, TextField


def policy_for(db: Session, field: TextField, *, lock: bool = False) -> TranslationFieldPolicy:
    lock_options = None
    if lock:
        lock_options = {"read": True}

    policy = db.get(
        TranslationFieldPolicy,
        field.key,
        with_for_update=lock_options,
        populate_existing=lock,
    )
    if policy is None:
        raise LookupError(f"Translation policy is missing for {field.key}")

    return policy


def request_configuration(
    configuration: TranslationConfiguration, locale: TargetLocale
) -> dict[str, Any]:
    if locale == "sv":
        subset = configuration.swedish
    else:
        subset = configuration.czech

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
    return FIELDS[policy.field_type].missing(policy.missing)
