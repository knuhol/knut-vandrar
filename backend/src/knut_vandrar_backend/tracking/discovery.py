"""One-shot Garmin hike discovery and manual start coordination."""

import contextlib
from datetime import UTC, datetime
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import select, text
from sqlalchemy.orm import Session
from tzfpy import get_tzs

from knut_vandrar_backend.database.session import SessionLocal
from knut_vandrar_backend.maps.geometry import distance
from knut_vandrar_backend.maps.poi_tiles import read_poi_tile, tile_index, tile_position
from knut_vandrar_backend.models.enums import HikeStatus, LocationKind, TranslationReviewStatus
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.location import HikingLocation, LocationTranslation
from knut_vandrar_backend.models.tracking import GarminSettings
from knut_vandrar_backend.settings import DEFAULT_HIKE_TIME_ZONE
from knut_vandrar_backend.tracking.connection import (
    remember_verification,
    require_connection,
    require_field_test,
)
from knut_vandrar_backend.tracking.garmin import Fix
from knut_vandrar_backend.translations.core import enqueue_translation, unique_slug

DISCOVERY_LOCK = 675_282_014

SUMMARIES = {
    "en": (
        "Hike",
        "This hike was automatically detected through Garmin inReach tracking. More information may be added after the hike.",
    ),
    "sv": (
        "Vandring",
        "Den här vandringen registrerades automatiskt via Garmin inReach. Mer information kan läggas till efter vandringen.",
    ),
    "cs": (
        "Hike",
        "Tento hike byl automaticky zaznamenán prostřednictvím Garmin inReach. Další informace mohou být doplněny po jeho dokončení.",
    ),
}


def lock_tracking(db: Session) -> None:
    # Match the worker's advisory lock before taking any settings or hike row lock.
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": DISCOVERY_LOCK})


def reset_discovery(config: GarminSettings, armed_at: datetime | None = None) -> None:
    config.armed_at = armed_at
    config.discovery_cursor = None
    config.discovery_next_poll = None


def prepare_start(
    db: Session, *, field_revision: str | None = None, simulated: bool = False
) -> None:
    config = db.get(GarminSettings, 1, with_for_update=True)
    if db.scalar(select(Hike.id).where(Hike.status == HikeStatus.ONGOING).limit(1)):
        raise HTTPException(409, "Another hike is ongoing")
    if config and config.armed_at:
        raise HTTPException(409, "Disarm automatic discovery before starting a hike.")
    if simulated:
        return
    if field_revision is not None:
        require_field_test(config, field_revision)
    result = require_connection(config.password if config else "")
    if field_revision is not None:
        require_field_test(config)
    if config:
        remember_verification(config, result)
        config.poll_target = None


def discover(
    db: Session, config: GarminSettings, fix: Fix, zone: str = DEFAULT_HIKE_TIME_ZONE
) -> Hike:
    lon, lat = fix.data["coordinates"]
    try:
        zones = get_tzs(lon, lat)
    except (ValueError, RuntimeError):
        zones = []
    zone = zones[0] if len(zones) == 1 else zone
    candidates = db.scalars(
        select(HikingLocation).where(
            HikingLocation.kind == LocationKind.AREA,
            HikingLocation.discovery_bounds.is_not(None),
        )
    )
    matches = []
    for candidate in candidates:
        bounds = candidate.discovery_bounds
        if not bounds or not bounds["south"] <= lat <= bounds["north"]:
            continue
        west, east = bounds["west"], bounds["east"]
        inside = west <= lon <= east if west < east else lon >= west or lon <= east
        if inside:
            matches.append(candidate.id)
    area = matches[0] if len(matches) == 1 else None
    names = (
        {
            row.locale_code: row.name
            for row in db.scalars(
                select(LocationTranslation).where(LocationTranslation.location_id == area)
            )
        }
        if area
        else {}
    )
    hike = Hike(
        location_id=area,
        id=uuid4(),
        status=HikeStatus.ONGOING,
        published=True,
        start_longitude=lon,
        start_latitude=lat,
        actual_start_at=fix.recorded_at,
        time_zone=zone,
        import_sources={"actual_start_at": "live", "discovery_place_pending": not bool(names)},
    )
    date = fix.recorded_at.astimezone(ZoneInfo(zone)).date().isoformat()
    for locale, (label, summary) in SUMMARIES.items():
        place = names.get(locale) or names.get("en")
        title = f"{place} · {date}" if place else f"{label} {date}"
        hike.translations.append(
            HikeTranslation(
                locale_code=locale,
                title=title,
                slug=unique_slug(db, locale, title, hike.id),
                summary_markdown=summary,
                review_status=TranslationReviewStatus.SOURCE
                if locale == "en"
                else TranslationReviewStatus.MANUAL,
            )
        )
    db.add(hike)
    reset_discovery(config)
    db.flush()
    return hike


def enrich_discovery() -> None:
    """Resolve a nearby named place after the public hike is already committed."""
    with SessionLocal.begin() as db:
        hike = db.scalar(
            select(Hike)
            .where(Hike.import_sources["discovery_place_pending"].as_boolean().is_(True))
            .limit(1)
            .with_for_update(skip_locked=True)
        )
        if hike is None:
            return
        hike.import_sources = {**hike.import_sources, "discovery_place_pending": False}
        if (
            hike.source_revision != 1
            or not hike.actual_start_at
            or hike.start_longitude is None
            or hike.start_latitude is None
        ):
            return
        lon, lat = float(hike.start_longitude), float(hike.start_latitude)
        try:
            template, maximum = tile_index(datetime.now(UTC).date().toordinal())
            zoom = min(maximum, 10)
            x, y = tile_position(lat, lon, zoom)
            places = [
                (distance([lon, lat], position), tags)
                for position, tags, _ in read_poi_tile(template, zoom, x, y, b"place")
                if tags.get("name")
            ]
        except (OSError, ValueError, IndexError, KeyError, TypeError):
            return
        closest = min(places, key=lambda entry: entry[0], default=None)
        if closest is None or closest[0] > 10000:
            return
        tags = closest[1]
        date = hike.actual_start_at.astimezone(ZoneInfo(hike.time_zone)).date().isoformat()
        for row in hike.translations:
            label, summary = SUMMARIES[row.locale_code]
            if row.title != f"{label} {date}" or row.summary_markdown != summary:
                continue
            name = tags.get(f"name:{row.locale_code}") or tags["name"]
            row.title = f"{name[:210]} · {date}"
            if row.locale_code != "en" and not tags.get(f"name:{row.locale_code}"):
                row.review_status = TranslationReviewStatus.UNREVIEWED
                with contextlib.suppress(LookupError):
                    enqueue_translation(db, hike, row.locale_code, "explicit_request")
