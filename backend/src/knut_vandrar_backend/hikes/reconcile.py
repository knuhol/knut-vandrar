"""Reconcile automatic hike fields and dependent results from current evidence."""

from collections.abc import Sequence
from datetime import datetime
from decimal import Decimal
from functools import cached_property
from typing import Any

from sqlalchemy import delete
from sqlalchemy.orm import Session

from knut_vandrar_backend.hikes.automation import (
    HIKE_GROUPS,
    reconcile_group,
    set_retained_stage_results,
)
from knut_vandrar_backend.hikes.lifecycle import TERMINAL, instant
from knut_vandrar_backend.hikes.metrics import reconcile_metric_candidates
from knut_vandrar_backend.hikes.publication import PublicationError
from knut_vandrar_backend.maps.place_names import nearby_place
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.overnight import OvernightStay
from knut_vandrar_backend.models.stage import StageCompletion
from knut_vandrar_backend.models.tracking import ObservationSource
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.stages.service import read_stages, resolve_completed_status
from knut_vandrar_backend.stages.service import reconcile as reconcile_stages
from knut_vandrar_backend.tracking.garmin import Fix
from knut_vandrar_backend.tracking.recordings import RecordingMeasurements, recording_measurements
from knut_vandrar_backend.tracking.routes import CompiledRoute, compiled_route
from knut_vandrar_backend.tracking.store import inreach_source, source_boundary, source_fixes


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


def _coordinates(point: Sequence[float]) -> tuple[Decimal, Decimal]:
    longitude, latitude = point[:2]
    return Decimal(str(latitude)), Decimal(str(longitude))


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


NAME_GROUPS = frozenset({"start_name", "end_name"})
METRIC_GROUPS = frozenset({"distance", "ascent"})


def reconcile_route_names(
    hike: Hike,
    route: CompiledRoute | None,
    now: datetime,
    *,
    resolve_place: bool = True,
    groups: frozenset[str] = NAME_GROUPS,
) -> None:
    previous = (hike.automation or {}).get("place_candidates", {})
    places = dict(previous)
    for key, route_label in (("start", "start"), ("end", "finish")):
        group = f"{key}_name"
        if group not in groups:
            continue
        name = route.labels[route_label] if route else None
        candidates = _values(planned=name)
        longitude = getattr(hike, f"{key}_longitude")
        latitude = getattr(hike, f"{key}_latitude")
        remembered = places.pop(key, {})
        if longitude is not None and latitude is not None:
            pin = [round(float(longitude), 5), round(float(latitude), 5)]
            place_name = None
            if resolve_place:
                place = nearby_place(pin[0], pin[1], now)
                place_name = place.get("name") if place else None
            elif remembered.get("pin") == pin:
                place_name = remembered.get("name")
            if place_name:
                candidates["reverse_geocoding"] = (place_name[:300],)
                places[key] = {"pin": pin, "name": place_name[:300]}
        reconcile_group(hike, group, candidates)
    hike.automation = {**(hike.automation or {}), "place_candidates": places}


class HikeEvidence:
    def __init__(self, db: Session, hike: Hike, now: datetime, *, full: bool) -> None:
        self.db = db
        self.hike = hike
        self.until = now if hike.status == HikeStatus.ONGOING else None
        self.full = full

    @cached_property
    def source(self) -> ObservationSource:
        return inreach_source(self.db, self.hike)

    @cached_property
    def recorded(self) -> list[Fix]:
        return source_fixes(self.db, self.hike, "recorded", until=self.until)

    @cached_property
    def inreach(self) -> list[Fix]:
        return source_fixes(self.db, self.hike, self.source, until=self.until)

    @cached_property
    def geometry(self) -> RecordingMeasurements:
        return recording_measurements(self.db, self.hike, settings.media_root)

    def boundaries(self, *, last: bool) -> dict[str, Fix]:
        if self.full:
            index = -1 if last else 0
            return {
                name: fixes[index]
                for name, fixes in (("recorded", self.recorded), (self.source, self.inreach))
                if fixes
            }
        sources: tuple[ObservationSource, ...] = ("recorded", self.source)
        return {
            name: fix
            for name in sources
            if (fix := source_boundary(self.db, self.hike, name, last=last, until=self.until))
            is not None
        }

    def coordinates(self, *, last: bool) -> dict[str, tuple[Decimal, Decimal]]:
        candidates = {
            name: _coordinates(fix.data["coordinates"])
            for name, fix in self.boundaries(last=last).items()
        }
        if self.geometry.endpoints:
            candidates["recorded"] = _coordinates(self.geometry.endpoints[int(last)])
        return candidates


