"""Regressions for public stopping points and original dataset retention."""

from decimal import Decimal
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from knut_vandrar_backend.api.upload_limits import HIKE_PATCH_BYTES
from knut_vandrar_backend.main import app
from knut_vandrar_backend.media.storage import file_key, media_path
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.stage import StageCompletion
from knut_vandrar_backend.models.tracking import HikeMapShareFile, HikeRecordedFile
from tests.test_garmin_tracking import _fix, _kml
from tests.test_hike_imports import draft
from tests.test_kv55_domain import GPX, file, location
from tests.test_stage_management import create_template


@pytest.mark.parametrize(
    ("direction", "scope", "boundary", "recorded"),
    [
        ("forward", "all", False, True),
        ("backward", "all", True, False),
        ("forward", "partial", True, True),
        ("backward", "partial", False, False),
        ("forward", "single", False, False),
    ],
)
def test_public_aborted_hike_uses_effective_endpoint_and_stage(
    editor_client: TestClient, direction: str, scope: str, boundary: bool, recorded: bool
) -> None:
    place = location(editor_client)
    template = create_template(editor_client, place, [1, 2, 3])
    result = editor_client.patch(
        f"/api/track-collections/{template.id}",
        json={
            "changes": [
                {
                    "path": ["stages", str(stage.id), "stage"],
                    "before": stage.stage,
                    "value": str(index),
                }
                for index, stage in enumerate(template.stages, 1)
            ]
        },
    )
    assert result.is_success, result.text

    if direction == "forward":
        itinerary = template.stages
    else:
        itinerary = template.stages[::-1]
    if scope == "partial":
        itinerary = itinerary[1:]
    elif scope == "single":
        itinerary = itinerary[1:2]

    selected = {"mode": "existing", "template_id": str(template.id), "direction": direction}
    if scope != "all":
        selected.update(start_stage=str(itinerary[0].id), end_stage=str(itinerary[-1].id))

    files = {}
    if recorded:
        files["recorded"] = file()

    created = draft(editor_client, place, status="aborted", template=selected, **files)
    hike_id = UUID(created["id"])
    path = f"/api/hikes/{hike_id}"
    planned = editor_client.get(path + "/planned-map").json()
    line = planned["lines"][0]
    if boundary:
        longitude, latitude = line[-1][:2]
        expected_status = "completed"
    else:
        start, end = line[:2]
        longitude = (start[0] + end[0]) / 2
        latitude = (start[1] + end[1]) / 2
        expected_status = "pending"

    with app.state.testing_session_local.begin() as db:
        hike = db.get(Hike, hike_id)
        assert hike is not None
        hike.published = True
        hike.start_point, hike.end_point = "Original start", "Planned finish"
        hike.end_longitude, hike.end_latitude = Decimal(16), Decimal(60)
        hike.stop_longitude, hike.stop_latitude = Decimal(str(longitude)), Decimal(str(latitude))
        hike.stop_stage = itinerary[0].id
        stage = db.get(StageCompletion, (hike_id, itinerary[0].id))
        if stage is None:
            stage = StageCompletion(hike_id=hike_id, track_id=itinerary[0].id)
            db.add(stage)

        stage.override_status = "completed"

    admin = editor_client.get(path + "?locale=cs").json()
    public = editor_client.get("/api/hikes/cs/" + admin["translation"]["slug"]).json()
    assert (public["end_longitude"], public["end_latitude"]) == pytest.approx((longitude, latitude))
    assert public["start_point"] == "Original start" and public["end_point"] is None
    assert (
        public["first_stage_number"]
        == public["last_stage_number"]
        == str(itinerary[0].position + 1)
    )
    assert public["route_direction"] == admin["route_direction"] == direction
    assert (public["distance_km"], public["ascent_m"]) == (admin["distance_km"], admin["ascent_m"])
    assert admin["end_point"] == "Planned finish" and admin["end_latitude"] == 60
    assert editor_client.get(path + "/stages").json()[0]["status"] == "completed"
    mapped = editor_client.get(path + "/planned-map").json()
    assert mapped["stop"] is not None
    assert mapped["lines"] == planned["lines"]
    if scope == "single":
        assert mapped["stages"] == []
    else:
        assert [row["status"] for row in mapped["stages"]] == [expected_status]


