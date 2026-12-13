"""Shared elevation measurement, Plotaroute stage totals and selective reconciliation."""

import json
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import TypedDict, cast
from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from knut_vandrar_backend.hikes.automation import protect
from knut_vandrar_backend.hikes.metrics import refresh_hike_metrics
from knut_vandrar_backend.main import app
from knut_vandrar_backend.maps.elevation import ascent
from knut_vandrar_backend.maps.progress import geometry_metrics
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.track import TrackRoute
from knut_vandrar_backend.tracking.garmin import Fix
from knut_vandrar_backend.tracking.routes import compiled_route
from knut_vandrar_backend.tracking.statistics import observation_metrics
from knut_vandrar_backend.tracks.source_metrics import supplied_stage_metrics
from tests.test_hike_imports import archive, draft
from tests.test_kv55_domain import file, location


def test_noise_and_sustained_climbs_use_the_investigated_threshold() -> None:
    assert ascent([100, 102, 99.9, 102.8, 100]) == 0
    assert ascent([100, 102, 104, 106]) == 6
    assert ascent([10, 13, 10, 12.9, 10, 13, 10]) == 6
    assert ascent([10, 13, 11, 16, 13, 16]) == 9
    lines: list[list[list[float]]] = [[[15, 59, z] for z in [100, 106, 104, 112, 108, 117]]]
    forward = geometry_metrics(lines).elevation
    reverse = geometry_metrics([lines[0][::-1]]).elevation
    assert (forward.ascent, forward.descent) == (reverse.descent, reverse.ascent)


def test_missing_elevation_and_segment_break_do_not_create_climbs() -> None:
    geometry: list[list[list[float]]] = [
        [[15, 59, 0], [15.01, 59, 2]],
        [[15.02, 59, 50], [15.03, 59, 52]],
    ]
    assert geometry_metrics(geometry).elevation.ascent == 0
    geometry[0].append([15.015, 59])
    geometry[0].extend([[15.016, 59, 100], [15.018, 59, 104]])
    out = geometry_metrics(geometry)
    assert not out.complete_elevation
    assert out.elevation.ascent == 4


def test_tracking_elevation_uses_fix_pair_discontinuities() -> None:
    start = datetime(2026, 6, 1, tzinfo=UTC)
    samples = [
        (0, 0, "a"),
        (10, 2, "a"),
        (20, 100, "b"),
        (30, 102, "b"),
        (4000, 200, "b"),
        (4010, 204, "b"),
    ]
    fixes = [
        Fix(
            str(t),
            start + timedelta(seconds=t),
            None,
            {
                "coordinates": [15, 59],
                "recording_segment": segment,
                "elevation": z,
            },
        )
        for t, z, segment in samples
    ]
    assert observation_metrics(fixes) == (0, 4, 0)
    fixes[-1].data.pop("elevation")
    assert observation_metrics(fixes) == (0, None, None)


def test_source_metric_validation_and_geometry_binding() -> None:
    metadata = {"Distance": "2 mi", "Ascent": "30 ft (15 ft per mi)", "Descent": "NaN m"}
    row = TrackRoute(digest="original", details={"source": metadata, "source_digest": "original"})
    metrics = supplied_stage_metrics(row, reversed_file=True)
    assert metrics.distance == pytest.approx(3218.688)
    assert metrics.descent == pytest.approx(9.144)
    assert metrics.ascent is None
    row.digest = "replacement"
    fallback = supplied_stage_metrics(row, reversed_file=False)
    assert (fallback.distance, fallback.ascent, fallback.descent) == (None, None, None)


def geometry(name: str, longitude: float) -> bytes:
    return f'''<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1">
      <trk><name>{name}</name><trkseg>
        <trkpt lat="59" lon="{longitude}"><ele>100</ele></trkpt>
        <trkpt lat="59" lon="{longitude + 0.01}"><ele>108</ele></trkpt>
      </trkseg></trk></gpx>'''.encode()


class StageResponse(TypedDict):
    id: str


class TemplateResponse(TypedDict):
    id: str
    stages: list[StageResponse]


