"""Registry and priority rules for editor wands."""

from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from knut_vandrar_backend.models.enums import HikeStatus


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
    "stage_status": Group(("status",), DATES),
    "stage_completion": Group(("completion_date", "completion_at"), DATES),
}

HIKE_GROUPS = tuple(GROUPS)[:11]
STAGE_GROUPS = ("stage_status", "stage_completion")


def json_value(value: Any) -> Any:
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, date):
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


def retained_stage_results(hike: Any) -> dict[str, Any]:
    return dict((hike.automation or {}).get("retained_stage_results", {}))


def set_retained_stage_results(hike: Any, retained: dict[str, Any]) -> None:
    automation = dict(hike.automation or {})
    if retained:
        automation["retained_stage_results"] = retained
    else:
        automation.pop("retained_stage_results", None)
    if automation != (hike.automation or {}):
        hike.automation = automation


def source_priority(owner: Any, name: str) -> tuple[str, ...]:
    if name == "end_coordinates" and owner.status == HikeStatus.ABORTED:
        return ("planned",)

    return GROUPS[name].sources


def reconcile_group(
    owner: Any,
    name: str,
    candidates: dict[str, tuple[Any, ...]],
    *,
    alternatives: dict[str, tuple[Any, ...]] | None = None,
) -> None:
    group = GROUPS[name]
    automation = dict(owner.automation or {})
    enabled = not protected(owner, name)
    priority = source_priority(owner, name)
    selected = next((source for source in priority if source in candidates), None)
    if enabled and selected is not None:
        for field, value in zip(group.fields, candidates[selected], strict=True):
            setattr(owner, field, value)

    if alternatives is None:
        available = candidates
    else:
        available = alternatives

    source_used = selected
    if not enabled:
        source_used = "manual"

    automation[name] = {
        "enabled": enabled,
        "source": source_used,
        "alternatives": {
            source: json_value(available[source]) for source in priority if source in available
        },
    }
    owner.automation = automation


def view_groups(owner: Any, names: tuple[str, ...]) -> dict[str, dict[str, Any]]:
    current = owner.automation or {}
    attempted = current.get("conflict", {}).get("candidates", {})
    groups = {}
    for name in names:
        saved = current.get(name, {})
        claimed = saved.get("source")
        priority = source_priority(owner, name)
        alternatives = attempted.get(name, saved).get("alternatives", {})
        if claimed not in (*priority, "manual"):
            claimed = None

        groups[name] = {
            "fields": list(GROUPS[name].fields),
            "potential_sources": list(priority),
            "enabled": not protected(owner, name),
            "source": claimed,
            "alternatives": {
                source: alternatives[source] for source in priority if source in alternatives
            },
        }

    return groups


def apply_choice(owner: Any, group: str, enabled: bool | None, source: str | None) -> None:
    if (enabled is None) == (source is None):
        raise ValueError("Choose either an automation setting or one source value.")
    if enabled is not None:
        if enabled:
            enable(owner, group)
        else:
            protect(owner, group)

        return

    alternatives = view_groups(owner, (group,))[group]["alternatives"]
    if source not in alternatives:
        raise ValueError("This source value is no longer available.")

    for field, stored in zip(GROUPS[group].fields, alternatives[source], strict=True):
        value = stored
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
