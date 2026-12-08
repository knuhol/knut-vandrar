"""Reconcile automatic hike fields and dependent results from current evidence."""

from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import delete
from sqlalchemy.orm import Session

from knut_vandrar_backend.hikes.automation import reconcile_group, set_retained_stage_results
from knut_vandrar_backend.hikes.lifecycle import TERMINAL, instant
from knut_vandrar_backend.hikes.publication import PublicationError
from knut_vandrar_backend.maps.place_names import nearby_place
from knut_vandrar_backend.maps.progress import route_metrics
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.overnight import OvernightStay
from knut_vandrar_backend.models.stage import StageCompletion
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.stages.service import read_stages, resolve_completed_status
from knut_vandrar_backend.stages.service import reconcile as reconcile_stages
from knut_vandrar_backend.tracking.recordings import recording_geometry
from knut_vandrar_backend.tracking.routes import CompiledRoute, compiled_route
from knut_vandrar_backend.tracking.statistics import tracking_totals
from knut_vandrar_backend.tracking.store import inreach_source, source_fixes


def reset_calendar_results(db: Session, hike: Hike) -> None:
    db.execute(delete(OvernightStay).where(OvernightStay.hike_id == hike.id))
    db.execute(delete(StageCompletion).where(StageCompletion.hike_id == hike.id))
    set_retained_stage_results(hike, {})


def selected_route(db: Session, hike: Hike) -> CompiledRoute | None:
    if hike.track_collection_id is None:
        return None
    try:
        return compiled_route(db, hike)
    except ValueError:
        # A draft template can have no geometry yet.
        return None


def _coordinates(point: list[float]) -> tuple[Decimal, Decimal]:
    longitude, latitude = point[:2]
    return Decimal(str(latitude)), Decimal(str(longitude))


def _d(value: float) -> Decimal:
    return Decimal(str(round(value, 2)))


def _values(**values: Any) -> dict[str, tuple[Any, ...]]:
    return {key: (value,) for key, value in values.items() if value is not None}


def validate_actual_dates(hike: Hike) -> None:
    if (
        hike.actual_start_at
        and hike.actual_end_at
        and instant(hike.actual_end_at) <= instant(hike.actual_start_at)
    ):
        raise PublicationError(
            [{"loc": ["actual_end_at"], "msg": "Actual end must be after actual start."}]
        )


def reconcile_route_names(
    hike: Hike, route: CompiledRoute | None, now: datetime, *, resolve_place: bool = True
) -> None:
    previous = (hike.automation or {}).get("place_candidates", {})
    places = {}
    for key, route_label in (("start", "start"), ("end", "finish")):
        name = route.labels[route_label] if route else None
        candidates = _values(planned=name)
        longitude = getattr(hike, f"{key}_longitude")
        latitude = getattr(hike, f"{key}_latitude")
        if longitude is not None and latitude is not None:
            pin = [round(float(longitude), 5), round(float(latitude), 5)]
            remembered = previous.get(key, {})
            place_name = None
            if resolve_place:
                place = nearby_place(pin[0], pin[1], now)
                place_name = place.get("name") if place else None
            elif remembered.get("pin") == pin:
                place_name = remembered.get("name")
            if place_name:
                candidates["reverse_geocoding"] = (place_name[:300],)
                places[key] = {"pin": pin, "name": place_name[:300]}
        reconcile_group(hike, f"{key}_name", candidates)
    hike.automation = {**(hike.automation or {}), "place_candidates": places}


