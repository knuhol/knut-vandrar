"""Location filter and seasonal selection rules, independent of map interactions."""

from collections.abc import Sequence
from statistics import mean
from uuid import UUID

from knut_vandrar_backend.api.schemas.destination import (
    Destination,
    FailedCriterion,
    LocationFilters,
    Season,
)
from knut_vandrar_backend.locations.classification import Waymarking
from knut_vandrar_backend.models.enums import InformationStatus, LocationKind

SEASONS: dict[Season, tuple[int, ...]] = {
    "winter": (12, 1, 2),
    "spring": (3, 4, 5),
    "summer": (6, 7, 8),
    "autumn": (9, 10, 11),
}
RATINGS = ("public_transport", "facilities", "maintenance", "resupplies")


def failures(item: Destination, criteria: LocationFilters) -> list[FailedCriterion]:
    location = item.location
    failed = []
    if criteria.country and not set(location.country_codes).intersection(
        country.upper() for country in criteria.country
    ):
        failed.append(FailedCriterion(criterion="country", reason="not_selected"))
    if criteria.kind and location.kind not in criteria.kind:
        failed.append(FailedCriterion(criterion="kind", reason="not_selected"))
    for name in ("terrain", "waymarking"):
        allowed = getattr(criteria, name)
        value = getattr(item, name)
        if not allowed or (name == "waymarking" and set(allowed) == set(Waymarking)):
            continue
        if value is None:
            failed.append(FailedCriterion.model_validate(dict(criterion=name, reason="unknown")))
        elif value not in allowed:
            failed.append(
                FailedCriterion.model_validate(dict(criterion=name, reason="not_selected"))
            )
    for name in (*RATINGS, "difficulty"):
        if name == "difficulty":
            limit = criteria.max_difficulty
        else:
            limit = getattr(criteria, "min_" + name)
        if limit is None:
            continue
        rating = getattr(location.ratings, name, None)
        if rating is None:
            reason = "unrated"
        elif rating == -1:
            reason = "not_applicable"
        elif (name == "difficulty" and rating > limit) or (name != "difficulty" and rating < limit):
            reason = "outside_range"
        else:
            continue
        failed.append(FailedCriterion.model_validate(dict(criterion=name, reason=reason)))
    for name in ("overnight_options", "water_sources", "hiking_months"):
        required = getattr(criteria, name)
        if not required:
            continue
        actual = getattr(location, name)
        if actual is None or getattr(location, name + "_status", None) == InformationStatus.UNKNOWN:
            failed.append(
                FailedCriterion.model_validate(
                    dict(criterion=name, reason="unknown", missing=required)
                )
            )
        elif missing := sorted(set(required).difference(actual)):
            failed.append(
                FailedCriterion.model_validate(
                    dict(criterion=name, reason="unavailable", missing=missing)
                )
            )

    return failed


def recommendations(
    items: Sequence[Destination], month: int, titles: dict[UUID, str]
) -> tuple[Season, list[Destination]]:
    season = next(key for key, months in SEASONS.items() if month in months)
    ranked = []
    for item in items:
        location = item.location
        if not set(SEASONS[season]).intersection(location.hiking_months or []):
            continue
        values = [getattr(location.ratings, key, None) for key in RATINGS]
        numbers = [value for value in values if value is not None and value >= 0]
        if numbers:
            ranked.append((-mean(numbers), titles[location.id].casefold(), location.id, item))
    ranked.sort(key=lambda row: row[:3])
    selected: list[Destination] = []
    categories = ["trail", "lowland", "mountain"]
    for current in (True, False):
        pool = [
            item for *_, item in ranked if (month in (item.location.hiking_months or [])) == current
        ]
        for category in list(categories):
            for item in pool:
                kind: str | None = item.terrain
                if item.location.kind == LocationKind.TRAIL:
                    kind = "trail"
                if kind == category:
                    selected.append(item)
                    categories.remove(category)
                    pool.remove(item)
                    break
            if len(selected) == 3:
                break
        selected.extend(pool[: 3 - len(selected)])
        if len(selected) == 3:
            break

    return season, selected
