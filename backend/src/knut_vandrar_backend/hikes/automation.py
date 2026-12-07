"""Registry and priority rules for editor wands."""

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID


@dataclass(frozen=True)
class Group:
    fields: tuple[str, ...]
    sources: tuple[str, ...]


DATES = ("recorded", "live", "mapshare")
COORDINATES = ("recorded", "planned", "live", "mapshare")
METRICS = ("recorded", "planned", "live", "mapshare")


GROUPS = {
    "actual_start": Group(("actual_start_at",), DATES),
    "actual_end": Group(("actual_end_at",), DATES),
    "distance": Group(("distance_km",), METRICS),
    "ascent": Group(("ascent_m",), METRICS),
    "start_name": Group(("start_point",), ("planned", "reverse_geocoding")),
    "end_name": Group(("end_point",), ("planned", "reverse_geocoding")),
    "start_coordinates": Group(("start_latitude", "start_longitude"), COORDINATES),
    "end_coordinates": Group(("end_latitude", "end_longitude"), COORDINATES),
    "stopping_stage": Group(("stop_stage",), ("first_pending", "coordinate_match")),
    "stopping_coordinates": Group(("stop_latitude", "stop_longitude"), DATES),
    "overnight_register": Group(("stays",), DATES),
    "accommodation": Group(("accommodation_type", "name"), ("osm", "tent")),
    "overnight_coordinates": Group(("latitude", "longitude"), DATES),
    "overnight_dates": Group(("overnight_dates",), DATES),
    "arrival": Group(("arrival_at",), DATES),
    "departure": Group(("departure_at",), DATES),
    "stage_result": Group(
        ("status", "completion_date", "completion_at"), (*DATES, "completed_hike")
    ),
}

HIKE_GROUPS = tuple(GROUPS)[:11]


def json_value(value: Any) -> Any:
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, tuple | list):
        return [json_value(member) for member in value]
    return value


def protected(owner: Any, group: str) -> bool:
    return not (owner.automation or {}).get(group, {}).get("enabled", True)


def protect(owner: Any, group: str) -> None:
    automation = dict(owner.automation or {})
    automation[group] = {**automation.get(group, {}), "enabled": False, "source": "manual"}
    owner.automation = automation


def enable(owner: Any, group: str) -> None:
    automation = dict(owner.automation or {})
    automation[group] = {**automation.get(group, {}), "enabled": True}
    owner.automation = automation


def reconcile_group(owner: Any, name: str, candidates: dict[str, tuple[Any, ...]]) -> None:
    group = GROUPS[name]
    automation = dict(owner.automation or {})
    enabled = not protected(owner, name)
    available = {source: candidates[source] for source in group.sources if source in candidates}
    selected = next(iter(available), None)
    if enabled and selected is not None:
        for field, value in zip(group.fields, available[selected], strict=True):
            setattr(owner, field, value)
    automation[name] = {
        "enabled": enabled,
        "source": selected if enabled else "manual",
        "alternatives": {source: json_value(values) for source, values in available.items()},
    }
    owner.automation = automation


def view_groups(owner: Any, names: tuple[str, ...]) -> dict[str, dict[str, Any]]:
    current = owner.automation or {}
    attempted = current.get("conflict", {}).get("candidates", {})
    return {
        name: {
            "fields": list(GROUPS[name].fields),
            "potential_sources": list(GROUPS[name].sources),
            "enabled": not protected(owner, name),
            "source": None,
            **current.get(name, {}),
            "alternatives": attempted.get(name, current.get(name, {})).get("alternatives", {}),
        }
        for name in names
    }


def apply_choice(owner: Any, group: str, enabled: bool | None, source: str | None) -> None:
    if (enabled is None) == (source is None):
        raise ValueError("Choose either an automation setting or one source value.")
    if enabled is not None:
        (enable if enabled else protect)(owner, group)
        return
    alternatives = view_groups(owner, (group,))[group]["alternatives"]
    if source not in alternatives:
        raise ValueError("This source value is no longer available.")
    for field, value in zip(GROUPS[group].fields, alternatives[source], strict=True):
        if field.endswith("_at") and value is not None:
            value = datetime.fromisoformat(value)
        elif field == "stop_stage" and value is not None:
            value = UUID(value)
        elif (
            field.endswith(("_latitude", "_longitude")) or field == "distance_km"
        ) and value is not None:
            value = Decimal(str(value))
        setattr(owner, field, value)
    protect(owner, group)
