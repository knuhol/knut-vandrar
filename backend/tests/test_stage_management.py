"""Canonical ordering, effective orientation and transactional template stage actions."""

from hashlib import sha256
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient

from knut_vandrar_backend.api import tracks
from knut_vandrar_backend.main import app
from knut_vandrar_backend.tracks.gpx import track_path
from knut_vandrar_backend.tracks.service import stages_for
from tests.test_hike_imports import archive
from tests.test_kv55_domain import GPX, file, location

TEMPLATES = "/api/track-collections"


def gpx(position: int) -> bytes:
    return GPX.replace(b"Test route", f"Stage {position}".encode()).replace(
        b'lon="15"', f'lon="{15 + position / 1000}"'.encode()
    )


def create_template(
    client: TestClient, place: str, numbers: list[int]
) -> tracks.TrackCollectionDetail:
    data = archive(*((f"{number:03}_route.gpx", gpx(number)) for number in numbers))
    response = client.post(TEMPLATES, json={"location_id": place, "file": file(data, "route.zip")})
    assert response.status_code == 201, response.text
    return tracks.TrackCollectionDetail.model_validate(response.json())


def stored_stages(template_id: UUID, media_root: Path) -> dict[UUID, tuple[str, bool, bytes]]:
    with app.state.testing_session_local() as db:
        return {
            row.id: (
                row.digest,
                row.reverse_geometry,
                track_path(media_root, row.digest).read_bytes(),
            )
            for row in stages_for(db, template_id)
        }


@pytest.mark.parametrize("numbers", [[1, 2, 3], [3, 2, 1]])
def test_import_and_atomic_reversal_preserve_bytes_uuids_and_official_numbers(
    client: TestClient, numbers: list[int], tmp_path: Path
) -> None:
    place = location(client)
    imported = create_template(client, place, numbers)
    assert [stage.name for stage in imported.stages] == [f"Stage {number}" for number in numbers]
    before = stored_stages(imported.id, tmp_path / "media")
    assert [before[stage.id][2] for stage in imported.stages] == [gpx(number) for number in numbers]
    path = f"{TEMPLATES}/{imported.id}"
    with app.state.testing_session_local.begin() as db:
        for index, row in enumerate(stages_for(db, imported.id)):
            row.details = {**row.details, "start": f"A{index}", "end": f"B{index}"}
            row.overrides = {"stage": str(numbers[index]), "end": f"Edited B{index}"}
    template = tracks.TrackCollectionDetail.model_validate(client.get(path).json())
    reversal = path + "/itinerary/reverse"
    first = client.post(reversal, json={"version": template.itinerary_version})
    assert first.is_success, first.text
    flipped = tracks.TrackCollectionDetail.model_validate(first.json())
    assert [stage.id for stage in flipped.stages] == [
        stage.id for stage in reversed(template.stages)
    ]
    for position, (stage, original) in enumerate(
        zip(flipped.stages, reversed(template.stages), strict=True)
    ):
        assert (stage.position, stage.stage, stage.start, stage.end) == (
            position,
            original.stage,
            original.end,
            original.start,
        )
    for stage_id, (digest, reverse, raw) in stored_stages(imported.id, tmp_path / "media").items():
        assert not before[stage_id][1] and reverse
        assert (digest, raw) == (sha256(raw).hexdigest(), before[stage_id][2])
    assert client.post(reversal, json={"version": template.itinerary_version}).status_code == 412
    second = client.post(reversal, json={"version": flipped.itinerary_version})
    assert second.is_success and second.json() == template.model_dump(mode="json")
    assert stored_stages(imported.id, tmp_path / "media") == before

    # Associate only after the final reversal. The normal hike read derives its
    # labels, ascent and geometry from the resulting canonical orientation.
    assert client.post(reversal, json={"version": template.itinerary_version}).is_success
    association = client.post(
        "/api/hike-imports",
        json={
            "location_id": place,
            "request_id": str(uuid4()),
            "template": {
                "mode": "existing",
                "template_id": str(imported.id),
                "direction": "forward",
            },
        },
    )
    assert association.is_success, association.text
    hike = f"/api/hikes/{association.json()['id']}"
    details = client.get(hike).json()
    assert details["start_point"] == template.stages[-1].end
    assert details["end_point"] == template.stages[0].start
    assert details["start_latitude"] == 59.01 and details["end_latitude"] == 59
    admin_stages = client.get(hike + "/stages").json()
    assert [row["track_id"] for row in admin_stages] == [str(stage.id) for stage in flipped.stages]
    assert [row["descent_metres"] for row in admin_stages] == [10, 10, 10]
    assert client.post(reversal, json={"version": flipped.itinerary_version}).status_code == 409


