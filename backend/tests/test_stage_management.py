"""Canonical ordering, effective orientation and transactional template stage actions."""

import json
from hashlib import sha256
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient

from knut_vandrar_backend.api import tracks
from knut_vandrar_backend.main import app
from knut_vandrar_backend.tracks.gpx import track_path
from knut_vandrar_backend.tracks.metadata import migrate_stage_metadata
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
    response = client.post(
        TEMPLATES,
        json={
            "location_id": place,
            "name": "Stage management fixture",
            "orientation": "preserve",
            "file": file(data, "route.zip"),
        },
    )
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


@pytest.mark.parametrize("numbers", [["1", "2", "3"], ["30:2", "27A", "17", "27A"]])
@pytest.mark.parametrize("orientation", ["preserve", "reverse"])
def test_import_orientation_preserves_source_order_bytes_and_official_identifiers(
    editor_client: TestClient, numbers: list[str], orientation: str, tmp_path: Path
) -> None:
    place = location(editor_client)
    names = [f"Test Route {number} ←" for number in numbers]
    originals = [
        gpx(i).replace(f"Stage {i}".encode(), name.encode()) for i, name in enumerate(names)
    ]
    filenames = [f"Plotaroute stage {i}.gpx" for i in range(len(names))]
    manifest = {
        "format": "knut-vandrar-plotaroute",
        "version": 1,
        "collection": {
            "id": "123",
            "url": "https://www.plotaroute.com/routecollection/123",
            "name": f"{len(names)} routes Traverse (17 → 1)",
            "route_names": names,
        },
        "routes": [
            {
                "source_id": str(index + 1),
                "source_order": index,
                "filename": filename,
                "metadata": {"RouteName": name, "About": f"Trailhead {index} - Summit {index}"},
            }
            for index, (filename, name) in enumerate(zip(filenames, names, strict=True))
        ],
    }
    source = file(
        archive(
            ("plotaroute-123.json", json.dumps(manifest).encode()),
            *reversed(list(zip(filenames, originals, strict=True))),
        ),
        "Traverse.zip",
    )
    preview = editor_client.post("/api/hike-imports/template-preview", json={"file": source})
    assert preview.is_success, preview.text
    projected = preview.json()[orientation]
    form = {"location_id": place, "file": source}
    assert editor_client.post(TEMPLATES, json=form).status_code == 422
    created = editor_client.post(TEMPLATES, json={**form, "orientation": orientation})
    assert created.is_success, created.text
    template = tracks.TrackCollectionDetail.model_validate(created.json())
    assert template.name == "Traverse"
    assert (
        editor_client.post(TEMPLATES, json={**form, "orientation": orientation}).status_code == 422
    )
    sequence = list(range(len(names)))
    reverse = orientation == "reverse"
    if reverse:
        sequence.reverse()

    stored = stored_stages(template.id, tmp_path / "media")
    for position, (stage, source_index) in enumerate(zip(template.stages, sequence, strict=True)):
        start, end = f"Trailhead {source_index}", f"Summit {source_index}"
        if reverse:
            start, end = end, start

        number = numbers[source_index]
        assert (stage.position, stage.stage, stage.start, stage.end, stage.route_name) == (
            position,
            number,
            start,
            end,
            None,
        )
        assert stage.label == f"{number} · {start} → {end}"
        assert projected[position] == {
            "position": position + 1,
            "start": start,
            "end": end,
            "label": stage.label,
        }
        original = originals[source_index]
        assert stored[stage.id] == (sha256(original).hexdigest(), reverse, original)

    assert "name" not in created.json()["stages"][0]
    assert (
        editor_client.post(f"{TEMPLATES}/{template.id}/itinerary/reverse", json={}).status_code
        == 404
    )

    hike = editor_client.post(
        "/api/hike-imports",
        json={
            "location_id": place,
            "request_id": str(uuid4()),
            "template": {
                "mode": "existing",
                "template_id": str(template.id),
                "direction": "forward",
            },
        },
    )
    assert hike.is_success, hike.text
    path = f"/api/hikes/{hike.json()['id']}"
    details = editor_client.get(path).json()
    assert details["start_point"] == template.stages[0].start
    assert details["end_point"] == template.stages[-1].end

    if reverse:
        latitude, descent = 59.01, 10
    else:
        latitude, descent = 59.0, 0

    assert details["start_latitude"] == latitude

    stages = editor_client.get(path + "/stages").json()
    assert [row["track_id"] for row in stages] == [str(stage.id) for stage in template.stages]
    assert [row["descent_metres"] for row in stages] == [descent] * len(stages)


