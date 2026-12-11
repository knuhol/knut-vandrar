"""Stage boundaries, simulated tracking, and durable editorial corrections."""

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from knut_vandrar_backend.api import tracking
from knut_vandrar_backend.main import app
from knut_vandrar_backend.models.enums import HikeStatus, RouteDirection
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.stage import StageCompletion
from knut_vandrar_backend.models.track import TrackCollection, TrackRoute
from knut_vandrar_backend.models.tracking import GarminPoint
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.stages.service import reconcile
from knut_vandrar_backend.tracking import routes
from knut_vandrar_backend.tracks.gpx import store, track_path
from scripts.transfer_kv55 import protect_archived_stage_result
from tests.test_garmin_tracking import START, _fix, _kml


def seed(root: Path, *, single: bool = False) -> UUID:
    with app.state.testing_session_local.begin() as db:
        hike = Hike(status=HikeStatus.ONGOING, actual_start_at=START)
        db.add(hike)
        db.flush()
        collection = TrackCollection(hike_id=hike.id, source_id="fixture", name="Test collection")
        db.add(collection)
        db.flush()
        hike.track_collection_id = collection.id
        hike.route_direction = RouteDirection.FORWARD
        boundaries = [15, 15.024] if single else [15.0, 15.006, 15.012, 15.024]
        for index, (start, end) in enumerate(zip(boundaries, boundaries[1:], strict=False)):
            # The middle stage file runs opposite to the other stages.
            a, b = (end, start) if index == 1 else (start, end)
            data = f"""<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1"><trk>
            <trkseg><trkpt lat="59" lon="{a}"><ele>100</ele></trkpt>
            <trkpt lat="59" lon="{(a + b) / 2}"><ele>130</ele></trkpt>
            <trkpt lat="59" lon="{b}"><ele>120</ele></trkpt></trkseg></trk></gpx>"""
            db.add(
                TrackRoute(
                    collection_id=collection.id,
                    source_id=str(index),
                    position=index,
                    reverse_geometry=index == 1,
                    digest=store(root, data.encode()),
                    details={
                        "stage": str(index + 1),
                        "start": "South",
                        "end": "North",
                    },
                )
            )
        return UUID(str(hike.id))


