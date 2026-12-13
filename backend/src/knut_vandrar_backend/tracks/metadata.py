"""Interpret source metadata and format labels from oriented endpoints."""

import re
from collections.abc import Mapping
from typing import Any

_DIRECTION_SUFFIX = re.compile(
    r"\s*(?:(?:[←→↔↑↓]+)|"
    r"\((?:NOBO|SOBO|northbound|southbound|"
    r"[0-9][0-9A-Za-z:]*\s*[←→↔]\s*[0-9][0-9A-Za-z:]*)\))\s*$",
    re.I,
)
_STAGE_SUFFIX = re.compile(r"\s+([0-9]{1,6}(?:[A-Za-z]|:[0-9]{1,4}[A-Za-z]?)?)$")


def template_title(title: str) -> str:
    title = re.sub(r"^\d+\s+routes?\s+", "", " ".join(title.split()), flags=re.I)

    return _DIRECTION_SUFFIX.sub("", title).strip()[:300]


def official_stage_identifier(title: str) -> str | None:
    clean = template_title(title)
    match = _STAGE_SUFFIX.search(clean)
    if not match:
        return None

    prefix = clean[: match.start()].strip()
    if not any(char.isalpha() for char in prefix) or re.search(r"[0-9]\s*[-–—/&,]\s*$", prefix):
        return None
    if re.search(r"\b(?:and|och|to|till)\s*$", prefix, re.I) or re.search(r"\d\s*$", prefix):
        return None

    return match[1]


def stage_label(number: str | None, start: str | None, end: str | None) -> str | None:
    endpoints = " → ".join(value for value in (start, end) if value)

    return " · ".join(value for value in (number, endpoints) if value) or None


def migrate_stage_metadata(
    details: Mapping[str, Any], overrides: Mapping[str, Any]
) -> tuple[dict[str, Any], dict[str, Any], str | None, str | None]:
    fields = {**details, **overrides}
    old_title = fields.get("name")
    if not isinstance(old_title, str):
        old_title = None

    inferred = None
    if not fields.get("stage") and old_title is not None:
        inferred = official_stage_identifier(old_title)

    source = {key: value for key, value in details.items() if key != "name"}
    editorial = {key: value for key, value in overrides.items() if key != "name"}
    if inferred:
        if "stage" in editorial:
            editorial["stage"] = inferred
        else:
            source["stage"] = inferred

    source.setdefault("route_name", None)

    return source, editorial, inferred, old_title