def template(client: TestClient, place: str, orientation: str) -> TemplateResponse:
    names = ["Example 1", "Example 2"]
    files = [
        (f"{index}.gpx", geometry(name, 15 + index * 0.01)) for index, name in enumerate(names)
    ]
    metadata = [
        {"Distance": "10 km", "Ascent": "310 m", "Descent": "220 m"},
        {"Distance": "12 km", "Ascent": "150 m", "Descent": "invalid"},
    ]
    manifest = {
        "format": "knut-vandrar-plotaroute",
        "version": 1,
        "collection": {
            "id": "123",
            "url": "https://www.plotaroute.com/routecollection/123",
            "name": "Example traverse",
            "route_names": names,
        },
        "routes": [
            {
                "source_id": str(index + 1),
                "source_order": index,
                "filename": files[index][0],
                "metadata": {"RouteName": name, **metadata[index]},
            }
            for index, name in enumerate(names)
        ],
    }
    created = client.post(
        "/api/track-collections",
        json={
            "location_id": place,
            "orientation": orientation,
            "file": file(
                archive(("manifest.json", json.dumps(manifest).encode()), *files), "route.zip"
            ),
        },
    )
    assert created.is_success, created.text

    return cast(TemplateResponse, created.json())


@pytest.mark.parametrize(
    ("orientation", "direction", "expected"),
    [
        ("preserve", "forward", (460, 220)),
        ("reverse", "forward", (220, 460)),
        ("reverse", "backward", (460, 220)),
    ],
)
def test_planned_metadata_matches_oriented_stage_totals(
    editor_client: TestClient, orientation: str, direction: str, expected: tuple[int, int]
) -> None:
    place = location(editor_client)
    plan = template(editor_client, place, orientation)
    created = draft(
        editor_client,
        place,
        status="planned",
        template={
            "mode": "existing",
            "template_id": plan["id"],
            "direction": direction,
        },
    )
    with app.state.testing_session_local() as db:
        route = compiled_route(db, db.get_one(Hike, UUID(created["id"])))
        assert (
            route.planned_distance_metres,
            route.planned_ascent_metres,
            route.planned_descent_metres,
        ) == (
            22000,
            *expected,
        )
        assert sum(stage.distance_metres for stage in route.stages) == 22000
        assert sum(stage.ascent_metres or 0 for stage in route.stages) == expected[0]
        assert sum(stage.descent_metres or 0 for stage in route.stages) == expected[1]


def test_clipped_geometry_uses_hysteresis_and_complete_stage_totals_independently(
    editor_client: TestClient,
) -> None:
    place = location(editor_client)
    plan = template(editor_client, place, "preserve")
    created = draft(
        editor_client,
        place,
        status="planned",
        template={
            "mode": "existing",
            "template_id": plan["id"],
            "direction": "forward",
        },
    )
    with app.state.testing_session_local.begin() as db:
        hike = db.get_one(Hike, UUID(created["id"]))
        hike.status = HikeStatus.ABORTED
        hike.stop_stage = UUID(plan["stages"][1]["id"])
        hike.stop_latitude = Decimal("59")
        hike.stop_longitude = Decimal("15.015")
        route = compiled_route(db, hike)
        assert 10000 < (route.planned_distance_metres or 0) < 11000
        assert route.planned_ascent_metres == pytest.approx(314)
        assert route.planned_descent_metres == 220
        hike.stop_longitude = Decimal("15.02")
        route = compiled_route(db, hike)
        assert route.planned_distance_metres == 22000
        assert route.planned_ascent_metres == 460
        hike.stop_longitude = Decimal("15.015")
        hike.start_stage = hike.end_stage = hike.stop_stage
        route = compiled_route(db, hike)
        assert (route.planned_distance_metres or 0) < 1000
        assert route.planned_ascent_metres == pytest.approx(4)
        protect(hike, "distance")
        hike.distance_km = Decimal("42")
        refresh_hike_metrics(db, hike, datetime.now(UTC))
        assert hike.distance_km == Decimal("42")
        assert hike.ascent_m == 4
        assert hike.automation["distance"]["source"] == "manual"
        assert hike.automation["ascent"]["alternatives"] == {"planned": [4]}
    with app.state.testing_session_local() as db:
        assert db.get_one(Hike, UUID(created["id"])).distance_km == Decimal("42")


def test_replacing_geometry_retires_authority_but_preserves_original_metadata(
    editor_client: TestClient,
) -> None:
    place = location(editor_client)
    plan = template(editor_client, place, "preserve")
    stage = plan["stages"][0]["id"]
    path = f"/api/track-collections/{plan['id']}/stages/{stage}/geometry"
    replaced = editor_client.put(path, json=file(geometry("Replacement", 17)))
    assert replaced.is_success, replaced.text
    with app.state.testing_session_local() as db:
        row = db.get_one(TrackRoute, UUID(stage))
        assert row.details["source"]["Distance"] == "10 km"
        assert supplied_stage_metrics(row, reversed_file=False).distance is None
