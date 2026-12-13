"""Reconcile automatic hike fields and dependent results from current evidence."""

from collections.abc import Sequence
from datetime import datetime
from decimal import Decimal
from functools import cached_property
from pathlib import Path
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import delete
from sqlalchemy.orm import Session

from knut_vandrar_backend.hikes.automation import (
    HIKE_GROUPS,
    reconcile_group,
    set_retained_stage_results,
)
from knut_vandrar_backend.hikes.lifecycle import TERMINAL, hike_zone, instant
from knut_vandrar_backend.hikes.metrics import reconcile_metric_candidates
from knut_vandrar_backend.hikes.publication import PublicationError
from knut_vandrar_backend.maps.place_names import nearby_place
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.overnight import OvernightStay
from knut_vandrar_backend.models.stage import StageCompletion
from knut_vandrar_backend.models.tracking import ImportedSource, ObservationSource
from knut_vandrar_backend.overnights.detect import Candidate, detect_finished_nights
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.stages.service import (
    apply_crossings,
    project_crossings,
    read_stages,
    resolve_completed_status,
)
from knut_vandrar_backend.tracking.candidates import ImportedCandidates
from knut_vandrar_backend.tracking.garmin import Fix
from knut_vandrar_backend.tracking.imported_evidence import ImportedEvidence, ImportedInputs
from knut_vandrar_backend.tracking.routes import CompiledRoute, compiled_route
from knut_vandrar_backend.tracking.statistics import tracking_totals
from knut_vandrar_backend.tracking.store import inreach_source, live_boundary, source_fixes


def reset_calendar_results(db: Session, hike: Hike) -> None:
    db.execute(delete(OvernightStay).where(OvernightStay.hike_id == hike.id))
    db.execute(delete(StageCompletion).where(StageCompletion.hike_id == hike.id))
    set_retained_stage_results(hike, {})


def selected_route(db: Session, hike: Hike, *, root: Path | None = None) -> CompiledRoute | None:
    if hike.track_collection_id is None:
        return None

    try:
        return compiled_route(db, hike, root=root)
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

        name = None
        if route:
            name = route.labels[route_label]

        candidates = _values(planned=name)
        longitude = getattr(hike, f"{key}_longitude")
        latitude = getattr(hike, f"{key}_latitude")
        remembered = places.pop(key, {})
        if longitude is not None and latitude is not None:
            pin = [round(float(longitude), 5), round(float(latitude), 5)]
            place_name = None
            if resolve_place:
                place = nearby_place(pin[0], pin[1], now)

                place_name = None
                if place:
                    place_name = place.get("name")
            elif remembered.get("pin") == pin:
                place_name = remembered.get("name")
            if place_name:
                candidates["reverse_geocoding"] = (place_name[:300],)
                places[key] = {"pin": pin, "name": place_name[:300]}

        reconcile_group(hike, group, candidates)

    hike.automation = {**(hike.automation or {}), "place_candidates": places}


class HikeEvidence:
    def __init__(
        self,
        db: Session,
        hike: Hike,
        now: datetime,
        *,
        root: Path | None = None,
        inputs: ImportedInputs | None = None,
        force: bool = False,
    ) -> None:
        self.db = db
        self.hike = hike
        self.now = now
        self.until: datetime | None

        if hike.status == HikeStatus.ONGOING:
            self.until = now
        else:
            self.until = None

        if root is None:
            self.root = settings.media_root
        else:
            self.root = root

        self.inputs = inputs or ImportedInputs()
        self.force = force
        self.imports: dict[ImportedSource, ImportedCandidates] = {}

    @cached_property
    def source(self) -> ObservationSource:
        return inreach_source(self.db, self.hike)

    @cached_property
    def live(self) -> list[Fix]:
        return source_fixes(self.db, self.hike, "live", until=self.until)

    @property
    def roles(self) -> tuple[ObservationSource, ObservationSource]:
        return "recorded", self.source

    def imported(self, source: ImportedSource) -> ImportedCandidates:
        if source not in self.imports:
            self.imports[source] = ImportedCandidates(
                ImportedEvidence(self.db, self.hike, source, self.root, self.inputs),
                self.until,
                force=self.force,
            )

        return self.imports[source]

    def dates(self, *, last: bool) -> dict[str, tuple[datetime]]:
        result: dict[str, tuple[datetime]] = {}
        for role in self.roles:
            if role == "live":
                fix = live_boundary(self.db, self.hike, last=last, until=self.until)

                if fix:
                    at = fix.recorded_at
                else:
                    at = None
            else:
                summary = self.imported(role).summary

                if last:
                    at = summary.last_at
                else:
                    at = summary.first_at
            if at is not None:
                result[role] = (at,)

        return result

    def coordinates(self, *, last: bool) -> dict[str, tuple[Decimal, Decimal]]:
        result: dict[str, tuple[Decimal, Decimal]] = {}
        for role in self.roles:
            if role == "live":
                fix = live_boundary(self.db, self.hike, last=last, until=self.until)

                point = None
                if fix:
                    point = fix.data["coordinates"]
            else:
                summary = self.imported(role).summary

                if last:
                    point = summary.finish
                else:
                    point = summary.start
            if point:
                result[role] = _coordinates(point)

        return result

    def totals(self, source: ObservationSource) -> tuple[float | None, int | None]:
        if source == "live":
            return tracking_totals(self.live)

        return self.imported(source).summary.totals

    def crossings(self, source: ObservationSource, route: CompiledRoute) -> dict[UUID, datetime]:
        if source == "live":
            return project_crossings(route, self.live)

        return self.imported(source).crossings(route)

    def calendar_fixes(self) -> list[Fix]:
        if self.source == "live":
            return self.live

        return self.imported("mapshare").fixes

    def nights(self, zone: ZoneInfo) -> dict[ObservationSource, list[Candidate]]:
        if self.source == "live":
            inreach = detect_finished_nights(self.live, zone, self.now)
        else:
            inreach = self.imported(self.source).nights(zone, self.now)

        return {"recorded": self.imported("recorded").nights(zone, self.now), self.source: inreach}


