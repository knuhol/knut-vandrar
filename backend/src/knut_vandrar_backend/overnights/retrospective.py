"""Reconcile retrospective stays by group while retaining operational night reviews."""

from collections.abc import Set
from datetime import datetime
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
from knut_vandrar_backend.models.enums import AccommodationType
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.overnight import OvernightStay
from knut_vandrar_backend.models.tracking import ObservationSource
from knut_vandrar_backend.overnights.detect import Stay, candidates, group
from knut_vandrar_backend.overnights.location import check_location
from knut_vandrar_backend.overnights.poi import DEFAULT, resolve_accommodation
from knut_vandrar_backend.overnights.service import project_stay_to_land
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


def _apply(
    db: Session, hike: Hike, row: OvernightStay, choices: dict[str, Stay], now: datetime
) -> None:
    reconcile_group(row, "overnight_dates", {key: (_dates(stay),) for key, stay in choices.items()})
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
    reconcile_group(row, "arrival", {key: (stay.arrival,) for key, stay in choices.items()})
    reconcile_group(
        row,
        "departure",
        {key: (stay.departure,) for key, stay in choices.items() if stay.departure is not None},
    )

    accommodation: dict[str, tuple[AccommodationType, str | None]] = {"tent": DEFAULT}
    if row.latitude is not None and row.longitude is not None:
        row.location_status = check_location(row.latitude, row.longitude, now)
        row.location_checked_at = now
        if row.location_status == "land":
            match = resolve_accommodation(row.latitude, row.longitude, int(now.timestamp() // 60))
            if match and match != DEFAULT:
                accommodation["osm"] = match
    reconcile_group(row, "accommodation", accommodation)


def reconcile_finished_stays(
    db: Session,
    hike: Hike,
    recorded: list[Fix],
    inreach: list[Fix],
    inreach_source: ObservationSource,
    now: datetime,
    *,
    register_source: str | None = None,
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
    for row in rows:
        if row.deleted or row.field_nights or row.provisional_date:
            continue
        anchor = set(row.retrospective_dates or row.overnight_dates)
        options = sources if protected(row, "overnight_dates") else unclaimed_sources
        choices = {
            key: stay
            for key, stays in options.items()
            if (stay := next((item for item in stays if anchor.intersection(_dates(item))), None))
        }
        if choices:
            row.retrospective_dates = list(
                dict.fromkeys(day for stay in choices.values() for day in _dates(stay))
            )
            _apply(db, hike, row, choices, now)
        elif row.retrospective_dates and not protected(row, "overnight_dates"):
            row.overnight_dates = []
            for name in ("overnight_dates", "overnight_coordinates", "arrival", "departure"):
                reconcile_group(row, name, {})
        claimed.update(row.overnight_dates)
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
