"""Public import contracts for templates and independent observation datasets."""

import hashlib
import json
from datetime import UTC, datetime
from io import BytesIO
from typing import Any, cast
from uuid import UUID, uuid4
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend.api import hike_imports
from knut_vandrar_backend.hikes.publication import PublicationError
from knut_vandrar_backend.main import app
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.stage import StageCompletion
from knut_vandrar_backend.models.tracking import HikeImportOperation
from tests.helpers import _get_jobs
from tests.test_garmin_tracking import _fix, _kml
from tests.test_kv55_domain import GPX, file, location

IMPORTS = "/api/hike-imports"
TEMPLATES = "/api/track-collections"
UNTIMED = b"""<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1"><trk>
<trkseg><trkpt lat="59" lon="15"/><trkpt lat="59.01" lon="15"/></trkseg></trk></gpx>"""


def archive(*members: tuple[str, bytes]) -> bytes:
    buffer = BytesIO()
    with ZipFile(buffer, "w") as bundle:
        for name, content in members:
            bundle.writestr(name, content)

    return buffer.getvalue()


def draft(client: TestClient, place: str, **fields: object) -> dict[str, Any]:
    response = client.post(
        IMPORTS, json={"request_id": str(uuid4()), "location_id": place, **fields}
    )
    assert response.status_code == 201, response.text

    return cast(dict[str, Any], response.json())


def test_preview_is_role_specific_and_has_no_persisted_review(editor_client: TestClient) -> None:
    planned = editor_client.post(IMPORTS + "/preview/planning", json=file())
    assert planned.status_code == 200 and planned.json()["title"] == "Test route"
    actual = editor_client.post(IMPORTS + "/preview/recorded", json=file())
    assert actual.json()["title"] == "Test route"
    assert actual.json()["point_count"] == 2
    assert actual.json()["first"] == "2026-06-01T08:00:00Z"
    assert actual.json()["last"] == "2026-06-01T09:00:00Z"
    kml = file(_kml(_fix(0, 15), _fix(30, 15.01)), "tracker.kml")
    assert editor_client.post(IMPORTS + "/preview/mapshare", json=kml).json()["point_count"] == 2
    assert editor_client.post(IMPORTS + "/preview/planning", json=kml).status_code == 422
    assert editor_client.get(TEMPLATES).json()["total"] == 0
    assert editor_client.get("/api/hikes").json()["total"] == 0


@pytest.mark.parametrize("role", ["planning", "recorded"])
def test_zip_preview_lists_real_filenames_in_import_order(
    editor_client: TestClient, role: str
) -> None:
    bundle = archive(("002_ridge.gpx", UNTIMED), ("001_forest.gpx", UNTIMED))
    result = editor_client.post(f"{IMPORTS}/preview/{role}", json=file(bundle, "route.zip"))
    assert result.status_code == 200, result.text
    supplied = ["002_ridge.gpx", "001_forest.gpx"]
    if role == "planning":
        assert result.json()["parts"] == supplied
    else:
        assert result.json()["parts"] == supplied[::-1]

    if role == "recorded":
        assert {key: result.json()[key] for key in ("title", "first", "last")} == dict.fromkeys(
            ("title", "first", "last")
        )

    assert editor_client.get(TEMPLATES).json()["total"] == 0


