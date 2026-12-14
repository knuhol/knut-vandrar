"""Match overnight locations to accommodation POIs in OpenFreeMap tiles."""

import logging
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from urllib.error import HTTPError

from sqlalchemy import and_, case, cast, func, or_, select, text, update
from sqlalchemy.dialects.postgresql import JSONB

from knut_vandrar_backend.database.session import SessionLocal
from knut_vandrar_backend.hikes.automation import protected
from knut_vandrar_backend.models.enums import AccommodationType
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.overnight import OvernightLookup, OvernightStay
from knut_vandrar_backend.overnights.location import (
    LOCATION_RETRY_INTERVAL,
    check_location,
)
from knut_vandrar_backend.overnights.poi import (
    AccommodationMatch,
    accommodation_cache_prefix,
    match_accommodation,
)
from knut_vandrar_backend.overnights.service import (
    ACCOMMODATION_LOOKUP_BACKOFF,
    location_key,
    project_stay_to_land,
    refresh_accommodation,
    reviewed_nights,
    save_accommodation_lookup,
)
from knut_vandrar_backend.tracking.garmin import utc

logger = logging.getLogger(__name__)
LOCK_ID = 675_282_016
BATCH_SIZE = 12
REQUEST_INTERVAL = timedelta(minutes=15)


def lookup(
    coordinates: Sequence[tuple[float, float]],
) -> list[AccommodationMatch | None]:
    results: list[AccommodationMatch | None] = []
    failures = set()
    for latitude, longitude in coordinates:
        try:
            results.append(match_accommodation(latitude, longitude))
        except (OSError, ValueError, TypeError, AttributeError, KeyError, IndexError) as error:
            if isinstance(error, HTTPError):
                failures.add(str(error.code))
            else:
                failures.add(type(error).__name__)

            results.append(None)
    if failures:
        logger.warning(
            "OpenFreeMap accommodation lookup will retry (%s)", ", ".join(sorted(failures))
        )

    return results


def enrich_next() -> None:
    now = datetime.now(UTC)
    with SessionLocal.begin() as db:
        if not db.scalar(text("SELECT pg_try_advisory_xact_lock(:key)"), {"key": LOCK_ID}):
            return

        location_checks = (
            select(OvernightStay)
            .where(
                OvernightStay.deleted.is_(False),
                or_(
                    OvernightStay.location_status == "unverified",
                    and_(OvernightStay.location_status == "water", OvernightStay.manual.is_(False)),
                ),
                or_(
                    OvernightStay.location_checked_at.is_(None),
                    OvernightStay.location_checked_at <= now - LOCATION_RETRY_INTERVAL,
                ),
            )
            .order_by(OvernightStay.location_checked_at.nulls_first(), OvernightStay.id)
            .with_for_update(skip_locked=True)
            .limit(BATCH_SIZE)
        )
        for stay in db.scalars(location_checks):
            stay.location_status = check_location(stay.latitude, stay.longitude, now)
            stay.location_checked_at = now
            if (
                stay.location_status == "water"
                and not stay.manual
                and not reviewed_nights(stay)
                and not protected(stay, "overnight_coordinates")
            ):
                hike = db.get(Hike, stay.hike_id)
                if hike is not None:
                    projected = project_stay_to_land(db, hike, [stay.longitude, stay.latitude], now)
                    if projected is not None:
                        stay.longitude, stay.latitude = projected
                        stay.location_status = "land"
            if (
                not stay.manual
                and "accommodation" not in (stay.automation or {})
                and not protected(stay, "accommodation")
            ):
                refresh_accommodation(db, stay, now)

        db.flush()

        key = OvernightStay.enrichment_key
        cache_prefix = accommodation_cache_prefix()
        candidates = (
            OvernightStay.deleted.is_(False),
            OvernightStay.manual.is_(False),
            OvernightStay.automation["accommodation"]["enabled"].as_boolean().is_(None),
            OvernightStay.location_status == "land",
            func.jsonb_path_exists(
                cast(OvernightStay.field_nights, JSONB), "$.*.reviewed_at"
            ).is_not(True),
        )
        # Recompute legacy keys from the stored coordinates, including pre-OpenFreeMap keys.
        outdated = select(OvernightStay).where(
            *candidates, key.is_not(None), ~key.startswith(cache_prefix)
        )
        for stay in db.scalars(
            outdated.order_by(OvernightStay.id).with_for_update(skip_locked=True).limit(BATCH_SIZE)
        ):
            stay.enrichment_key = location_key(stay.longitude, stay.latitude)

        db.flush()

        eligible = (*candidates, key.startswith(cache_prefix))
        last = db.scalar(
            select(OvernightLookup)
            .where(OvernightLookup.key.startswith(cache_prefix))
            .order_by(OvernightLookup.checked_at.desc(), OvernightLookup.failed.desc())
            .limit(1)
        )

        interval = REQUEST_INTERVAL
        if last is not None and last.failed:
            interval = ACCOMMODATION_LOOKUP_BACKOFF

        if last is None or now - utc(last.checked_at) >= interval:
            pending = db.execute(
                select(
                    OvernightStay.enrichment_key, OvernightStay.latitude, OvernightStay.longitude
                )
                .outerjoin(OvernightLookup, OvernightLookup.key == OvernightStay.enrichment_key)
                .where(
                    *eligible,
                    or_(
                        OvernightLookup.key.is_(None),
                        and_(
                            OvernightLookup.failed.is_(True),
                            OvernightLookup.checked_at <= now - ACCOMMODATION_LOOKUP_BACKOFF,
                        ),
                    ),
                )
                .group_by(
                    OvernightStay.enrichment_key, OvernightStay.latitude, OvernightStay.longitude
                )
                .order_by(func.max(OvernightStay.arrival_at).desc(), OvernightStay.enrichment_key)
                .limit(BATCH_SIZE)
            ).all()
            results = lookup([(latitude, longitude) for _, latitude, longitude in pending])
            for (pending_key, _, _), match in zip(pending, results, strict=True):
                if pending_key is not None:
                    save_accommodation_lookup(db, pending_key, match, now)

        # Older cached shelter matches may still carry their automatic paid classification.
        cached_type = case(
            (
                OvernightLookup.accommodation_type == AccommodationType.RENTAL_WILDERNESS_HUT,
                AccommodationType.SHELTER,
            ),
            else_=OvernightLookup.accommodation_type,
        )
        # Also catch a stay inserted concurrently with a cache write.
        db.execute(
            update(OvernightStay)
            .where(
                *eligible,
                OvernightStay.enrichment_key == OvernightLookup.key,
                OvernightLookup.failed.is_(False),
                or_(
                    OvernightStay.accommodation_type.is_distinct_from(cached_type),
                    OvernightStay.name.is_distinct_from(OvernightLookup.name),
                ),
            )
            .values(accommodation_type=cached_type, name=OvernightLookup.name)
        )