def _reconcile_dates(hike: Hike, evidence: HikeEvidence, groups: frozenset[str]) -> None:
    if "actual_start" in groups:
        reconcile_group(
            hike,
            "actual_start",
            evidence.dates(last=False),
        )
    if "actual_end" in groups:
        ends = evidence.dates(last=True)

        if hike.actual_start_at is not None:
            start = instant(hike.actual_start_at)
        else:
            start = None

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
    inputs: ImportedInputs | None = None,
    force_evidence: bool = False,
) -> None:
    """Rebuild only the requested groups, with crossings and stop state preceding route totals.

    The caller owns the transaction. A full rebuild refreshes crossing evidence before
    resolving a pending stop. Changing that stop can change the selected route.
    """
    full = groups is None

    if groups is None:
        selected = frozenset(HIKE_GROUPS)
    else:
        selected = groups

    db.flush()
    evidence = HikeEvidence(db, hike, now, inputs=inputs, force=force_evidence)
    _reconcile_dates(hike, evidence, selected)

    aborted = hike.status == HikeStatus.ABORTED
    if full:
        resolve_completed_status(db, hike)
        if route := selected_route(db, hike):
            apply_crossings(
                db,
                hike,
                route,
                evidence.crossings("recorded", route),
                evidence.crossings(evidence.source, route),
                evidence.source,
            )
    if aborted and "stopping_coordinates" in selected:
        reconcile_group(hike, "stopping_coordinates", evidence.coordinates(last=True))
    if aborted and "stopping_stage" in selected:
        _reconcile_stop(db, hike, initialize_stop)

    _reconcile_route_fields(db, hike, evidence, selected, resolve_place=resolve_place)

    if (
        "overnight_register" in selected
        and hike.status in TERMINAL
        and not preserve_live_nights
        and (zone := hike_zone(hike)) is not None
    ):
        from knut_vandrar_backend.overnights.retrospective import reconcile_finished_stays

        reconcile_finished_stays(
            db,
            hike,
            evidence.nights(zone),
            now,
            register_source=register_source,
        )
    elif full and hike.status == HikeStatus.ONGOING and rebuild_calendar:
        fixes = evidence.calendar_fixes()
        if fixes:
            from knut_vandrar_backend.overnights.service import reconcile as reconcile_live_stays

            reconcile_live_stays(db, hike, fixes, now, live=True, field_boundaries=True)

    db.flush()


def _reconcile_stop(db: Session, hike: Hike, initialize_stop: bool) -> None:
    route = selected_route(db, hike)
    pending = None
    if route and initialize_stop:
        db.flush()
        pending = next(
            (stage.track_id for stage in read_stages(db, hike, route) if stage.status == "pending"),
            None,
        )

    coordinate_match = None
    if route:
        coordinate_match = route.matched_stop_stage

    reconcile_group(
        hike,
        "stopping_stage",
        _values(
            first_pending=pending,
            coordinate_match=coordinate_match,
        ),
    )


def _reconcile_route_fields(
    db: Session,
    hike: Hike,
    evidence: HikeEvidence,
    selected: frozenset[str],
    *,
    resolve_place: bool,
) -> None:
    metric_groups = selected & METRIC_GROUPS
    name_groups = selected & NAME_GROUPS
    route_groups = {"start_coordinates", "end_coordinates"} | metric_groups | name_groups

    if selected & route_groups:
        route = selected_route(db, hike)
    else:
        route = None
    if "start_coordinates" in selected:
        start = evidence.coordinates(last=False)
        if route:
            start["planned"] = _coordinates(route.start)

        reconcile_group(hike, "start_coordinates", start)
    if "end_coordinates" in selected:
        end: dict[str, tuple[Decimal, Decimal]] = {}
        if hike.status != HikeStatus.ABORTED:
            end = evidence.coordinates(last=True)
        if route:
            end["planned"] = _coordinates(route.finish)

        reconcile_group(hike, "end_coordinates", end)
    if name_groups:
        reconcile_route_names(
            hike, route, evidence.now, resolve_place=resolve_place, groups=name_groups
        )
    if metric_groups:
        reconcile_metric_candidates(
            hike,
            evidence.totals("recorded"),
            evidence.totals(evidence.source),
            evidence.source,
            route,
            metric_groups,
        )