def _reconcile_dates(hike: Hike, evidence: HikeEvidence, groups: frozenset[str]) -> None:
    if "actual_start" in groups:
        reconcile_group(
            hike,
            "actual_start",
            {name: (fix.recorded_at,) for name, fix in evidence.boundaries(last=False).items()},
        )
    if "actual_end" in groups:
        ends = {name: (fix.recorded_at,) for name, fix in evidence.boundaries(last=True).items()}
        start = instant(hike.actual_start_at) if hike.actual_start_at is not None else None
        reconcile_group(
            hike,
            "actual_end",
            {name: value for name, value in ends.items() if start is None or value[0] > start},
            alternatives=ends,
        )
    validate_actual_dates(hike)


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
    groups: frozenset[str] | None = None,
) -> None:
    full = groups is None
    selected = frozenset(HIKE_GROUPS) if groups is None else groups
    db.flush()
    evidence = HikeEvidence(db, hike, now, full=full or "overnight_register" in selected)
    _reconcile_dates(hike, evidence, selected)

    aborted = hike.status == HikeStatus.ABORTED
    if full:
        resolve_completed_status(db, hike)
        if route := selected_route(db, hike):
            reconcile_stages(db, hike, route, evidence.recorded, evidence.inreach, evidence.source)
    if aborted and "stopping_coordinates" in selected:
        reconcile_group(hike, "stopping_coordinates", evidence.coordinates(last=True))
    if aborted and "stopping_stage" in selected:
        route = selected_route(db, hike)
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
                coordinate_match=route.matched_stop_stage if route else None,
            ),
        )

    metric_groups = selected & METRIC_GROUPS
    name_groups = selected & NAME_GROUPS
    route_groups = {"start_coordinates", "end_coordinates"} | metric_groups | name_groups
    route = selected_route(db, hike) if selected & route_groups else None
    if "start_coordinates" in selected:
        start = evidence.coordinates(last=False)
        if route:
            start["planned"] = _coordinates(route.start)
        reconcile_group(hike, "start_coordinates", start)
    if "end_coordinates" in selected:
        end = {} if aborted else evidence.coordinates(last=True)
        if route:
            end["planned"] = _coordinates(route.finish)
        reconcile_group(hike, "end_coordinates", end)
    if name_groups:
        reconcile_route_names(hike, route, now, resolve_place=resolve_place, groups=name_groups)
    if metric_groups:
        raw = evidence.geometry.metrics
        reconcile_metric_candidates(
            hike,
            raw,
            evidence.recorded if raw is None else [],
            evidence.inreach,
            evidence.source,
            route,
            metric_groups,
        )

    if "overnight_register" in selected and hike.status in TERMINAL and not preserve_live_nights:
        from knut_vandrar_backend.overnights.retrospective import reconcile_finished_stays

        reconcile_finished_stays(
            db,
            hike,
            evidence.recorded,
            evidence.inreach,
            evidence.source,
            now,
            register_source=register_source,
        )
    elif full and hike.status == HikeStatus.ONGOING and rebuild_calendar and evidence.inreach:
        from knut_vandrar_backend.overnights.service import reconcile as reconcile_live_stays

        reconcile_live_stays(db, hike, evidence.inreach, now, live=True, field_boundaries=True)
    db.flush()