def test_move_large_itinerary_and_row_scoped_geometry(client: TestClient, tmp_path: Path) -> None:
    template = create_template(client, location(client), list(range(1, 129)))
    path = f"{TEMPLATES}/{template.id}"
    stage = template.stages[117]
    stage_path = f"{path}/stages/{stage.id}"
    initial = stored_stages(template.id, tmp_path / "media")
    assert (
        client.put(
            stage_path + "/position", json={"position": 129, "version": template.itinerary_version}
        ).status_code
        == 422
    )
    response = client.put(
        stage_path + "/position", json={"position": 9, "version": template.itinerary_version}
    )
    assert response.is_success, response.text
    moved = tracks.TrackCollectionDetail.model_validate(response.json())
    expected = template.stages[:8] + [stage] + template.stages[8:117] + template.stages[118:]
    assert [row.id for row in moved.stages] == [row.id for row in expected]
    assert [row.position for row in moved.stages] == list(range(128))
    assert stored_stages(template.id, tmp_path / "media") == initial

    replacement = stage_path + "/geometry"
    assert client.put(replacement, json=file(b"<broken>")).status_code == 422
    assert client.get(path).json() == response.json()
    assert stored_stages(template.id, tmp_path / "media") == initial
    changed = client.put(replacement, json=file(gpx(130)))
    assert changed.is_success, changed.text
    assert changed.json()["stages"] == response.json()["stages"]
    assert stored_stages(template.id, tmp_path / "media")[stage.id][2] == gpx(130)

    removed = client.delete(stage_path)
    assert removed.is_success
    assert len(removed.json()["stages"]) == 127
    assert [row["position"] for row in removed.json()["stages"]] == list(range(127))
    appended = client.post(path + "/stages", json=file(gpx(131)))
    assert appended.is_success and appended.json()["stages"][-1]["position"] == 127


@pytest.mark.parametrize("restriction", ["published", "referenced", "hike_owned"])
def test_all_structure_operations_reject_restricted_templates(
    client: TestClient, restriction: str
) -> None:
    place = location(client)
    template = create_template(client, place, [1, 2])
    if restriction == "hike_owned":
        created = client.post(
            "/api/hike-imports",
            json={
                "location_id": place,
                "request_id": str(uuid4()),
                "status": "aborted",
                "template": {"mode": "custom", "direction": "forward", "planning": file()},
            },
        )
        assert created.is_success, created.text
        hike = client.get(f"/api/hikes/{created.json()['id']}").json()
        template = tracks.TrackCollectionDetail.model_validate(
            client.get(f"{TEMPLATES}/{hike['track_collection_id']}").json()
        )
    elif restriction == "referenced":
        created = client.post(
            "/api/hike-imports",
            json={
                "location_id": place,
                "request_id": str(uuid4()),
                "template": {
                    "mode": "existing",
                    "direction": "forward",
                    "template_id": str(template.id),
                },
            },
        )
        assert created.is_success, created.text
    else:
        with app.state.testing_session_local.begin() as db:
            template_row = tracks.get_template(db, template.id)
            template_row.published = True
    path = f"{TEMPLATES}/{template.id}"
    previous = client.get(path).json()
    stage = f"{path}/stages/{template.stages[0].id}"
    version = template.itinerary_version
    assert previous["can_edit_structure"] is False
    assert client.post(path + "/stages", json=file()).status_code == 409
    assert client.put(stage + "/geometry", json=file()).status_code == 409
    assert client.delete(stage).status_code == 409
    assert (
        client.put(stage + "/position", json={"version": version, "position": 1}).status_code == 409
    )
    assert client.post(path + "/itinerary/reverse", json={"version": version}).status_code == 409
    assert client.get(path).json() == previous
