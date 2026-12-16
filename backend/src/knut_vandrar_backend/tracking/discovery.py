"""One-shot Garmin hike discovery and manual start coordination."""

from datetime import UTC, datetime
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from sqlalchemy import select, text
from sqlalchemy.orm import Session
from tzfpy import get_tzs

from knut_vandrar_backend.database.session import SessionLocal
from knut_vandrar_backend.hikes.errors import HikeConflict
from knut_vandrar_backend.maps.place_names import nearby_place
from knut_vandrar_backend.models.enums import HikeStatus, LocationKind
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.location import HikingLocation, LocationTranslation
from knut_vandrar_backend.models.tracking import GarminSettings
from knut_vandrar_backend.settings import DEFAULT_HIKE_TIME_ZONE, settings
from knut_vandrar_backend.tracking.garmin import Fix
from knut_vandrar_backend.translations.core import unique_slug
from knut_vandrar_backend.translations.fields import FIELDS, SOURCE, TARGETS, fingerprint
from knut_vandrar_backend.translations.lifecycle import (
    read_unit,
    track_source_changes,
    update_slug,
    write_target,
)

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


def prepare_start(db: Session, *, simulated: bool = False) -> None:
    config = db.get(GarminSettings, 1, with_for_update=True)
    if db.scalar(select(Hike.id).where(Hike.status == HikeStatus.ONGOING).limit(1)):
        raise HikeConflict("Another hike is ongoing")
    if config and config.armed_at:
        raise HikeConflict("Disarm automatic discovery before starting a hike.")
    if simulated:
        return
    if not settings.garmin_feed_url or not config or not config.password.strip():
        raise HikeConflict("Configure Garmin MapShare before starting a hike.")

    config.poll_target = None


def _unique_area(db: Session, lon: float, lat: float) -> UUID | None:
    candidates = db.scalars(
        select(HikingLocation).where(
            HikingLocation.kind == LocationKind.AREA,
            HikingLocation.published,
            HikingLocation.discovery_bounds.is_not(None),
        )
    )
    matches = []
    for candidate in candidates:
        bounds = candidate.discovery_bounds
        if not bounds or not bounds["south"] <= lat <= bounds["north"]:
            continue

        west, east = bounds["west"], bounds["east"]

        # A bounding box can span the antimeridian.
        if west < east:
            inside = west <= lon <= east
        else:
            inside = lon >= west or lon <= east

        if inside:
            matches.append(candidate.id)

    if len(matches) == 1:
        return matches[0]

    return None


def _area_names(db: Session, area: UUID | None) -> dict[str, str]:
    if area is None:
        return {}

    translations = select(LocationTranslation).where(LocationTranslation.location_id == area)

    return {row.locale_code: row.name for row in db.scalars(translations)}


def discover(
    db: Session, config: GarminSettings, fix: Fix, zone: str = DEFAULT_HIKE_TIME_ZONE
) -> Hike:
    lon, lat = fix.data["coordinates"]
    try:
        zones = get_tzs(lon, lat)
    except (ValueError, RuntimeError):
        zones = []
    if len(zones) == 1:
        zone = zones[0]

    area = _unique_area(db, lon, lat)
    names = _area_names(db, area)
    hike = Hike(
        location_id=area,
        id=uuid4(),
        status=HikeStatus.ONGOING,
        initial_status=HikeStatus.ONGOING,
        provisional=True,
        tracking_start_at=config.armed_at,
        published=True,
        start_longitude=lon,
        start_latitude=lat,
        actual_start_at=fix.recorded_at,
        time_zone=zone,
        discovery_naming={"discovery_place_pending": not bool(names)},
    )
    date = fix.recorded_at.astimezone(ZoneInfo(zone)).date().isoformat()
    titles = {}
    for locale, (label, _) in SUMMARIES.items():
        place = names.get(locale)
        if place:
            titles[locale] = f"{place} · {date}"
        else:
            titles[locale] = f"{label} {date}"

    source = HikeTranslation(
        locale_code=SOURCE,
        title=titles[SOURCE],
        slug=unique_slug(db, SOURCE, titles[SOURCE], hike.id),
        summary_markdown=SUMMARIES[SOURCE][1],
    )
    hike.translations.append(source)
    db.add(hike)
    reset_discovery(config)
    db.flush()
    title_field = FIELDS["hike.title"]
    summary_field = FIELDS["hike.summary_markdown"]
    track_source_changes(
        db,
        "hike",
        hike.id,
        None,
        {"title": source.title, "summary_markdown": source.summary_markdown},
    )
    for locale in TARGETS:
        write_target(
            db, read_unit(db, title_field, hike.id, locale), titles[locale], action="discovery"
        )
        write_target(
            db,
            read_unit(db, summary_field, hike.id, locale),
            SUMMARIES[locale][1],
            action="discovery",
        )
    if hike.discovery_naming["discovery_place_pending"]:
        units = [read_unit(db, title_field, hike.id, locale) for locale in TARGETS]
        hike.discovery_naming = {
            **hike.discovery_naming,
            "discovery_title_context": {
                "source": str(units[0].source_revision),
                **{unit.locale: str(unit.revision) for unit in units},
            },
        }

    db.flush()
    db.expire(hike, ["translations"])

    return hike


def enrich_discovery() -> None:
    """Resolve a nearby named place after the public hike is already committed."""
    with SessionLocal.begin() as db:
        hike = db.scalar(
            select(Hike)
            .where(Hike.discovery_naming["discovery_place_pending"].as_boolean().is_(True))
            .limit(1)
            .with_for_update(skip_locked=True)
        )
        if hike is None:
            return

        sources = {**hike.discovery_naming, "discovery_place_pending": False}
        context = sources.pop("discovery_title_context", None)
        hike.discovery_naming = sources
        if (
            not context
            or not hike.actual_start_at
            or hike.start_longitude is None
            or hike.start_latitude is None
        ):
            return

        lon, lat = float(hike.start_longitude), float(hike.start_latitude)
        tags = nearby_place(lon, lat, datetime.now(UTC))
        if tags is None:
            return

        date = (
            hike.actual_start_at.astimezone(ZoneInfo(hike.time_zone or DEFAULT_HIKE_TIME_ZONE))
            .date()
            .isoformat()
        )
        field = FIELDS["hike.title"]
        units = [read_unit(db, field, hike.id, locale) for locale in TARGETS]
        source = next((row for row in hike.translations if row.locale_code == SOURCE), None)
        if source is None or str(units[0].source_revision) != context["source"]:
            return

        source_name = tags.get("name:cs") or tags["name"]
        source_title = f"{source_name[:210]} · {date}"
        changed_locales = [
            unit.locale for unit in units if str(unit.revision) == context.get(unit.locale)
        ]
        if fingerprint(source_title) != units[0].source_fingerprint:
            track_source_changes(db, "hike", hike.id, source, {"title": source_title})
            update_slug(db, source, source_title)
            source.title = source_title
            db.flush()

        for locale in changed_locales:
            name = tags.get(f"name:{locale}") or tags["name"]
            write_target(
                db,
                read_unit(db, field, hike.id, locale),
                f"{name[:210]} · {date}",
                action="discovery_enrichment",
            )