@pytest.mark.parametrize(
    ("title", "existing", "identifier"),
    [
        ("Bergslagsleden 17 ←", None, "17"),
        ("Bruksleden 27B", None, "27B"),
        ("Sörmlandsleden 30:2", None, "30:2"),
        ("Sörmlandsleden 30:2", "30:1", "30:1"),
        ("Trail 17 - 21", None, None),
        ("Jämtlandstriangeln", None, None),
    ],
)
def test_stage_metadata_migration_preserves_explicit_fields(
    title: str, existing: str | None, identifier: str | None
) -> None:
    raw = {"name": title, "stage": existing, "start": "Kloten", "source": {"About": "Source"}}
    source, overrides, extracted, old_title = migrate_stage_metadata(raw, {"end": "Gillersklack"})
    assert old_title == title
    assert source["stage"] == identifier
    if existing is None:
        assert extracted == identifier
    else:
        assert extracted is None

    assert source["route_name"] is None
    assert source["start"] == "Kloten" and overrides["end"] == "Gillersklack"
    assert source["source"] == raw["source"]
    assert "name" not in source and "name" not in overrides


def test_single_gpx_metadata_uses_the_export_contract(editor_client: TestClient) -> None:
    place = location(editor_client)
    route = {
        **file(name="Crossing.gpx"),
        "metadata": json.dumps(
            {
                "source_id": "123",
                "source_order": 0,
                "filename": "Crossing.gpx",
                "metadata": {"RouteName": "Path 17 - 21", "About": "This is a route description."},
            }
        ),
    }
    preview = editor_client.post("/api/hike-imports/template-preview", json={"file": route})
    assert preview.is_success, preview.text
    request = {"location_id": place, "file": route, "orientation": "reverse"}
    rejected = editor_client.post(
        TEMPLATES, json={**request, "file": {**route, "filename": "Other.gpx"}}
    )
    assert rejected.status_code == 422
    response = editor_client.post(TEMPLATES, json=request)
    assert response.is_success, response.text
    stage = response.json()["stages"][0]
    assert stage["stage"] is stage["start"] is stage["end"] is stage["route_name"] is None


def test_move_large_itinerary_and_row_scoped_geometry(
    editor_client: TestClient, tmp_path: Path
) -> None:
    template = create_template(editor_client, location(editor_client), list(range(1, 129)))
    path = f"{TEMPLATES}/{template.id}"
    stage = template.stages[117]
    stage_path = f"{path}/stages/{stage.id}"
    initial = stored_stages(template.id, tmp_path / "media")
    before = [str(row.id) for row in template.stages]
    expected = template.stages[:8] + [stage] + template.stages[8:117] + template.stages[118:]
    submitted = [str(row.id) for row in expected]
    reorder = path + "/itinerary-order"
    for invalid in [before[:-1], [*before[:-1], before[0]], [*before[:-1], str(uuid4())]]:
        assert (
            editor_client.put(reorder, json={"before": before, "order": invalid}).status_code == 422
        )

    assert editor_client.get(path).json() == template.model_dump(mode="json")
    response = editor_client.put(reorder, json={"before": before, "order": submitted})
    assert response.is_success, response.text
    moved = tracks.TrackCollectionDetail.model_validate(response.json())
    retry = editor_client.put(reorder, json={"before": before, "order": submitted})
    assert retry.json() == response.json()
    stale = editor_client.put(reorder, json={"before": before, "order": before[::-1]})
    assert stale.status_code == 412
    assert editor_client.get(path).json() == response.json()
    assert [row.id for row in moved.stages] == [row.id for row in expected]
    assert [row.position for row in moved.stages] == list(range(128))
    assert stored_stages(template.id, tmp_path / "media") == initial

    replacement = stage_path + "/geometry"
    assert editor_client.put(replacement, json=file(b"<broken>")).status_code == 422
    assert editor_client.get(path).json() == response.json()
    assert stored_stages(template.id, tmp_path / "media") == initial
    changed = editor_client.put(replacement, json=file(gpx(130)))
    assert changed.is_success, changed.text
    assert changed.json()["stages"] == response.json()["stages"]
    assert stored_stages(template.id, tmp_path / "media")[stage.id][2] == gpx(130)

    removed = editor_client.delete(stage_path)
    assert removed.is_success
    assert len(removed.json()["stages"]) == 127
    assert [row["position"] for row in removed.json()["stages"]] == list(range(127))
    appended = editor_client.post(path + "/stages", json=file(gpx(131)))
    assert appended.is_success and appended.json()["stages"][-1]["position"] == 127