def reconcile_hike(
    db: Session,
    hike: Hike,
    now: datetime,
    *,
    initialize_stop: bool = False,
    preserve_live_nights: bool = False,
    resolve_place: bool = True,
    register_source: str | None = None,
    rebuild_calendar: bool = False,
) -> None:
    db.flush()
    recorded = source_fixes(
        db, hike, "recorded", until=now if hike.status == HikeStatus.ONGOING else None
    )
    source = inreach_source(db, hike)
    inreach = source_fixes(
        db, hike, source, until=now if hike.status == HikeStatus.ONGOING else None
    )
    lines = recording_geometry(db, hike, settings.media_root)
    observations = {"recorded": recorded, source: inreach}
    reconcile_group(
        hike,
        "actual_start",
        {key: (fixes[0].recorded_at,) for key, fixes in observations.items() if fixes},
    )
    observed_ends: dict[str, tuple[Any, ...]] = {
        key: (fixes[-1].recorded_at,) for key, fixes in observations.items() if fixes
    }
    start_at = instant(hike.actual_start_at) if hike.actual_start_at is not None else None
    reconcile_group(
        hike,
        "actual_end",
        {
            source: value
            for source, value in observed_ends.items()
            if start_at is None or value[0] > start_at
        },
        alternatives=observed_ends,
    )
    validate_actual_dates(hike)
    resolve_completed_status(db, hike)
    route = selected_route(db, hike)
    if route:
        reconcile_stages(db, hike, route, recorded, inreach, source)

    start: dict[str, tuple[Decimal, Decimal]] = {
        key: _coordinates(fixes[0].data["coordinates"])
        for key, fixes in observations.items()
        if fixes
    }
    end: dict[str, tuple[Decimal, Decimal]] = {
        key: _coordinates(fixes[-1].data["coordinates"])
        for key, fixes in observations.items()
        if fixes
    }
    geometry = [point for line in lines for point in line]
    if geometry:
        start["recorded"] = _coordinates(geometry[0])
        end["recorded"] = _coordinates(geometry[-1])
    aborted = hike.status == HikeStatus.ABORTED
    if aborted:
        reconcile_group(hike, "stopping_coordinates", end)
        route = selected_route(db, hike)
        match = route.matched_stop_stage if route else None
        pending = None
        if route and initialize_stop:
            db.flush()
            pending = next(
                (
                    stage.track_id
                    for stage in read_stages(db, hike, route)
                    if stage.status == "pending"
                ),
                None,
            )
        reconcile_group(
            hike,
            "stopping_stage",
            _values(
                first_pending=pending,
                coordinate_match=match,
            ),
        )
        route = selected_route(db, hike)
        end = {}

    if route:
        start["planned"] = _coordinates(route.start)
        end["planned"] = _coordinates(route.finish)
    reconcile_group(hike, "start_coordinates", start)
    reconcile_group(hike, "end_coordinates", end)
    reconcile_route_names(hike, route, now, resolve_place=resolve_place)

    recorded_km, recorded_ascent = tracking_totals(recorded)
    if any(len(line) > 1 for line in lines):
        metres, rise = route_metrics(lines)
        recorded_km = metres / 1000
        recorded_ascent = round(rise) if rise is not None else None
    tracker_km, tracker_ascent = tracking_totals(inreach)
    planned_m = route.planned_distance_metres if route else None
    planned_ascent = route.planned_ascent_metres if route else None
    reconcile_group(
        hike,
        "distance",
        _values(
            recorded=_d(recorded_km) if recorded_km is not None else None,
            planned=_d(planned_m / 1000) if planned_m is not None else None,
            **{source: _d(tracker_km) if tracker_km is not None else None},
        ),
    )
    reconcile_group(
        hike,
        "ascent",
        _values(
            recorded=recorded_ascent,
            planned=round(planned_ascent) if planned_ascent is not None else None,
            **{source: tracker_ascent},
        ),
    )

    if hike.status in TERMINAL and not preserve_live_nights:
        from knut_vandrar_backend.overnights.retrospective import reconcile_finished_stays

        reconcile_finished_stays(
            db, hike, recorded, inreach, source, now, register_source=register_source
        )
    elif hike.status == HikeStatus.ONGOING and rebuild_calendar and inreach:
        from knut_vandrar_backend.overnights.service import reconcile as reconcile_live_stays

        reconcile_live_stays(db, hike, inreach, now, live=True, field_boundaries=True)
    db.flush()