def test_original_kml_and_gpx_commit_together_and_survive_failed_replacement(
    editor_client: TestClient, tmp_path: Path
) -> None:
    created = draft(editor_client, location(editor_client), status="completed")
    identity = UUID(created["id"])
    path = f"/api/hikes/{identity}"
    original = _kml(_fix(0, 15), _fix(30, 15.01))

    def upload(recorded: bytes, mapshare: bytes) -> int:
        return editor_client.patch(
            path,
            json={
                "changes": [],
                "context": {"published": False, "status": "completed"},
                "datasets": {
                    "expected": editor_client.get(path).json()["publication_revision"],
                    "request_id": str(uuid4()),
                    "recorded": file(recorded),
                    "mapshare": file(mapshare, "original.kml"),
                },
            },
        ).status_code

    assert upload(GPX, original) == 200
    assert upload(GPX.replace(b"Test route", b"Rejected"), b"not KML") == 422
    with app.state.testing_session_local() as db:
        kml = db.get(HikeMapShareFile, identity)
        gpx = db.scalar(select(HikeRecordedFile).where(HikeRecordedFile.hike_id == identity))
        assert kml is not None and gpx is not None
        assert kml.filename == "original.kml"
        assert kml.evidence_origin == "original-kml"
        assert (
            media_path(tmp_path / "media", file_key(kml.digest, kind="mapshare")).read_bytes()
            == original
        )
        assert (
            media_path(tmp_path / "media", file_key(gpx.digest, kind="tracks")).read_bytes() == GPX
        )


def test_recovered_kml_stays_recovered_until_distinct_upload(editor_client: TestClient) -> None:
    raw = _kml(_fix(0, 15), _fix(30, 15.01))
    result = draft(
        editor_client, location(editor_client), status="completed", mapshare=file(raw, "route.kml")
    )
    hike_id = UUID(result["id"])
    path = f"/api/hike-imports/{hike_id}/datasets"
    with app.state.testing_session_local.begin() as db:
        saved = db.get_one(HikeMapShareFile, hike_id)
        saved.evidence_origin = "recovered-kml"
        digest, retrieved = saved.digest, saved.retrieved_at

    def upload(data: bytes) -> None:
        response = editor_client.put(
            path + "/mapshare",
            json={
                "expected": editor_client.get(f"/api/hikes/{hike_id}").json()[
                    "publication_revision"
                ],
                "request_id": str(uuid4()),
                "file": file(data, "original.kml"),
            },
        )
        assert response.is_success, response.text

    upload(raw)
    state = editor_client.get(path).json()
    assert state["mapshare"] is True and state["mapshare_original"] is False
    with app.state.testing_session_local() as db:
        recovered = db.get_one(HikeMapShareFile, hike_id)
        assert (
            recovered.evidence_origin,
            recovered.digest,
            recovered.retrieved_at,
            recovered.filename,
        ) == ("recovered-kml", digest, retrieved, "route.kml")

    upload(_kml(_fix(0, 15), _fix(45, 15.03)))
    assert editor_client.get(path).json()["mapshare_original"] is True
    with app.state.testing_session_local() as db:
        original = db.get_one(HikeMapShareFile, hike_id)
        assert original.evidence_origin == "original-kml"
        assert original.digest != digest


def test_route_upload_requests_are_bounded_before_parsing(editor_client: TestClient) -> None:
    size = HIKE_PATCH_BYTES + 1
    response = editor_client.patch(
        f"/api/hikes/{uuid4()}", content=b"", headers={"Content-Length": str(size)}
    )
    assert response.status_code == 413
    assert (
        response.json()["detail"]
        == f"The upload is {size:,} bytes. The limit is {HIKE_PATCH_BYTES:,} bytes."
    )