def test_stage_results_survive_missing_and_restored_route_media(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    hike_id = seed(tmp_path)
    monkeypatch.setattr(routes, "settings", replace(settings, media_root=tmp_path))
    date_only = START.date()
    manual_time = START + timedelta(minutes=45)
    retained_time = START + timedelta(minutes=90)
    with app.state.testing_session_local.begin() as db:
        hike = db.get(Hike, hike_id)
        assert hike is not None
        tracks = db.scalars(
            select(TrackRoute)
            .where(TrackRoute.collection_id == hike.track_collection_id)
            .order_by(TrackRoute.position)
        ).all()
        first, second, third = track_ids = [track.id for track in tracks]
        missing_asset = track_path(tmp_path, tracks[0].digest)
        db.add_all(
            [
                StageCompletion(
                    hike_id=hike_id,
                    track_id=first,
                    override_status="completed",
                    completion_documented=True,
                    override_date=date_only,
                ),
                StageCompletion(
                    hike_id=hike_id,
                    track_id=second,
                    override_status="completed",
                    completion_documented=True,
                    override_at=manual_time,
                ),
                StageCompletion(hike_id=hike_id, track_id=third, automatic_at=retained_time),
            ]
        )

    contents = missing_asset.read_bytes()
    missing_asset.unlink()
    path = f"/api/hikes/{hike_id}/stages"
    missing = editor_client.get(path)
    assert missing.status_code == 404
    assert missing.json()["detail"] == "Planned route unavailable"
    missing_asset.write_bytes(contents)

    response = editor_client.get(path)
    assert response.status_code == 200
    stages = response.json()
    assert [stage["track_id"] for stage in stages] == [str(track_id) for track_id in track_ids]
    assert all(stage["status"] == "completed" for stage in stages)
    assert stages[0]["override"] == {
        "status": "completed",
        "completion_documented": True,
        "completion_date": date_only.isoformat(),
        "completion_at": None,
    }
    assert stages[0]["completion_date"] == date_only.isoformat()
    assert stages[0]["completion_at"] is None
    assert stages[1]["override"]["status"] == "completed"
    assert stages[1]["override"]["completion_date"] is None
    assert datetime.fromisoformat(stages[1]["override"]["completion_at"]) == manual_time
    assert datetime.fromisoformat(stages[1]["completion_at"]) == manual_time
    assert stages[2]["override"]["status"] is None
    assert stages[2]["automatic_source"] is None
    assert datetime.fromisoformat(stages[2]["completion_at"]) == retained_time


@pytest.mark.parametrize(
    ("hike_status", "expected_status"),
    [("aborted", "pending"), ("completed", "completed")],
)
def test_archived_stage_without_time_preserves_legacy_status(
    hike_status: str, expected_status: str
) -> None:
    stage = {
        "automatic_at": None,
        "override_status": None,
        "override_date": None,
        "override_at": None,
    }
    protect_archived_stage_result(stage, hike_status)
    assert stage == {
        "automatic_at": None,
        "override_status": expected_status,
        "override_date": None,
        "override_at": None,
    }


def test_archived_stage_protection_survives_recalculation_until_reenabled(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    hike_id = seed(tmp_path)
    monkeypatch.setattr(routes, "settings", replace(settings, media_root=tmp_path))
    path = f"/api/hikes/{hike_id}/stages"
    first, second, third = editor_client.get(path).json()
    historical_time = START + timedelta(minutes=45)
    historical_date = START.date() - timedelta(days=1)
    legacy: list[dict[str, Any]] = [
        {
            "hike_id": hike_id,
            "track_id": UUID(first["track_id"]),
            "automatic_at": historical_time,
            "override_status": None,
            "override_date": None,
            "override_at": None,
        },
        {
            "hike_id": hike_id,
            "track_id": UUID(second["track_id"]),
            "automatic_at": None,
            "override_status": "completed",
            "override_date": historical_date,
            "override_at": None,
        },
    ]
    explicit_override = legacy[1].copy()
    with app.state.testing_session_local.begin() as db:
        hike = db.get(Hike, hike_id)
        assert hike is not None
        hike.status = HikeStatus.COMPLETED
        for row in legacy:
            protect_archived_stage_result(row, "completed")
            db.add(StageCompletion(**row, completion_documented=True))
    assert legacy[1] == explicit_override
    initial = editor_client.get(path).json()
    assert initial[0]["automatic_at"] is None
    assert datetime.fromisoformat(initial[0]["completion_at"]) == historical_time
    assert initial[1]["completion_date"] == historical_date.isoformat()
    assert initial[2]["track_id"] == third["track_id"]
    assert initial[2]["override"]["status"] is None

    with app.state.testing_session_local.begin() as db:
        hike = db.get(Hike, hike_id)
        assert hike is not None
        route = routes.compiled_route(db, hike)
        reconcile(db, hike, route, [_fix(0, 15), _fix(15, 15.014)], [], "live")
    recalculated = editor_client.get(path).json()
    assert [stage["override"] for stage in recalculated] == [stage["override"] for stage in initial]
    assert datetime.fromisoformat(recalculated[0]["completion_at"]) == historical_time
    assert recalculated[1]["completion_date"] == historical_date.isoformat()
    assert recalculated[0]["automatic_source"] == "recorded"

    stage_path = f"{path}/{first['track_id']}"
    reenabled = editor_client.patch(
        stage_path,
        json={
            "changes": [
                {"path": ["completion_documented"], "before": True, "value": False},
                {"path": ["completion_at"], "before": initial[0]["completion_at"], "value": None},
            ]
        },
    )
    assert reenabled.status_code == 200
    assert reenabled.json()["override"]["completion_documented"] is False
    assert reenabled.json()["automatic_source"] == "recorded"
    assert datetime.fromisoformat(reenabled.json()["completion_at"]) == START + timedelta(
        minutes=15
    )


def test_replay_crosses_multiple_stages_and_ignores_missing_fixes(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    hike_id = seed(tmp_path)
    monkeypatch.setattr(routes, "settings", replace(settings, media_root=tmp_path))
    fixture = tmp_path / str(hike_id) / "replay.kml"
    fixture.parent.mkdir()
    fixture.write_bytes(
        _kml(_fix(0, 15), _fix(5, 15.020, lat=59.1), _fix(15, 15.014), _fix(1500, 15.024))
    )
    monkeypatch.setattr(
        tracking,
        "settings",
        replace(
            settings,
            deployment_environment="local",
            replay_root=tmp_path,
        ),
    )

    prefix = f"/api/hikes/{hike_id}"
    initial = editor_client.get(f"{prefix}/planned-map").json()
    stages = initial["stages"]
    assert [stage["number"] for stage in stages] == ["1", "2", "3"]
    assert stages[1]["start"] == "South"
    assert stages[1]["end"] == "North"
    assert stages[1]["ascent_metres"] == 10
    assert stages[1]["descent_metres"] == 30
    assert "override" not in stages[0]
    assert "automatic_date" not in stages[0]

    def statuses(minute: int) -> list[tuple[str | None, str | None]]:
        at = (START + timedelta(minutes=minute)).isoformat()
        response = editor_client.get(f"{prefix}/tracking-replay", params={"at": at})
        assert response.is_success
        by_id = response.json()["progress"]["stage_statuses"]
        assert all(
            "override" not in item and "automatic_date" not in item for item in by_id.values()
        )
        return [
            (by_id[stage["track_id"]]["completion_date"], by_id[stage["track_id"]]["completion_at"])
            for stage in stages
        ]

    first = ("2026-09-17", "2026-09-17T10:45:00Z")
    assert statuses(10) == [(None, None)] * 3
    assert statuses(20) == [first, first, (None, None)]
    assert statuses(1500) == [first, first, ("2026-09-18", "2026-09-18T11:30:00Z")]
    assert editor_client.get(f"{prefix}/planned-map").json()["stages"] == stages
    with app.state.testing_session_local.begin() as db:
        hike = db.get(Hike, hike_id)
        assert hike
        hike.status = HikeStatus.COMPLETED

    opening = editor_client.get(f"{prefix}/tracking-replay").json()
    assert all(stage["status"] == "completed" for stage in opening["route"]["stages"])
    assert all(
        stage["status"] == "pending" for stage in opening["progress"]["stage_statuses"].values()
    )


def test_field_stage_summary_follows_canonical_results_and_recorded_distance(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    hike_id = seed(tmp_path)
    monkeypatch.setattr(routes, "settings", replace(settings, media_root=tmp_path))
    stage_path = f"/api/hikes/{hike_id}/stages"
    first, second, third = editor_client.get(stage_path).json()
    view = "/api/admin/field"
    initial = editor_client.get(view).json()["ongoing"]["stages"]
    assert initial["completed"] == 0 and initial["total"] == 3
    assert initial["recorded_km"] is None and initial["planned_km"] > 1
    assert initial["current"]["number"] == first["number"]
    assert (initial["current"]["start"], initial["current"]["end"]) == ("South", "North")
    assert editor_client.put(
        f"{stage_path}/{first['track_id']}", json={"status": "completed"}
    ).is_success
    with app.state.testing_session_local.begin() as db:
        for fix in (_fix(0, 15), _fix(10, 15.004)):
            db.add(
                GarminPoint(
                    hike_id=hike_id,
                    source_id=fix.source_id,
                    recorded_at=fix.recorded_at,
                    retrieved_at=fix.recorded_at,
                    data=fix.data,
                )
            )
    updated = editor_client.get(view).json()["ongoing"]["stages"]
    assert updated["completed"] == 1 and updated["total"] == 3
    assert updated["current"]["number"] == second["number"]
    assert (updated["current"]["start"], updated["current"]["end"]) == ("South", "North")
    assert 0 < updated["recorded_km"] < updated["planned_km"] == initial["planned_km"]

    with app.state.testing_session_local.begin() as db:
        hike = db.get(Hike, hike_id)
        assert hike and hike.track_collection_id
        hike.route_direction = RouteDirection.BACKWARD
        hike.start_stage, hike.end_stage = UUID(third["track_id"]), UUID(first["track_id"])
    reversed_view = editor_client.get(view).json()["ongoing"]["stages"]
    assert reversed_view["current"]["number"] == "3"
    assert (reversed_view["current"]["start"], reversed_view["current"]["end"]) == (
        "North",
        "South",
    )


def test_delayed_data_and_recalculation_preserve_manual_corrections(
    reader_client: TestClient,
    editor_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    hike_id = seed(tmp_path)
    monkeypatch.setattr(routes, "settings", replace(settings, media_root=tmp_path))
    prefix = f"/api/hikes/{hike_id}"
    assert reader_client.get(f"{prefix}/stages").status_code == 401
    first, second, _ = editor_client.get(f"{prefix}/stages").json()
    first_path = f"{prefix}/stages/{first['track_id']}"
    override = {"status": "pending"}
    assert editor_client.put(first_path, json={"status": "skipped"}).status_code == 422
    assert reader_client.put(first_path, json=override).status_code == 401
    assert editor_client.put(f"{prefix}/stages/{uuid4()}", json=override).status_code == 404
    assert (
        editor_client.put(
            first_path, json={**override, "automatic_at": "2026-09-16T23:45Z"}
        ).status_code
        == 422
    )
    assert (
        editor_client.put(
            first_path, json={"status": "completed", "completion_at": "9999-12-31T23:59:59Z"}
        ).status_code
        == 422
    )

    def apply_fixes(*minutes: int) -> None:
        with app.state.testing_session_local.begin() as db:
            hike = db.get(Hike, hike_id)
            assert hike
            route = routes.compiled_route(db, hike)
            fixes = [_fix(0, 15)]
            for minute in minutes:
                point = _fix(minute, 15.014)
                fixes.append(replace(point, retrieved_at=datetime(2026, 9, 21, tzinfo=UTC)))
            reconcile(db, hike, route, [], fixes, "live")

    apply_fixes(1500)
    second_path = f"{prefix}/stages/{second['track_id']}"
    assert editor_client.put(first_path, json=override).is_success
    assert editor_client.put(
        second_path, json={"status": "completed", "completion_date": "2026-09-16"}
    ).is_success
    apply_fixes(15, 1500)
    apply_fixes(15, 1500)
    from knut_vandrar_backend.hikes.reconcile import reconcile_hike

    before = editor_client.get(f"{prefix}/stages").json()
    assert before[0]["status"] == "pending"
    assert before[0]["automation"]["stage_status"]["enabled"] is False
    assert before[0]["automation"]["stage_completion"]["enabled"] is True
    assert datetime.fromisoformat(before[0]["completion_at"]) == START + timedelta(minutes=15)
    assert before[1]["completion_date"] == "2026-09-16"
    assert editor_client.get(f"{prefix}/planned-map").json()["stages"][0]["completion_date"] is None

    with app.state.testing_session_local.begin() as db:
        assert db.query(StageCompletion).count() == 2
        hike = db.get_one(Hike, hike_id)
        hike.status = HikeStatus.COMPLETED
        hike.published = False
        # Shared lifecycle reconciliation also resolves protected Pending without media.
        reconcile_hike(db, hike, START, resolve_place=False)
    completed = editor_client.get(f"{prefix}/stages").json()
    assert all(stage["status"] == "completed" for stage in completed)
    assert all("stage_status" not in stage["automation"] for stage in completed)
    assert completed[0]["override"]["status"] == "completed"
    assert completed[1]["completion_date"] == "2026-09-16"
    assert completed[2]["completion_date"] is completed[2]["completion_at"] is None
    assert editor_client.put(first_path, json={"status": "pending"}).status_code == 422
    assert (
        editor_client.patch(
            first_path,
            json={
                "changes": [
                    {"path": ["status"], "before": "completed", "value": "pending"},
                ]
            },
        ).status_code
        == 422
    )

    timestamp = "2026-09-16T23:45:00Z"
    for invalid in (
        {"status": "skipped", "completion_at": timestamp},
        {"completion_at": "2026-09-16T23:45:00"},
        {"completion_date": "2026-09-17", "completion_at": timestamp},
    ):
        assert editor_client.put(second_path, json=invalid).status_code == 422

    result = editor_client.put(second_path, json={"completion_at": timestamp})
    assert result.is_success, result.text
    assert result.json()["override"]["completion_at"] == timestamp
    assert result.json()["completion_date"] == "2026-09-17"
    apply_fixes(15, 1500)
    public = editor_client.get(f"{prefix}/planned-map").json()["stages"]
    assert public[1]["completion_at"] == timestamp
    assert public[1]["completion_date"] == "2026-09-17"
    assert public[0]["completion_at"] == _fix(15, 15.014).recorded_at.isoformat().replace(
        "+00:00", "Z"
    )
    bulk = editor_client.put(f"{prefix}/stages/automation", json={"enabled": False}).json()
    assert [stage["override"]["status"] for stage in bulk] == ["completed", "completed", None]
    assert all(stage["override"]["completion_documented"] for stage in bulk)
    bulk = editor_client.put(f"{prefix}/stages/automation", json={"enabled": True}).json()
    assert all(not stage["override"]["completion_documented"] for stage in bulk)
    assert bulk[1]["completion_at"] == public[0]["completion_at"]

    saved = editor_client.put(second_path, json={"completion_at": timestamp}).json()
    assert saved["automation"]["stage_completion"]["enabled"] is False
    with app.state.testing_session_local.begin() as db:
        db.get_one(Hike, hike_id).status = HikeStatus.ABORTED
    restored = editor_client.put(second_path, json={"status": None}).json()
    assert restored["automation"]["stage_status"]["enabled"] is True
    assert restored["completion_at"] == timestamp
    restored = editor_client.put(second_path, json={"completion_documented": False}).json()
    assert restored["automation"]["stage_status"]["enabled"] is True
    assert datetime.fromisoformat(restored["completion_at"]) == START + timedelta(minutes=15)


def test_standalone_gpx_keeps_route_without_stage_data(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    hike_id = seed(tmp_path, single=True)
    monkeypatch.setattr(routes, "settings", replace(settings, media_root=tmp_path))
    prefix = f"/api/hikes/{hike_id}"
    planned = editor_client.get(f"{prefix}/planned-map").json()
    assert len(planned["lines"]) == 1
    assert planned["total"] > 0
    assert planned["stages"] == []
    assert len(editor_client.get(f"{prefix}/stages").json()) == 1
    overview = editor_client.get("/api/admin/field").json()["ongoing"]["stages"]
    assert overview["total"] == 1 and overview["current"] is not None
    assert overview["planned_km"] == planned["total"] / 1000


@pytest.mark.parametrize(
    ("direction", "bounds", "identifiers", "expected"),
    [
        (RouteDirection.FORWARD, None, ("27A", "27B", "30:2"), ("27A", "30:2")),
        (RouteDirection.BACKWARD, None, ("27A", "27B", "30:2"), ("30:2", "27A")),
        (RouteDirection.FORWARD, (1, 2), ("27A", "30:1", "30:2"), ("30:1", "30:2")),
        (RouteDirection.BACKWARD, (2, 1), ("27A", "30:1", "30:2"), ("30:2", "30:1")),
        (RouteDirection.FORWARD, None, (None, "27B", "30:2"), (None, "30:2")),
        (RouteDirection.FORWARD, (0, 0), ("27A", "27B", "30:2"), (None, None)),
        (RouteDirection.FORWARD, None, ("27A",), (None, None)),
    ],
)
def test_public_stage_boundaries_match_oriented_route(
    reader_client: TestClient,
    editor_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    direction: RouteDirection,
    bounds: tuple[int, int] | None,
    identifiers: tuple[str | None, ...],
    expected: tuple[str | None, str | None],
) -> None:
    from knut_vandrar_backend.models.hike import HikeTranslation

    hike_id = seed(tmp_path, single=len(identifiers) == 1)
    monkeypatch.setattr(routes, "settings", replace(settings, media_root=tmp_path))
    with app.state.testing_session_local.begin() as db:
        hike = db.get_one(Hike, hike_id)
        hike.translations.append(
            HikeTranslation(
                locale_code="en",
                title="Public stage range",
                slug="public-stage-range",
                summary_markdown="",
            )
        )
        tracks = db.scalars(
            select(TrackRoute)
            .where(TrackRoute.collection_id == hike.track_collection_id)
            .order_by(TrackRoute.position)
        ).all()
        for index, (track, identifier) in enumerate(zip(tracks, identifiers, strict=True)):
            track.details = {
                "stage": identifier,
                "start": f"Point {index}",
                "end": f"Point {index + 1}",
            }
        hike.route_direction = direction
        if bounds is not None:
            hike.start_stage = tracks[bounds[0]].id
            hike.end_stage = tracks[bounds[1]].id
    prefix = f"/api/hikes/{hike_id}"
    detail = reader_client.get(prefix)
    assert detail.is_success, detail.text
    body = detail.json()
    assert (body["first_stage_number"], body["last_stage_number"]) == expected
    planned = reader_client.get(prefix + "/planned-map")
    assert planned.is_success, planned.text
    route = planned.json()
    if len(identifiers) == 1:
        assert route["stages"] == []
        assert route["finish"][:2] == [15.024, 59]
    elif bounds == (0, 0):
        assert route["stages"] == []
        assert route["finish"][:2] == [15.006, 59]
    else:
        assert (
            tuple(stage["number"] or None for stage in (route["stages"][0], route["stages"][-1]))
            == expected
        )
        backwards = direction == RouteDirection.BACKWARD
        assert route["start"][:2] == (
            [15.024, 59] if backwards else [15 if bounds is None else 15.006, 59]
        )
        assert route["finish"][:2] == (
            [15 if bounds is None else 15.006, 59] if backwards else [15.024, 59]
        )
        start_label = "Point 0" if bounds is None else "Point 1"
        assert route["labels"] == (
            {"start": "Point 3", "finish": start_label}
            if backwards
            else {"start": start_label, "finish": "Point 3"}
        )
