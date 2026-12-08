"""Reconcile retrospective stays by group while retaining operational night reviews."""

from collections.abc import Set
from datetime import datetime
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.hikes.automation import (
    GROUPS,
    json_value,
    protect,
    protected,
    reconcile_group,
)
from knut_vandrar_backend.hikes.lifecycle import hike_zone
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.overnight import OvernightStay
from knut_vandrar_backend.models.tracking import ObservationSource
from knut_vandrar_backend.overnights.detect import Stay, candidates, group
from knut_vandrar_backend.overnights.location import check_location
from knut_vandrar_backend.overnights.service import (
    project_stay_to_land,
    reconcile_stay_accommodation,
)
from knut_vandrar_backend.tracking.garmin import Fix


def _detect(fixes: list[Fix], zone: ZoneInfo, now: datetime) -> list[Stay]:
    if not fixes:
        return []
    until = min(now, fixes[-1].recorded_at)
    return group(candidates(fixes, until, zone, live=False))


def _without_dates(stays: list[Stay], excluded: Set[str]) -> list[Stay]:
    return group(
        candidate for stay in stays for day, candidate in stay.nights.items() if day not in excluded
    )


def _dates(stay: Stay) -> list[str]:
    return [day.isoformat() for day in stay.dates]


STAY_EVIDENCE_GROUPS = frozenset(
    {"overnight_dates", "overnight_coordinates", "arrival", "departure"}
)


def _apply(
    db: Session,
    hike: Hike,
    row: OvernightStay,
    choices: dict[str, Stay],
    now: datetime,
    groups: frozenset[str] = STAY_EVIDENCE_GROUPS,
    *,
    adjust_accommodation: bool = True,
) -> None:
    if "overnight_dates" in groups:
        reconcile_group(
            row, "overnight_dates", {key: (_dates(stay),) for key, stay in choices.items()}
        )
    if "overnight_coordinates" in groups:
        coordinates = {}
        for key, stay in choices.items():
            lon, lat = stay.coordinates[:2]
            status = check_location(lat, lon, now)
            if status == "water":
                corrected = project_stay_to_land(db, hike, stay.coordinates, now)
                if corrected is None:
                    continue
                lon, lat = corrected[:2]
            coordinates[key] = (lat, lon)
        reconcile_group(row, "overnight_coordinates", coordinates)
    if "arrival" in groups:
        reconcile_group(row, "arrival", {key: (stay.arrival,) for key, stay in choices.items()})
    if "departure" in groups:
        reconcile_group(
            row,
            "departure",
            {key: (stay.departure,) for key, stay in choices.items() if stay.departure is not None},
        )

    if adjust_accommodation:
        reconcile_stay_accommodation(db, row, now)


def reconcile_finished_stays(
    db: Session,
    hike: Hike,
    recorded: list[Fix],
    inreach: list[Fix],
    inreach_source: ObservationSource,
    now: datetime,
    *,
    register_source: str | None = None,
    keep_unmatched_dates: bool = False,
    stay_id: UUID | None = None,
    groups: frozenset[str] = STAY_EVIDENCE_GROUPS,
) -> None:
    zone = hike_zone(hike)
    if zone is None:
        return
    rows = list(
        db.scalars(
            select(OvernightStay)
            .where(OvernightStay.hike_id == hike.id)
            .order_by(OvernightStay.id)
            .with_for_update()
        )
    )
    reserved = {
        day
        for row in rows
        if row.field_nights
        or row.provisional_date
        or (not row.deleted and protected(row, "overnight_dates"))
        for day in row.overnight_dates
    }
    reserved.update(row.provisional_date for row in rows if row.provisional_date is not None)
    reserved.update(day for row in rows for day in (row.suppressed_dates or ()))
    claimed = set(reserved)
    sources: dict[str, list[Stay]] = {
        "recorded": _detect(recorded, zone, now),
        inreach_source: _detect(inreach, zone, now),
    }
    unclaimed_sources: dict[str, list[Stay]] = {
        key: _without_dates(stays, reserved) for key, stays in sources.items()
    }
    # When a replacement merges evidence across two existing stays, each stay
    # retains its supported nights and any independent per-stay corrections.
    date_owners = {day: row.id for row in rows if not row.deleted for day in row.overnight_dates}
    for row in rows:
        if row.deleted or row.field_nights or row.provisional_date:
            continue
        if stay_id is not None and row.id != stay_id:
            claimed.update(row.overnight_dates)
            continue
        current = set(row.overnight_dates)
        anchor = set(row.retrospective_dates or row.overnight_dates)
        date_protected = protected(row, "overnight_dates")
        choices = {}
        for role, source_stays in sources.items():
            candidate_stays = group(
                candidate
                for stay in source_stays
                for day, candidate in stay.nights.items()
                if date_owners.get(day, row.id) == row.id
                and (day not in claimed or (date_protected and day in current))
            )
            if match := next(
                (item for item in candidate_stays if anchor.intersection(_dates(item))), None
            ):
                choices[role] = match
        if choices:
            if "overnight_dates" in groups:
                row.retrospective_dates = list(
                    dict.fromkeys(day for stay in choices.values() for day in _dates(stay))
                )
            _apply(db, hike, row, choices, now, groups, adjust_accommodation=stay_id is None)
        elif row.retrospective_dates:
            if "overnight_dates" in groups and not date_protected and not keep_unmatched_dates:
                row.overnight_dates = []
            for name in STAY_EVIDENCE_GROUPS & groups:
                reconcile_group(row, name, {})
        claimed.update(row.overnight_dates)
    if stay_id is not None:
        return
    name = "overnight_register"
    enabled = not protected(hike, name)
    alternatives = {
        key: json_value(([day for stay in sources[key] for day in _dates(stay)],))
        for key in GROUPS[name].sources
        if sources.get(key)
    }
    if register_source is not None and register_source not in alternatives:
        raise ValueError("This source value is no longer available.")
    if register_source is not None:
        protect(hike, name)
        enabled = False
    hike.automation = {
        **(hike.automation or {}),
        name: {
            "enabled": enabled,
            "source": next(iter(alternatives), None) if enabled else "manual",
            "alternatives": alternatives,
        },
    }
    if not enabled and register_source is None:
        return
    selected_sources = [register_source] if register_source else list(unclaimed_sources)
    for role in selected_sources:
        for stay in _without_dates(unclaimed_sources[role], claimed):
            dates = set(_dates(stay))
            available = {
                key: _without_dates(stays, claimed) for key, stays in unclaimed_sources.items()
            }
            choices = {
                key: match
                for key, options in available.items()
                if (
                    match := next(
                        (item for item in options if dates.intersection(_dates(item))), None
                    )
                )
            }
            longitude, latitude = stay.coordinates[:2]
            row = OvernightStay(
                hike_id=hike.id,
                latitude=latitude,
                longitude=longitude,
                overnight_dates=[],
                retrospective_dates=sorted(dates),
            )
            db.add(row)
            _apply(db, hike, row, choices, now)
            claimed.update(row.overnight_dates)
