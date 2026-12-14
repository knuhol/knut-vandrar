"""Calculate and refresh only the two hike metric wand groups."""

from datetime import datetime
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.hikes.automation import reconcile_group
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.track import TrackRoute
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking.routes import CompiledRoute, compiled_route


def reconcile_metric_candidates(
    hike: Hike,
    recorded: tuple[float | None, int | None],
    inreach: tuple[float | None, int | None],
    source: str,
    route: CompiledRoute | None,
    groups: frozenset[str] = frozenset({"distance", "ascent"}),
) -> None:
    recorded_km, recorded_ascent = recorded
    tracker_km, tracker_ascent = inreach
    if "distance" in groups:
        planned_km = None
        if route and route.planned_distance_metres is not None:
            planned_km = route.planned_distance_metres / 1000

        distances = _values(
            recorded=_distance_km(recorded_km),
            planned=_distance_km(planned_km),
            **{source: _distance_km(tracker_km)},
        )
        reconcile_group(hike, "distance", distances)

    if "ascent" in groups:
        planned_ascent = None
        if route and route.planned_ascent_metres is not None:
            planned_ascent = round(route.planned_ascent_metres)

        ascents = _values(
            recorded=recorded_ascent,
            planned=planned_ascent,
            **{source: tracker_ascent},
        )
        reconcile_group(hike, "ascent", ascents)

    # A previous tracking conflict may still be offered for inspection. Replace only
    # its metric alternatives so a choice cannot copy a pre-V58 measurement.
    conflict = hike.automation.get("conflict")
    if conflict and (attempted := conflict.get("candidates")):
        updates = {group: hike.automation[group] for group in groups if group in attempted}
        if updates:
            hike.automation = {
                **hike.automation,
                "conflict": {
                    **conflict,
                    "candidates": {**attempted, **updates},
                },
            }


def refresh_hike_metrics(db: Session, hike: Hike, now: datetime) -> None:
    from knut_vandrar_backend.hikes.reconcile import HikeEvidence

    evidence = HikeEvidence(db, hike, now, root=settings.media_root)
    route = None
    if hike.track_collection_id and db.scalar(
        select(TrackRoute.id).where(TrackRoute.collection_id == hike.track_collection_id).limit(1)
    ):
        route = compiled_route(db, hike)

    reconcile_metric_candidates(
        hike,
        evidence.totals("recorded"),
        evidence.totals(evidence.source),
        evidence.source,
        route,
    )


def _distance_km(value: float | None) -> Decimal | None:
    if value is None:
        return None

    return Decimal(str(round(value, 2)))


def _values(**values: Decimal | int | None) -> dict[str, tuple[Decimal | int, ...]]:
    return {key: (value,) for key, value in values.items() if value is not None}
