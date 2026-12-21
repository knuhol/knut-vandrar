"""Route countries use observed geometry and a lifecycle-specific snapshot."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from hashlib import sha256
from pathlib import Path
from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from knut_vandrar_backend.hikes.route_countries import refresh_route_countries
from knut_vandrar_backend.maps.route_countries import point_country, route_countries
from knut_vandrar_backend.media.storage import file_key, media_path
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike, HikeRouteCountries, HikeTranslation
from knut_vandrar_backend.models.location import HikingLocation, LocationCountry
from knut_vandrar_backend.models.tracking import (
    GarminPoint,
    GarminSettings,
    HikeMapShareFile,
    HikeNormalizedEvidence,
)
from knut_vandrar_backend.tracking.discovery import discover
from tests.helpers import _db_session
from tests.test_garmin_tracking import _fix, _kml
from tests.test_hike_imports import UNTIMED, draft
from tests.test_kv55_domain import GPX, file, location


def test_route_country_order_and_unknown_positions() -> None:
    storulvan = [12.3613, 63.169]
    trondheim = [10.3951, 63.4305]
    assert point_country(storulvan) == "SE"
    assert route_countries([trondheim, storulvan, trondheim]) == ["NO", "SE"]
    assert route_countries([[0, -40], [0, 100]]) == []
    assert route_countries([storulvan, [0, -40], storulvan]) == ["SE"]


def test_collection_reads_current_route_country_snapshot(
    editor_client: TestClient,
) -> None:
    now = datetime.now(UTC)
    location_id = UUID(location(editor_client))
    with _db_session(editor_client) as db:
        hike = Hike(
            location_id=location_id,
            status=HikeStatus.PLANNED,
            published=True,
            translations=[
                HikeTranslation(
                    locale_code="en",
                    title="Route flags",
                    slug="route-flags",
                    summary_markdown="Route evidence",
                )
            ],
        )
        db.add(hike)
        db.flush()
        hike_id = hike.id
        db.add(
            HikeRouteCountries(
                hike_id=hike_id,
                status=hike.status,
                country_codes=["SE", "NO"],
                hike_updated_at=hike.updated_at,
                checked_at=now,
            )
        )
        db.commit()

    endpoint = "/api/hikes/collection?locale=en"
    assert editor_client.get(endpoint).json()[0]["country_codes"] == ["SE", "NO"]

    with _db_session(editor_client) as db:
        persisted = db.get(Hike, hike_id)
        assert persisted is not None
        persisted.status = HikeStatus.ONGOING
        persisted.updated_at = now + timedelta(seconds=1)
        db.commit()

    assert editor_client.get(endpoint).json()[0]["country_codes"] == []

    with _db_session(editor_client) as db:
        db.get_one(HikingLocation, location_id).published = True
        assert refresh_route_countries(db, now + timedelta(seconds=2)) == 1
        db.commit()
        snapshot = db.get(HikeRouteCountries, hike_id)
        assert snapshot and snapshot.status == "ongoing"
        assert snapshot.country_codes == []

    assert editor_client.get(endpoint).json()[0]["country_codes"] == ["SE"]


@pytest.mark.parametrize(
    "location_countries, has_endpoints, expected",
    [
        (["SE"], False, ["SE"]),
        (["SE", "NO"], False, []),
        (["SE", "NO"], True, ["SE", "NO"]),
    ],
)
def test_manual_draft_country_sources(
    editor_client: TestClient,
    location_countries: list[str],
    has_endpoints: bool,
    expected: list[str],
) -> None:
    place = editor_client.post(
        "/api/locations",
        json={"source": {"name": "Test trail"}, "country_codes": location_countries},
    )
    assert place.is_success, place.text
    hike_id = UUID(draft(editor_client, place.json()["id"], status="completed")["id"])
    with _db_session(editor_client) as db:
        hike = db.get_one(Hike, hike_id)
        if has_endpoints:
            hike.start_longitude, hike.start_latitude = Decimal("12.3613"), Decimal("63.169")
            hike.end_longitude, hike.end_latitude = Decimal("10.3951"), Decimal("63.4305")
        db.flush()
        assert refresh_route_countries(db, datetime.now(UTC)) == 1
        db.commit()

    [item] = editor_client.get("/api/hikes/collection-drafts?locale=cs").json()
    assert item["country_codes"] == expected


def test_discovered_hike_uses_start_until_route_countries_are_available(
    editor_client: TestClient,
) -> None:
    start = _fix(0, 10.3951, lat=63.4305)
    with _db_session(editor_client) as db:
        hike = discover(db, GarminSettings(), start)
        hike_id = hike.id
        db.commit()

    endpoint = "/api/hikes/collection?locale=cs"
    [item] = editor_client.get(endpoint).json()
    assert item["country_codes"] == ["NO"]
    assert item["start"] == [10.3951, 63.4305]

    finish = _fix(60, 12.3613, lat=63.169)
    with _db_session(editor_client) as db:
        for fix in (start, finish):
            db.add(
                GarminPoint(
                    hike_id=hike_id,
                    source_id=fix.source_id,
                    recorded_at=fix.recorded_at,
                    retrieved_at=fix.retrieved_at,
                    data=fix.data,
                )
            )
        db.flush()
        assert refresh_route_countries(db, finish.recorded_at) == 1
        db.commit()

    [item] = editor_client.get(endpoint).json()
    assert item["country_codes"] == ["NO", "SE"]


@pytest.mark.parametrize(
    "recording, expected", [(None, ["SE"]), ([10.3951, 63.4305], ["NO"]), ([0, 0], [])]
)
def test_completed_route_countries_use_the_template_only_without_actual_positions(
    editor_client: TestClient, recording: list[float] | None, expected: list[str]
) -> None:
    recorded = None
    if recording is not None:
        lon, lat = recording
        content = UNTIMED.replace(
            b'lat="59" lon="15"', f'lat="{lat}" lon="{lon}"'.encode()
        ).replace(b'lat="59.01" lon="15"', f'lat="{lat + 0.01}" lon="{lon}"'.encode())
        recorded = file(content)

    place = location(editor_client)
    with _db_session(editor_client) as db:
        db.add(LocationCountry(location_id=UUID(place), country_code="NO"))
        db.commit()

    hike = draft(
        editor_client,
        place,
        status="completed",
        template={
            "mode": "custom",
            "direction": "forward",
            "orientation": "preserve",
            "planning": file(GPX),
        },
        recorded=recorded,
    )
    with _db_session(editor_client) as db:
        assert refresh_route_countries(db, datetime.now(UTC)) == 1
        db.commit()

    collection = editor_client.get("/api/hikes/collection-drafts?locale=cs")
    assert collection.is_success, collection.text
    result = next(item for item in collection.json() if item["id"] == hike["id"])
    assert result["country_codes"] == expected


@pytest.mark.parametrize("replacement", [None, b"<kml>"])
def test_unreadable_tracking_file_falls_back_to_the_template(
    editor_client: TestClient, tmp_path: Path, replacement: bytes | None
) -> None:
    hike = draft(
        editor_client,
        location(editor_client),
        status="completed",
        template={
            "mode": "custom",
            "direction": "forward",
            "orientation": "preserve",
            "planning": file(GPX),
        },
        mapshare=file(_kml(_fix(0, 10.3951, lat=63.4305)), "trondheim.kml"),
    )
    hike_id = UUID(hike["id"])
    now = datetime.now(UTC)
    with _db_session(editor_client) as db:
        assert refresh_route_countries(db, now) == 1
        db.flush()
        snapshot = db.get_one(HikeRouteCountries, hike_id)
        assert snapshot.country_codes == ["NO"]
        tracking = db.get_one(HikeMapShareFile, hike_id)
        path = media_path(tmp_path / "media", file_key(tracking.digest, kind="mapshare"))
        if replacement is None:
            path.unlink()
        else:
            path.write_bytes(replacement)

        assert refresh_route_countries(db, now + timedelta(days=2)) == 1
        assert snapshot.country_codes == ["SE"]


def test_eligible_tracking_positions_win_when_legacy_recording_is_outside_the_window(
    editor_client: TestClient, tmp_path: Path
) -> None:
    hike = draft(
        editor_client,
        location(editor_client),
        status="completed",
        template={
            "mode": "custom",
            "direction": "forward",
            "orientation": "preserve",
            "planning": file(GPX),
        },
    )
    raw = (
        b'{"source":"recorded","version":1}\n'
        b'{"data":{"coordinates":[15,59],"valid":true},"recorded_at":"2020-06-02T09:00:00+00:00",'
        b'"retrieved_at":null,"source_id":"recorded:sample"}\n'
    )
    digest = sha256(raw).hexdigest()
    recording = media_path(tmp_path / "media", file_key(digest, kind="legacy-evidence"))
    recording.parent.mkdir(parents=True, exist_ok=True)
    recording.write_bytes(raw)
    hike_id = UUID(hike["id"])
    now = datetime.now(UTC)
    with _db_session(editor_client) as db:
        saved = db.get_one(Hike, hike_id)
        saved.actual_start_at = now - timedelta(hours=2)
        saved.actual_end_at = now
        db.add(HikeNormalizedEvidence(hike_id=hike_id, source="recorded", digest=digest))
        point = _fix(0, 10.3951, lat=63.4305)
        db.add(
            GarminPoint(
                hike_id=hike_id,
                source_id=point.source_id,
                recorded_at=now - timedelta(hours=1),
                retrieved_at=now,
                data=point.data,
            )
        )
        db.flush()
        assert refresh_route_countries(db, now) == 1
        db.flush()
        snapshot = db.get_one(HikeRouteCountries, hike_id)
        assert snapshot.country_codes == ["NO"]