def test_common_route_names_require_the_reviewed_itinerary_and_save_atomically(
    editor_client: TestClient,
) -> None:
    template = create_template(editor_client, location(editor_client), [1, 2])
    path = f"{TEMPLATES}/{template.id}"
    first, second = template.stages

    def change(stage: tracks.CollectionStage, before: str | None, value: str) -> dict[str, object]:
        return {"path": ["stages", str(stage.id), "route_name"], "before": before, "value": value}

    edited = editor_client.patch(path, json={"changes": [change(first, None, "Separate trail")]})
    assert edited.is_success, edited.text
    request = {
        "itinerary_version": template.itinerary_version,
        "changes": [
            change(first, "Separate trail", "Shared trail"),
            change(second, None, "Shared trail"),
        ],
    }
    assert editor_client.patch(path, json=request).status_code == 412
    assert editor_client.get(path).json() == edited.json()
    request["itinerary_version"] = edited.json()["itinerary_version"]
    saved = editor_client.patch(path, json=request)
    assert saved.is_success, saved.text
    assert [stage["route_name"] for stage in saved.json()["stages"]] == ["Shared trail"] * 2


@pytest.mark.parametrize("restriction", ["published", "referenced", "hike_owned"])
def test_all_structure_operations_reject_restricted_templates(
    editor_client: TestClient, restriction: str
) -> None:
    place = location(editor_client)
    template = create_template(editor_client, place, [1, 2])
    if restriction == "hike_owned":
        created = editor_client.post(
            "/api/hike-imports",
            json={
                "location_id": place,
                "request_id": str(uuid4()),
                "status": "aborted",
                "template": {
                    "mode": "custom",
                    "orientation": "preserve",
                    "direction": "forward",
                    "planning": file(),
                },
            },
        )
        assert created.is_success, created.text
        hike = editor_client.get(f"/api/hikes/{created.json()['id']}").json()
        template = tracks.TrackCollectionDetail.model_validate(
            editor_client.get(f"{TEMPLATES}/{hike['track_collection_id']}").json()
        )
    elif restriction == "referenced":
        created = editor_client.post(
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
    previous = editor_client.get(path).json()
    stage = f"{path}/stages/{template.stages[0].id}"
    version = template.itinerary_version
    assert previous["can_edit_structure"] is False
    assert editor_client.post(path + "/stages", json=file()).status_code == 409
    assert editor_client.put(stage + "/geometry", json=file()).status_code == 409
    assert editor_client.delete(stage).status_code == 409
    ids = [str(row.id) for row in template.stages]
    assert (
        editor_client.put(
            path + "/itinerary-order", json={"before": ids, "order": ids[::-1]}
        ).status_code
        == 409
    )
    assert (
        editor_client.post(path + "/itinerary/reverse", json={"version": version}).status_code
        == 404
    )
    assert editor_client.get(path).json() == previous