def test_ordered_zip_preserves_optional_stage_numbers_and_expansion_limit(
    editor_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from knut_vandrar_backend.tracks import uploads
    from knut_vandrar_backend.tracks.import_zip import read_gpx_archive

    place = location(editor_client)
    data = archive(("002_east.gpx", UNTIMED), ("001_west.gpx", GPX))
    payload = {
        "request_id": str(uuid4()),
        "location_id": place,
        "name": "Crossing",
        "orientation": "preserve",
        "file": file(data, "routes.zip"),
    }
    with monkeypatch.context() as limited:
        limited.setattr(
            uploads,
            "read_gpx_archive",
            lambda raw, *, allow_manifest: read_gpx_archive(
                raw,
                allow_manifest=allow_manifest,
                max_bytes=len(GPX) + len(UNTIMED) - 1,
            ),
        )
        rejected = editor_client.post(TEMPLATES, json=payload)
        assert rejected.status_code == 422, rejected.text
        assert editor_client.get(TEMPLATES).json()["total"] == 0

    response = editor_client.post(TEMPLATES, json=payload)
    assert response.status_code == 201, response.text
    assert editor_client.post(TEMPLATES, json=payload).json() == response.json()
    assert (
        editor_client.post(TEMPLATES, json={**payload, "name": "Another route"}).status_code == 409
    )
    stages = response.json()["stages"]
    assert [(stage["position"], stage["route_name"], stage["stage"]) for stage in stages] == [
        (0, None, None),
        (1, None, None),
    ]


def test_assisted_creation_preserves_both_datasets_and_manual_source_choices(
    postgres_editor_client: TestClient,
    postgres_reader_client: TestClient,
) -> None:
    place = location(postgres_editor_client)
    kml = file(_kml(_fix(0, 15), _fix(30, 15.01)), "tracker.kml")
    created = draft(
        postgres_editor_client, place, status="completed", recorded=file(), mapshare=kml
    )
    ident = created["id"]
    path = f"/api/hikes/{ident}"
    assert postgres_reader_client.get(path).status_code == 404
    assert postgres_editor_client.get(f"{IMPORTS}/{ident}/datasets").json() == {
        "recorded": True,
        "mapshare": True,
        "mapshare_locked": False,
        "recorded_original": True,
        "mapshare_original": True,
    }
    hike = postgres_editor_client.get(path).json()
    import_path = f"{IMPORTS}/{ident}/datasets/mapshare"
    update = {
        "request_id": str(uuid4()),
        "expected": hike["publication_revision"],
        "file": file(_kml(_fix(0, 15), _fix(0, 15), _fix(30, 15.01), _fix(60, 181)), "tracker.kml"),
    }
    applied = postgres_editor_client.put(import_path, json=update)
    assert applied.is_success, applied.text
    counts = applied.json()
    assert (counts["points"], counts["duplicates"], counts["excluded"]) == (2, 1, 1)
    assert postgres_editor_client.put(import_path, json=update).json() == counts
    hike = postgres_editor_client.get(path).json()
    assert hike["actual_start_at"] == "2026-06-01T08:00:00Z"
    assert hike["automation"]["actual_end"]["source"] == "recorded"
    assert set(hike["automation"]["actual_end"]["alternatives"]) == {"recorded", "mapshare"}
    alternate = postgres_editor_client.put(
        path + "/automation/actual_end", json={"source": "mapshare"}
    )
    assert alternate.is_success, alternate.text
    assert alternate.json()["automation"]["actual_end"]["enabled"] is False
    assert datetime.fromisoformat(alternate.json()["actual_end_at"]) == _fix(30, 15.01).recorded_at
    removed = postgres_editor_client.put(
        import_path,
        json={
            "request_id": str(uuid4()),
            "file": None,
            "expected": postgres_editor_client.get(path).json()["publication_revision"],
        },
    )
    assert removed.is_success, removed.text
    after = postgres_editor_client.get(path).json()
    assert after["actual_end_at"] == alternate.json()["actual_end_at"]
    assert set(after["automation"]["actual_end"]["alternatives"]) == {"recorded"}


def test_automation_acknowledgement_is_the_next_write_precondition(
    editor_client: TestClient, api_database: sessionmaker[Session]
) -> None:
    kml = file(_kml(_fix(0, 15), _fix(30, 15.01)), "tracker.kml")
    ident = draft(
        editor_client, location(editor_client), status="completed", recorded=file(), mapshare=kml
    )["id"]
    path = f"/api/hikes/{ident}"
    with api_database.begin() as db:
        db.get_one(Hike, UUID(ident)).updated_at = datetime(2000, 1, 1, tzinfo=UTC)

    stale = editor_client.get(path).json()["publication_revision"]
    saved = editor_client.put(path + "/automation/actual_end", json={"source": "mapshare"})
    assert saved.is_success, saved.text
    committed = editor_client.get(path).json()
    assert committed["automation"]["actual_end"] == saved.json()["automation"]["actual_end"]
    acknowledgement = saved.json()["publication_revision"]
    assert acknowledgement == committed["publication_revision"]
    assert stale != acknowledgement
    request = {"request_id": str(uuid4()), "file": None, "expected": acknowledgement}
    dataset = f"{IMPORTS}/{ident}/datasets/mapshare"
    rejected = editor_client.put(dataset, json={**request, "expected": stale})
    assert rejected.status_code == 412 and "context_changed" in rejected.text
    assert editor_client.get(path).json() == committed
    assert editor_client.put(dataset, json=request).is_success


def test_dataset_receipt_created_before_command_extraction_is_still_replayable(
    editor_client: TestClient, api_database: sessionmaker[Session]
) -> None:
    hike_id = draft(editor_client, location(editor_client))["id"]
    path = f"/api/hikes/{hike_id}"
    request_id = UUID("00000000-0000-4000-8000-000000000001")
    # Bytes produced by the pre-extraction editor, including explicit null and omitted recorded.
    original = (
        '{"changes":[],"context":{"published":false,"status":"planned"},"datasets":'
        '{"request_id":"00000000-0000-4000-8000-000000000001","expected":"earlier-revision","mapshare":null}}'
    )
    outcomes = {"mapshare": {"points": 17, "duplicates": 2, "excluded": 1, "removed": True}}
    with api_database.begin() as db:
        db.add(
            HikeImportOperation(
                id=request_id,
                hike_id=UUID(hike_id),
                fingerprint=hashlib.sha256(
                    f"{hike_id}:actual-route-files:{original}".encode()
                ).hexdigest(),
                outcome={"id": hike_id, "dataset_outcomes": outcomes},
            )
        )

    body = json.loads(original)
    replayed = editor_client.patch(path, json=body)
    assert replayed.is_success, replayed.text
    assert replayed.json()["dataset_outcomes"] == outcomes
    body["datasets"]["recorded"] = None
    conflict = editor_client.patch(path, json=body)
    assert conflict.status_code == 409
    assert conflict.json()["detail"] == "This operation ID was already used with different inputs."


def test_untimed_gpx_geometry_does_not_replace_dates_and_invalid_upload_is_atomic(
    editor_client: TestClient,
) -> None:
    place = location(editor_client)
    created = draft(editor_client, place, status="completed", recorded=file(UNTIMED))
    ident = created["id"]
    path = f"/api/hikes/{ident}"
    loaded = editor_client.get(path).json()
    assert loaded["actual_start_at"] is loaded["actual_end_at"] is None
    assert loaded["distance_km"] > 0
    assert loaded["ascent_m"] is None
    dataset = f"{IMPORTS}/{ident}/datasets/recorded"
    changes = {"request_id": str(uuid4()), "expected": loaded["publication_revision"]}
    assert (
        editor_client.put(dataset, json={**changes, "file": file(b"<broken>")}).status_code == 422
    )
    assert editor_client.get(path).json() == loaded
    saved = editor_client.put(dataset, json={**changes, "file": file()})
    assert saved.is_success, saved.text
    repeated = editor_client.put(dataset, json={**changes, "file": file()})
    assert repeated.json() == saved.json()
    assert editor_client.put(dataset, json={**changes, "file": file(UNTIMED)}).status_code == 409
    assert editor_client.get(path).json()["actual_end_at"] == "2026-06-01T09:00:00Z"


def test_ambiguous_timezone_is_deferred_and_resolved_in_full_editor(
    editor_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import tzfpy

    monkeypatch.setattr(tzfpy, "get_tzs", lambda *_: ["Europe/Helsinki", "Europe/Stockholm"])
    place = location(editor_client)
    hike = draft(
        editor_client,
        place,
        template={
            "mode": "custom",
            "orientation": "preserve",
            "direction": "forward",
            "planning": file(),
        },
    )
    path = f"/api/hikes/{hike['id']}"
    original = editor_client.get(path).json()
    assert original["time_zone"] is None and original["distance_km"] > 0
    body = {
        "context": {"published": False, "status": "planned"},
        "changes": [{"path": ["time_zone"], "before": None, "value": "Europe/Helsinki"}],
    }
    assert editor_client.patch(path, json=body).status_code == 422
    assert editor_client.get(path).json()["time_zone"] is None
    resolved = editor_client.patch(path, json={**body, "confirm_calendar_reset": True})
    assert resolved.is_success, resolved.text
    assert resolved.json()["time_zone"] == "Europe/Helsinki"


def test_confirmed_shared_replacement_retires_the_owned_template_but_keeps_route_bytes(
    editor_client: TestClient,
) -> None:
    place = location(editor_client)
    hike = draft(
        editor_client,
        place,
        template={
            "mode": "custom",
            "orientation": "preserve",
            "direction": "forward",
            "planning": file(),
        },
    )
    old = hike["template_id"]
    assert editor_client.delete(f"{TEMPLATES}/{old}").status_code == 409
    duplicate = editor_client.post(f"{TEMPLATES}/{old}/duplicate", json={"location_id": place})
    assert duplicate.is_success, duplicate.text
    spare = duplicate.json()
    assert spare["can_edit_structure"] and not spare["published"]
    assert (
        spare["stages"][0]["id"]
        != editor_client.get(f"{TEMPLATES}/{old}").json()["stages"][0]["id"]
    )
    owner = f"/api/hikes/{hike['id']}"
    before_edit = editor_client.get(owner).json()
    protected = editor_client.patch(
        owner,
        json={
            "context": {"published": False, "status": "planned"},
            "changes": [{"path": ["ascent_m"], "before": before_edit["ascent_m"], "value": 1234}],
        },
    )
    assert protected.is_success, protected.text
    current = editor_client.get(owner).json()
    replacement = {
        "request_id": str(uuid4()),
        "expected": current["publication_revision"],
        "selection": {"mode": "existing", "template_id": spare["id"], "direction": "backward"},
    }
    path = f"{IMPORTS}/{hike['id']}/template"
    assert editor_client.put(path, json=replacement).status_code == 422
    assert editor_client.get(owner).json()["track_collection_id"] == old
    saved = editor_client.put(path, json={**replacement, "confirmed": True})
    assert saved.is_success, saved.text
    assert editor_client.get(f"{TEMPLATES}/{old}").status_code == 404
    assert old not in [row["id"] for row in editor_client.get(TEMPLATES).json()["items"]]
    assert editor_client.get(owner + "/route.gpx").is_success
    assert editor_client.get(f"{TEMPLATES}/{spare['id']}").json()["can_edit_structure"] is False
    assert editor_client.delete(f"/api/locations/{place}").status_code == 409

    after_replacement = editor_client.get(owner).json()
    assert after_replacement["ascent_m"] == 1234
    assert after_replacement["automation"]["ascent"]["enabled"] is False
    other_shared = editor_client.post(
        f"{TEMPLATES}/{spare['id']}/duplicate", json={"location_id": place}
    )
    assert other_shared.is_success, other_shared.text
    switched = editor_client.put(
        path,
        json={
            "request_id": str(uuid4()),
            "expected": after_replacement["publication_revision"],
            "confirmed": True,
            "selection": {
                "mode": "existing",
                "template_id": other_shared.json()["id"],
                "direction": "forward",
            },
        },
    )
    assert switched.is_success, switched.text
    assert editor_client.get(f"{TEMPLATES}/{spare['id']}").is_success
    assert editor_client.get(owner).json()["ascent_m"] == 1234


def test_replacement_retains_owned_template_with_a_protected_dependent_result(
    editor_client: TestClient,
) -> None:
    place = location(editor_client)
    original = draft(
        editor_client,
        place,
        template={
            "mode": "custom",
            "orientation": "preserve",
            "direction": "forward",
            "planning": file(),
        },
    )
    old = original["template_id"]
    old_stage = editor_client.get(f"{TEMPLATES}/{old}").json()["stages"][0]["id"]
    another = draft(editor_client, place)
    with app.state.testing_session_local.begin() as db:
        db.add(
            StageCompletion(
                hike_id=UUID(another["id"]), track_id=UUID(old_stage), override_status="completed"
            )
        )

    replacement = editor_client.post(
        f"{TEMPLATES}/{old}/duplicate", json={"location_id": place}
    ).json()
    current = editor_client.get(f"/api/hikes/{original['id']}").json()
    saved = editor_client.put(
        f"{IMPORTS}/{original['id']}/template",
        json={
            "request_id": str(uuid4()),
            "expected": current["publication_revision"],
            "confirmed": True,
            "selection": {
                "mode": "existing",
                "template_id": replacement["id"],
                "direction": "forward",
            },
        },
    )
    assert saved.is_success, saved.text
    assert editor_client.get(f"{TEMPLATES}/{old}").json()["can_delete"] is False
    assert editor_client.delete(f"{TEMPLATES}/{old}").status_code == 409
    with app.state.testing_session_local() as db:
        result = db.get(StageCompletion, (UUID(another["id"]), UUID(old_stage)))
        assert result is not None and result.override_status == "completed"


def test_replacing_owned_template_rolls_back_until_publication_validation_succeeds(
    editor_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def reject(*_: object) -> None:
        raise PublicationError([{"loc": ["publication"], "msg": "Rejected for this test."}])

    def custom(raw: bytes) -> dict[str, object]:
        return {
            "mode": "custom",
            "orientation": "preserve",
            "direction": "forward",
            "planning": file(raw),
        }

    hike = draft(editor_client, location(editor_client), template=custom(GPX))
    owner = f"/api/hikes/{hike['id']}"
    old = hike["template_id"]
    old_snapshot = editor_client.get(f"{TEMPLATES}/{old}").json()
    current = editor_client.get(owner).json()
    body = {
        "request_id": str(uuid4()),
        "expected": current["publication_revision"],
        "confirmed": True,
        "selection": custom(GPX.replace(b'lat="59.01"', b'lat="59.02"')),
    }
    path = f"{IMPORTS}/{hike['id']}/template"
    with monkeypatch.context() as rollback:
        rollback.setattr(hike_imports, "validate_final_publication", reject)
        failed = editor_client.put(path, json=body)
        assert failed.status_code == 422, failed.text

    assert editor_client.get(owner).json() == current
    assert editor_client.get(f"{TEMPLATES}/{old}").json() == old_snapshot
    saved = editor_client.put(path, json=body)
    assert saved.is_success, saved.text
    new = saved.json()["template_id"]
    assert new != old and editor_client.get(owner).json()["track_collection_id"] == new
    assert editor_client.get(f"{TEMPLATES}/{old}").status_code == 404
    assert editor_client.get(owner + "/route.gpx").is_success


def test_scoped_updates_preserve_other_fields_and_reject_stale_changes(
    editor_client: TestClient,
) -> None:
    created = draft(editor_client, location(editor_client))
    path = f"/api/hikes/{created['id']}"
    context = {"published": False, "status": "planned"}

    def patch(*changes: dict[str, object]) -> Response:
        return editor_client.patch(path, json={"changes": changes, "context": context})

    notes: dict[str, object] = {
        "path": ["english", "summary_markdown"],
        "before": "",
        "value": "Draft notes",
    }
    tagline: dict[str, object] = {
        "path": ["english", "tagline"],
        "before": None,
        "value": "From another window",
    }
    assert patch(notes).is_success
    second = patch(tagline)
    assert second.is_success and second.json()["translation"]["summary_markdown"] == "Draft notes"
    stale = {**notes, "value": "Overwritten"}
    assert patch(stale, {"path": ["ascent_m"], "before": None, "value": 30}).status_code == 412
    assert editor_client.get(path).json()["ascent_m"] is None
    assert _get_jobs(editor_client) == []


def test_planning_filename_is_not_a_title_ahead_of_recording_metadata(
    editor_client: TestClient,
) -> None:
    place = location(editor_client)

    def title(planning: bytes) -> str:
        result = draft(
            editor_client,
            place,
            status="completed",
            recorded=file(GPX.replace(b"Test route", b"Recorded hike")),
            template={
                "mode": "custom",
                "orientation": "preserve",
                "direction": "forward",
                "planning": file(planning, "attachment.gpx"),
                "template_name": "Editing fixture " + str(uuid4()),
            },
        )

        return str(editor_client.get(f"/api/hikes/{result['id']}").json()["translation"]["title"])

    assert title(GPX.replace(b"<name>Test route</name>", b"")) == "Recorded hike"
    assert title(GPX.replace(b"Test route", b"Planned hike")) == "Planned hike"


@pytest.mark.parametrize("orientation", ["preserve", "reverse"])
def test_recorded_garmin_files_share_chronological_preview_and_derivation(
    editor_client: TestClient, orientation: str
) -> None:
    from hashlib import sha256
    from uuid import UUID

    from sqlalchemy import select

    from knut_vandrar_backend.models.tracking import HikeRecordedFile
    from tests.helpers import _db_session

    first = GPX
    second = GPX.replace(b"2026-06-01T08:", b"2026-06-02T08:").replace(
        b"2026-06-01T09:", b"2026-06-02T09:"
    )
    ordered_names = ["activity_19074339365.gpx", "activity_19074344444.gpx"]
    payload = file(archive((ordered_names[1], second), (ordered_names[0], first)), "Garmin.zip")
    preview = editor_client.post(IMPORTS + "/preview/recorded", json=payload)
    assert preview.status_code == 200, preview.text
    assert preview.json()["parts"] == ordered_names
    assert not preview.json()["overlapping_recordings"]
    preparation = editor_client.post(
        IMPORTS + "/template-preview", json={"file": payload, "recording": True}
    )
    assert preparation.status_code == 200, preparation.text
    assert preparation.json()["total"] == 2
    hike = draft(
        editor_client,
        location(editor_client),
        status="completed",
        recorded=payload,
        template={"mode": "recorded", "orientation": orientation},
    )
    current = editor_client.get(f"/api/hikes/{hike['id']}").json()
    if orientation == "preserve":
        assert current["route_direction"] == "forward"
    else:
        assert current["route_direction"] == "backward"

    with _db_session(editor_client) as db:
        rows = list(
            db.scalars(
                select(HikeRecordedFile)
                .where(HikeRecordedFile.hike_id == UUID(hike["id"]))
                .order_by(HikeRecordedFile.position)
            )
        )
        assert [row.filename for row in rows] == ordered_names
        assert [row.digest for row in rows] == [sha256(raw).hexdigest() for raw in (first, second)]


def test_recording_flags_overlaps_and_rejects_ambiguous_order(editor_client: TestClient) -> None:
    def preview(*members: tuple[str, bytes]) -> Response:
        return editor_client.post(
            IMPORTS + "/preview/recorded", json=file(archive(*members), "recorded.zip")
        )

    overlap = GPX.replace(b"T08:00", b"T08:30").replace(b"T09:00", b"T09:30")
    result = preview(("overlap.gpx", overlap), ("early.gpx", GPX))
    assert result.status_code == 200, result.text
    assert result.json()["overlapping_recordings"] is True
    assert result.json()["parts"] == ["early.gpx", "overlap.gpx"]
    assert result.json()["point_count"] == 4
    for entries in (
        (("early.gpx", GPX), ("untimed.gpx", UNTIMED)),
        (("early.gpx", GPX), ("same-start.gpx", GPX.replace(b"T09:00", b"T10:00"))),
        (("001_early.gpx", GPX), ("001_untimed.gpx", UNTIMED)),
    ):
        response = preview(*entries)
        assert response.status_code == 422, response.text
        assert "Recording order is ambiguous" in response.text

    partial = GPX.replace(b"2026-06-01T08:00:00Z", b"invalid")
    result = preview(("partial.gpx", partial), ("early.gpx", overlap))
    assert result.status_code == 200, result.text
    assert result.json()["parts"] == ["early.gpx", "partial.gpx"]
    fallback = preview(("002_timed.gpx", GPX), ("001_untimed.gpx", UNTIMED))
    assert fallback.status_code == 200, fallback.text
    assert fallback.json()["parts"] == ["001_untimed.gpx", "002_timed.gpx"]
