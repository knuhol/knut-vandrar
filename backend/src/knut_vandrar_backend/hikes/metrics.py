"""Calculate and refresh only the two hike metric wand groups."""

from datetime import datetime
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.hikes.automation import reconcile_group
from knut_vandrar_backend.maps.progress import route_metrics
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.track import TrackRoute
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking.garmin import Fix
from knut_vandrar_backend.tracking.recordings import recording_geometry
from knut_vandrar_backend.tracking.routes import CompiledRoute, compiled_route
from knut_vandrar_backend.tracking.statistics import tracking_totals
from knut_vandrar_backend.tracking.store import inreach_source, source_fixes


def reconcile_metric_candidates(
    hike: Hike,
    lines: list[list[list[float]]],
    recorded: list[Fix],
    inreach: list[Fix],
    source: str,
    route: CompiledRoute | None,
) -> None:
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

    # A previous tracking conflict may still be offered for inspection. Replace only
    # its metric alternatives so a choice cannot copy a pre-V58 measurement.
    conflict = hike.automation.get("conflict")
    if conflict and (attempted := conflict.get("candidates")):
        updates = {
            group: hike.automation[group] for group in ("distance", "ascent") if group in attempted
        }
        if updates:
            hike.automation = {
                **hike.automation,
                "conflict": {
                    **conflict,
                    "candidates": {**attempted, **updates},
                },
            }


def refresh_hike_metrics(db: Session, hike: Hike, now: datetime) -> None:
    until = now if hike.status == HikeStatus.ONGOING else None
    source = inreach_source(db, hike)
    route = None
    if hike.track_collection_id and db.scalar(
        select(TrackRoute.id).where(TrackRoute.collection_id == hike.track_collection_id).limit(1)
    ):
        route = compiled_route(db, hike)
    reconcile_metric_candidates(
        hike,
        recording_geometry(db, hike, settings.media_root),
        source_fixes(db, hike, "recorded", until=until),
        source_fixes(db, hike, source, until=until),
        source,
        route,
    )


def _d(value: float) -> Decimal:
    return Decimal(str(round(value, 2)))


def _values(**values: Decimal | int | None) -> dict[str, tuple[Decimal | int, ...]]:
    return {key: (value,) for key, value in values.items() if value is not None}
