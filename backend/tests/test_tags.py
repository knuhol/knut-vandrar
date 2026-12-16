"""Tag invariants across registry, assignment, translations and route processing."""

from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import timedelta
from pathlib import Path
from threading import Barrier
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend.models.enums import RouteDirection
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tags.service import (
    TagViolation,
    assignments,
    lock_registry,
    write_assignments,
)
from knut_vandrar_backend.tracking import routes
from knut_vandrar_backend.tracks.gpx import store
from tests.helpers import _db_session, _planned_payload, _save_translation

PATH = "/api/admin/tags"


def create_tag(client: TestClient, name: str, **fields: object) -> str:
    response = client.post(PATH, json={"source": {"name": name}, "icon": "tag", **fields})
    assert response.status_code == 201, response.text

    return str(response.json()["id"])


def deletion_preview(client: TestClient, path: str) -> dict[str, Any]:
    preview = client.get(path + "/deletion")
    assert preview.is_success, preview.text

    return dict(preview.json())


def delete_confirmed(client: TestClient, path: str, signature: str | None = None) -> Response:
    return client.request(
        "DELETE", path, json={"signature": signature or deletion_preview(client, path)["signature"]}
    )


def acknowledge_name(response: Response) -> str:
    assert response.status_code == 422, response.text
    detail = response.json()["detail"][0]
    assert detail["code"] == "similar_tags"

    return str(detail["signature"])


def test_group_order_member_moves_and_deletion_preserve_assignments(
    editor_client: TestClient,
) -> None:
    first = create_tag(editor_client, "Mountains")
    group = editor_client.post(f"{PATH}/groups", json={"name": "Terrain"}).json()["id"]
    second = create_tag(editor_client, "Coast", group_id=group)
    third = create_tag(editor_client, "Inland", group_id=group)
    last = create_tag(editor_client, "Long hike")
    registry = editor_client.get(PATH).json()
    assert [row["id"] for row in registry["order"]] == [first, group, last]
    assert [row["id"] for row in registry["tags"]] == [first, second, third, last]
    order = [registry["order"][2], *registry["order"][:2]]
    result = editor_client.put(f"{PATH}/order", json={"before": registry["order"], "order": order})
    assert [row["id"] for row in result.json()["tags"]] == [last, first, second, third]
    result = editor_client.put(
        f"{PATH}/groups/{group}",
        json={
            "name": "Terrain",
            "applies_to": ["trail"],
            "expected_members": [second, third],
            "members": [{"id": third}, {"id": second}, {"id": first}],
        },
    )
    assert result.is_success, result.text
    trail = editor_client.post(
        "/api/locations",
        json={
            "source": {"name": "Coastal path"},
            "country_codes": ["SE"],
            "tag_ids": [first, last],
        },
    )
    assert trail.is_success, trail.text
    assert [tag["id"] for tag in trail.json()["tags"]] == [last, first]
    assert delete_confirmed(editor_client, f"{PATH}/groups/{group}").status_code == 204
    saved = editor_client.get(PATH).json()
    assert [row["id"] for row in saved["order"]] == [last, third, second, first]
    assert all(row["applies_to"] == ["trail"] for row in saved["tags"][1:])
    detail = editor_client.get("/api/locations/" + trail.json()["id"] + "?locale=cs").json()
    assert [tag["id"] for tag in detail["tags"]] == [last, first]
    assert delete_confirmed(editor_client, f"{PATH}/{first}").status_code == 204
    assert editor_client.get("/api/locations/" + trail.json()["id"] + "?locale=cs").json()[
        "tags"
    ] == [detail["tags"][0]]


def test_draft_tag_without_czech_name_stays_editable_and_assigned(
    editor_client: TestClient,
) -> None:
    from knut_vandrar_backend.models.tag import LocationTag, Tag, TagTranslation

    created = editor_client.post(
        "/api/locations", json={"source": {"name": "Pobřeží"}, "country_codes": ["SE"]}
    )
    assert created.is_success, created.text
    location_id = UUID(created.json()["id"])
    with _db_session(editor_client) as db:
        tag = Tag(name_key="legacy cliff", icon="tag", position=100)
        db.add(tag)
        db.flush()
        tag_id = tag.id
        db.add(TagTranslation(tag_id=tag_id, locale_code="en", name="Legacy cliff"))
        db.add(LocationTag(location_id=location_id, tag_id=tag_id))
        db.commit()

    known_tag = editor_client.get(f"{PATH}/{tag_id}")
    assert known_tag.is_success, known_tag.text
    assert known_tag.json()["name"] == ""
    listing = editor_client.get(f"{PATH}/listing").json()["items"]
    assert str(tag_id) in {item["id"] for item in listing}
    location_path = f"/api/locations/{location_id}"
    assert editor_client.get(location_path, params={"locale": "cs"}).json()["tags"] == [
        {"id": str(tag_id), "name": "", "icon": "tag"}
    ]
    edited = editor_client.patch(
        location_path,
        json={
            "changes": [{"path": ["official_url"], "before": None, "value": "https://example.com"}]
        },
    )
    assert edited.is_success, edited.text
    with _db_session(editor_client) as db:
        assert db.get(LocationTag, (location_id, tag_id)) is not None
        original = db.get(TagTranslation, (tag_id, "en"))
        assert original is not None and original.name == "Legacy cliff"


def test_duplicate_names_similarity_and_icon_validation(editor_client: TestClient) -> None:
    tag = create_tag(editor_client, "Coastal ridge")
    duplicate = editor_client.post(
        PATH,
        json={
            "source": {"name": "  COASTAL\t RIDGE  "},
            "icon": "tag",
            "similarity_acknowledgment": "a" * 64,
        },
    )
    assert duplicate.status_code == 422
    assert duplicate.json()["detail"][0]["code"] == "duplicate_tag"
    fuzzy = editor_client.post(
        PATH, json={"source": {"name": "Ridge, coastal"}, "icon": "mountain"}
    )
    assert fuzzy.status_code == 422
    assert fuzzy.json()["detail"][0]["matches"][0]["id"] == tag
    create_tag(editor_client, "Ridge, coastal", similarity_acknowledgment=acknowledge_name(fuzzy))
    assert (
        editor_client.post(
            PATH, json={"source": {"name": "River"}, "icon": "unknown-icon"}
        ).status_code
        == 422
    )


def test_incompatible_scope_membership_and_atomic_editor_write(editor_client: TestClient) -> None:
    group = editor_client.post(f"{PATH}/groups", json={"name": "Waymarking"}).json()["id"]
    marked = create_tag(editor_client, "Marked", group_id=group)
    unmarked_fields = {"source": {"name": "Unmarked"}, "icon": "tag", "group_id": group}
    unmarked = create_tag(
        editor_client,
        "Unmarked",
        group_id=group,
        similarity_acknowledgment=acknowledge_name(editor_client.post(PATH, json=unmarked_fields)),
    )
    standalone = create_tag(editor_client, "Paint blazes")
    base = {"source": {"name": "Forest"}, "country_codes": ["SE"], "kind": "area"}
    created = editor_client.post("/api/locations", json={**base, "tag_ids": [marked, standalone]})
    assert created.is_success, created.text
    path = "/api/locations/" + created.json()["id"]
    rejected = editor_client.put(
        path, json={**base, "source": {"name": "Wrong"}, "tag_ids": [marked, unmarked]}
    )
    assert rejected.status_code == 422
    assert rejected.json()["detail"][0]["loc"] == ["tag_ids"]
    assert "Remove one" in rejected.json()["detail"][0]["msg"]
    assert editor_client.get(path + "?locale=cs").json()["name"] == "Forest"
    incompatible = editor_client.put(
        f"{PATH}/groups/{group}",
        json={"name": "Waymarking", "applies_to": ["trail"]},
    )
    assert incompatible.status_code == 422
    assert incompatible.json()["detail"][0]["affected"][0]["entity"] == "hiking_area"
    availability = editor_client.post(
        f"{PATH}/membership-options",
        json={"members": [marked, unmarked], "applies_to": None},
    )
    assert availability.json() == [
        {"tag_id": standalone, "reason": "conflict", "conflicting_tag": "Marked", "affected": []}
    ]
    preview = editor_client.post(
        f"{PATH}/membership-options",
        json={"members": [marked, unmarked], "candidates": [standalone]},
    )
    assert preview.is_success, preview.text
    assert preview.json()[0]["affected"] == [
        {"id": created.json()["id"], "name": "Forest", "entity": "hiking_area"}
    ]
    conflicting = editor_client.put(
        f"{PATH}/groups/{group}",
        json={
            "name": "Waymarking",
            "members": [{"id": marked}, {"id": unmarked}, {"id": standalone}],
        },
    )
    assert conflicting.status_code == 422
    assert set(conflicting.json()["detail"][0]["affected"][0]["conflicting_tags"]) == {
        "Marked",
        "Paint blazes",
    }
    assert editor_client.get(f"{PATH}/{standalone}").json()["group_id"] is None
    assert delete_confirmed(editor_client, f"{PATH}/groups/{group}").status_code == 204


def test_concurrent_assignments_cannot_commit_a_conflicting_group(
    migrated_postgres: sessionmaker[Session],
) -> None:
    from knut_vandrar_backend.models.tag import Tag, TagGroup, TagTranslation

    with migrated_postgres.begin() as db:
        group = TagGroup(name="Exposure", position=100)
        hike = Hike()
        db.add_all([group, hike])
        db.flush()
        hike_id = hike.id
        ids = []
        for position, name in enumerate(("Sheltered", "Exposed")):
            tag = Tag(name_key=name.lower(), icon="tag", position=position, group_id=group.id)
            db.add(tag)
            db.flush()
            ids.append(tag.id)
            db.add(TagTranslation(tag_id=tag.id, name=name, locale_code="cs"))

    barrier = Barrier(2)

    def assign(tag_id: UUID) -> bool:
        with migrated_postgres.begin() as db:
            hike = db.get(Hike, hike_id)
            assert hike is not None
            barrier.wait(timeout=5)
            lock_registry(db)
            try:
                write_assignments(db, hike, [*assignments(db, hike), tag_id])
            except TagViolation as error:
                assert error.field == "tag_ids"

                return False

            return True

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(assign, ids)) == [False, True]

    with migrated_postgres() as db:
        saved = db.get(Hike, hike_id)
        assert saved is not None
        assert len(assignments(db, saved)) == 1


def test_changes_to_tags_leave_compiled_route_and_hike_projection_intact(
    postgres_editor_client: TestClient,
    migrated_postgres: sessionmaker[Session],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from knut_vandrar_backend.api import tracking
    from knut_vandrar_backend.models.enums import HikeStatus
    from knut_vandrar_backend.models.overnight import OvernightStay
    from knut_vandrar_backend.models.track import TrackCollection, TrackRoute
    from knut_vandrar_backend.models.tracking import GarminPoint, GarminSettings, GarminSync
    from knut_vandrar_backend.stages.service import read_stages, reconcile
    from tests.test_garmin_tracking import _fix

    client = postgres_editor_client
    monkeypatch.setattr(routes, "settings", replace(settings, media_root=tmp_path))
    monkeypatch.setattr(
        tracking,
        "settings",
        replace(settings, garmin_mapshare_username="test-only", media_root=tmp_path),
    )
    first = create_tag(client, "High alpine traverse")
    second = create_tag(client, "Lakeshore crossing", icon="repeat")
    for tag_id, english, swedish in (
        (first, "High alpine traverse", "Fjällpassage"),
        (second, "Lakeshore crossing", "Sjöpassage"),
    ):
        assert _save_translation(client, "tag", "name", tag_id, "en", english).is_success
        assert _save_translation(client, "tag", "name", tag_id, "sv", swedish).is_success

    hike = client.post("/_test/published-hikes", json=_planned_payload()).json()
    hike_id = UUID(hike["id"])
    fixes = [_fix(0, 15), _fix(10, 15.003), _fix(20, 15.006)]
    now = fixes[-1].recorded_at + timedelta(minutes=1)
    with migrated_postgres.begin() as db:
        entry = db.get(Hike, hike_id)
        assert entry is not None
        entry.status = HikeStatus.ONGOING
        entry.provisional = True
        entry.actual_start_at = fixes[0].recorded_at
        collection = TrackCollection(hike_id=hike_id, name="Test route", source_id="route")
        db.add(collection)
        db.flush()
        entry.track_collection_id = collection.id
        entry.route_direction = RouteDirection.FORWARD
        for position, (start, end) in enumerate(((15, 15.003), (15.003, 15.006))):
            gpx = f"""<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1"><trk>
                <trkseg><trkpt lat="59" lon="{start}"/><trkpt lat="59" lon="{end}"/></trkseg>
                </trk></gpx>"""
            db.add(
                TrackRoute(
                    source_id=str(position),
                    collection_id=collection.id,
                    digest=store(tmp_path, gpx.encode()),
                    position=position,
                    details={"stage": str(position + 1)},
                )
            )

        db.add_all(
            GarminPoint(
                hike_id=hike_id,
                source_id=fix.source_id,
                recorded_at=fix.recorded_at,
                retrieved_at=now,
                data=fix.data,
            )
            for fix in fixes
        )
        db.add_all(
            [
                GarminSync(
                    hike_id=hike_id,
                    started_at=fixes[0].recorded_at,
                    attempted_at=now,
                    succeeded_at=now,
                ),
                GarminSettings(id=1, password="synthetic test configuration"),
                OvernightStay(
                    hike_id=hike_id,
                    latitude=59,
                    longitude=15.003,
                    manual=True,
                    accommodation_type="tent",
                    overnight_dates=["2026-03-01"],
                ),
            ]
        )
        db.flush()
        route = routes.compiled_route(db, entry)
        reconcile(db, entry, route, [], fixes, "live")
        db.flush()
        assert [stage.status for stage in read_stages(db, entry, route)] == [
            "completed",
            "completed",
        ]

    path = "/api/hikes/" + str(hike_id)
    before = client.get(path + "?locale=cs").json()
    map_before = client.get(path + "/planned-map")
    gpx_before = client.get(path + "/route.gpx")
    stages_before = client.get(path + "/stages")
    assert map_before.is_success and gpx_before.is_success and stages_before.is_success
    with migrated_postgres() as db:
        entry = db.get(Hike, hike_id)
        assert entry is not None
        live_before = tracking.read_tracking_progress(
            db, entry, now, replaying=False, include_stages=True
        )
        assert live_before.position is not None
        assert live_before.completed is not None and live_before.completed > 0

    invalid_stage = str(uuid4())
    invalid_range = client.patch(
        path,
        json={
            "context": {"published": True, "status": "ongoing"},
            "changes": [
                {
                    "path": ["start_stage"],
                    "before": None,
                    "value": stages_before.json()[0]["track_id"],
                },
                {"path": ["end_stage"], "before": None, "value": invalid_stage},
            ],
        },
    )
    assert invalid_range.status_code == 422
    assert invalid_range.json()["detail"][0]["loc"] == ["end_stage"], invalid_range.text
    assert client.get(path + "?locale=cs").json() == before
    assert client.get(path + "/planned-map").json() == map_before.json()
    assert client.get(path + "/route.gpx").content == gpx_before.content
    assert client.get(path + "/stages").json() == stages_before.json()
    modified = client.patch(
        path,
        json={
            "context": {"published": True, "status": "ongoing"},
            "changes": [{"path": ["tag_ids"], "before": [], "value": [first, second]}],
        },
    )
    assert modified.is_success, modified.text
    name = client.patch(
        f"{PATH}/{first}",
        json={
            "changes": [
                {
                    "path": ["source", "name"],
                    "before": "High alpine traverse",
                    "value": "Entire route",
                }
            ],
        },
    )
    assert name.is_success, name.text
    order = client.get(PATH).json()["order"]
    assert client.put(f"{PATH}/order", json={"before": order, "order": order[::-1]}).is_success
    assert delete_confirmed(client, f"{PATH}/{second}").is_success
    after = client.get(path + "?locale=cs").json()
    assert after.pop("tags")[0]["name"] == "Entire route"
    assert any(item["loc"] == ["tag_ids"] for item in before["publication_blockers"])
    assert not any(item["loc"] == ["tag_ids"] for item in after["publication_blockers"])
    for snapshot in (before, after):
        snapshot.pop("publication_blockers")

    before.pop("tags")
    assert before == after
    assert after["overnights"] == [{"accommodation_type": "tent", "night_count": 1}]
    assert client.get(path + "/planned-map").json() == map_before.json()
    assert client.get(path + "/route.gpx").content == gpx_before.content
    assert client.get(path + "/stages").json() == stages_before.json()
    with migrated_postgres() as db:
        entry = db.get(Hike, hike_id)
        assert entry is not None
        assert routes.compiled_route(db, entry) is route
        reconcile(db, entry, route, [], fixes, "live")
        db.flush()
        assert (
            tracking.read_tracking_progress(db, entry, now, replaying=False, include_stages=True)
            == live_before
        )


def test_tag_search_and_group_usage_return_all_relationship_counts(
    editor_client: TestClient,
) -> None:
    group = editor_client.post(f"{PATH}/groups", json={"name": "Landscape"}).json()["id"]
    tag = create_tag(editor_client, "Wetlands", group_id=group)
    for name in ("Amber trail", "Birch trail"):
        result = editor_client.post(
            "/api/locations",
            json={
                "kind": "trail",
                "country_codes": ["SE"],
                "source": {"name": name},
                "tag_ids": [tag],
            },
        )
        assert result.is_success, result.text

    result = editor_client.post(
        "/api/locations",
        json={
            "kind": "area",
            "country_codes": ["SE"],
            "source": {"name": "Low valley"},
            "tag_ids": [tag],
        },
    )
    assert result.is_success, result.text
    response = editor_client.get("/api/admin-search", params={"q": "Wetlands"})
    assert response.is_success, response.text
    hit = next(row for row in response.json() if row["entity"] == "tag")
    assert [(row["entity"], row["count"], row["first"]["name"]) for row in hit["tag_usage"]] == [
        ("hiking_area", 1, "Low valley"),
        ("trail", 2, "Amber trail"),
    ]
    assert editor_client.get(f"{PATH}/groups/{group}/usage-summary").json() == hit["tag_usage"]
    linked = editor_client.get(
        f"{PATH}/groups/{group}/usage", params={"entity": "trail", "query": "Birch"}
    )
    assert linked.is_success, linked.text
    assert linked.json()["total"] == 1
    assert linked.json()["items"][0]["name"] == "Birch trail"


def test_deletion_requires_the_current_assignments_and_members(
    postgres_editor_client: TestClient,
) -> None:
    from knut_vandrar_backend.main import app

    editor = postgres_editor_client
    with TestClient(app, headers=dict(editor.headers)) as other:
        tag = create_tag(editor, "Boulders")
        tag_path = f"{PATH}/{tag}"
        no_usage = deletion_preview(editor, tag_path)
        assert no_usage["assignments"] == []
        a = {"source": {"name": "First trail"}, "country_codes": ["SE"]}
        b = {"source": {"name": "Second area"}, "kind": "area", "country_codes": ["SE"]}
        first = other.post("/api/locations", json={**a, "tag_ids": [tag]})
        assert first.is_success, first.text
        first_path = "/api/locations/" + first.json()["id"]
        stale = delete_confirmed(editor, tag_path, no_usage["signature"])
        assert stale.status_code == 409
        one = stale.json()["detail"]["preview"]
        assert [owner["id"] for owner in one["assignments"]] == [first.json()["id"]]
        assert other.put(first_path, json=a).is_success
        second = other.post("/api/locations", json={**b, "tag_ids": [tag]})
        assert second.is_success, second.text
        stale = delete_confirmed(editor, tag_path, one["signature"])
        assert stale.status_code == 409
        updated = stale.json()["detail"]["preview"]
        assert [owner["id"] for owner in updated["assignments"]] == [second.json()["id"]]
        assert delete_confirmed(editor, tag_path, updated["signature"]).status_code == 204
        assert other.get("/api/locations/" + second.json()["id"]).json()["tags"] == []

        group = editor.post(f"{PATH}/groups", json={"name": "Terrain"}).json()["id"]
        group_path = f"{PATH}/groups/{group}"
        empty = deletion_preview(editor, group_path)
        member = create_tag(other, "Pebbles", group_id=group)
        stale = delete_confirmed(editor, group_path, empty["signature"])
        assert stale.status_code == 409
        updated = stale.json()["detail"]["preview"]
        assert [item["id"] for item in updated["members"]] == [member]
        assert delete_confirmed(editor, group_path, updated["signature"]).status_code == 204
        assert editor.get(f"{PATH}/{member}").json()["group_id"] is None
        assert delete_confirmed(editor, f"{PATH}/{member}").status_code == 204


def test_similarity_signature_changes_with_proposal_and_matching_names(
    editor_client: TestClient,
) -> None:
    match = create_tag(editor_client, "Coastal ridge")
    proposed = {"source": {"name": "Ridge coastal"}, "icon": "tag"}
    signature = acknowledge_name(editor_client.post(PATH, json=proposed))
    changed = editor_client.post(
        PATH,
        json={
            **proposed,
            "source": {"name": "Coastal, ridge"},
            "similarity_acknowledgment": signature,
        },
    )
    assert acknowledge_name(changed) != signature
    changed = editor_client.patch(
        f"{PATH}/{match}",
        json={
            "changes": [
                {"path": ["source", "name"], "before": "Coastal ridge", "value": "Ridge, coastal"}
            ],
        },
    )
    assert changed.is_success, changed.text
    replacement = acknowledge_name(
        editor_client.post(PATH, json={**proposed, "similarity_acknowledgment": signature})
    )
    assert replacement != signature

    related = {"source": {"name": "Coastal ridge!"}, "icon": "tag"}
    related_signature = acknowledge_name(editor_client.post(PATH, json=related))
    assert editor_client.post(
        PATH, json={**related, "similarity_acknowledgment": related_signature}
    ).is_success
    changes = {"name": "Landforms", "members": [proposed]}
    updated = editor_client.post(
        f"{PATH}/groups",
        json={
            **changes,
            "members": [{**proposed, "similarity_acknowledgment": replacement}],
        },
    )
    assert len(updated.json()["detail"][0]["matches"]) == 2
    new_signature = acknowledge_name(updated)
    completed = editor_client.post(
        f"{PATH}/groups",
        json={
            **changes,
            "members": [{**proposed, "similarity_acknowledgment": new_signature}],
        },
    )
    assert completed.is_success, completed.text


def test_bounded_options_and_registry_search_use_full_applicability_context(
    editor_client: TestClient,
) -> None:
    group = editor_client.post(
        f"{PATH}/groups", json={"name": "Švédská krajina", "applies_to": ["trail"]}
    ).json()["id"]
    first = create_tag(editor_client, "Íce", group_id=group)
    second = create_tag(editor_client, "Tundra", group_id=group)
    third = create_tag(editor_client, "Svedska mountain", applies_to=None)
    assert editor_client.get(f"{PATH}/options", params={"query": "sv"}).json()["items"] == []
    params = {"query": "SVEDSKA", "entity": "trail", "limit": "1"}
    options = [
        editor_client.get(f"{PATH}/options", params={**params, "offset": offset}).json()
        for offset in range(3)
    ]
    assert [option["items"][0]["id"] for option in options] == [first, second, third]
    assert all(
        option["total"] == 3 and option["items"][0]["usage_count"] is None for option in options
    )
    assert [
        tag["id"]
        for tag in editor_client.get(f"{PATH}/options", params={**params, "entity": "hike"}).json()[
            "items"
        ]
    ] == [third]
    listing = editor_client.get(
        f"{PATH}/listing", params={"query": "ICE", "entity": "trail"}
    ).json()
    assert [
        (row["id"], row["member_count"], row["matching_member"]) for row in listing["items"]
    ] == [
        (group, 2, "Íce"),
    ]
    lookup = editor_client.post(f"{PATH}/lookup", json={"ids": [second]}).json()
    assert [tag["id"] for tag in lookup] == [second]
    assert "usage_count" not in lookup[0]


@pytest.mark.parametrize("owned", [True, False], ids=["hike-owned", "shared"])
def test_functional_range_validates_sparse_stage_boundaries(
    postgres_editor_client: TestClient,
    migrated_postgres: sessionmaker[Session],
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    owned: bool,
) -> None:
    from knut_vandrar_backend.api import tracking
    from knut_vandrar_backend.models.track import TrackCollection, TrackRoute
    from tests.test_kv55_domain import location

    client = postgres_editor_client
    for module in (routes, tracking):
        monkeypatch.setattr(module, "settings", replace(settings, media_root=tmp_path))

    place = location(client)
    result = client.post("/_test/published-hikes", json=_planned_payload(location_id=place))
    assert result.is_success, result.text
    hike_id = UUID(result.json()["id"])
    path = "/api/hikes/" + str(hike_id)
    assert client.post(f"/api/hike-imports/{hike_id}/unpublish").is_success
    stages = {number: str(uuid4()) for number in (3, 7, 10)}

    def range_patch(start: int | None, end: int | None) -> Response:
        before = client.get(path).json()
        changes = []
        for field, stage in (("start_stage", start), ("end_stage", end)):
            stage_id = None
            if stage is not None:
                stage_id = stages.get(stage, str(uuid4()))

            changes.append({"path": [field], "before": before[field], "value": stage_id})

        return client.patch(
            path,
            json={"context": {"published": False, "status": "planned"}, "changes": changes},
        )

    route_less = range_patch(3, 10)
    assert route_less.status_code == 422
    with migrated_postgres.begin() as db:
        if owned:
            owner_hike, owner_location = hike_id, None
        else:
            owner_hike, owner_location = None, UUID(place)

        collection = TrackCollection(
            name="Sparse route",
            source_id="sparse",
            hike_id=owner_hike,
            location_id=owner_location,
        )
        db.add(collection)
        db.flush()
        collection_id = str(collection.id)
        for position, stage in enumerate((3, 7, 10)):
            gpx = f"""<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1"><trk>
                <trkseg><trkpt lat="59" lon="{15 + position / 100}"/>
                <trkpt lat="59" lon="{15 + (position + 1) / 100}"/></trkseg></trk></gpx>"""
            db.add(
                TrackRoute(
                    id=UUID(stages[stage]),
                    source_id=str(stage),
                    collection_id=collection.id,
                    digest=store(tmp_path, gpx.encode()),
                    position=position,
                    details={"stage": str(stage)},
                )
            )

    select = client.patch(
        path,
        json={
            "context": {"published": False, "status": "planned"},
            "changes": [
                {"path": ["track_collection_id"], "before": None, "value": collection_id},
                {"path": ["route_direction"], "before": None, "value": "forward"},
            ],
        },
    )
    assert select.is_success, select.text
    full = client.get(path + "/planned-map")
    assert full.is_success, full.text
    for start, end in [(3, 10), (10, 3)]:
        saved = range_patch(start, end)
        assert saved.is_success, saved.text
        assert (saved.json()["start_stage"], saved.json()["end_stage"]) == (
            stages[start],
            stages[end],
        )
        assert client.get(path + "/route.gpx").is_success

    saved_route = client.get(path + "/planned-map").json()
    for invalid_start, invalid_end, field in [
        (1, 10, "start_stage"),
        (3, 9, "end_stage"),
        (None, 7, "start_stage"),
        (7, None, "end_stage"),
    ]:
        invalid = range_patch(invalid_start, invalid_end)
        assert invalid.status_code == 422
        assert invalid.json()["detail"][0]["loc"] == [field]
        assert client.get(path + "/planned-map").json() == saved_route

    assert range_patch(None, None).is_success
    assert len(client.get(path + "/planned-map").json()["stages"]) == len(full.json()["stages"])


def test_assignment_applicability_follows_the_persisted_owner_kind(
    editor_client: TestClient,
) -> None:
    hike_tag = create_tag(editor_client, "Expedition", applies_to=["hike"])
    trail_tag = create_tag(editor_client, "Path", applies_to=["trail"])
    area_tag = create_tag(editor_client, "Landscape", applies_to=["hiking_area"])
    result = editor_client.post("/_test/published-hikes", json=_planned_payload(tag_ids=[hike_tag]))
    assert result.is_success, result.text
    hike = result.json()
    with _db_session(editor_client) as db:
        owner = db.get(Hike, UUID(hike["id"]))
        assert owner is not None
        for selected, message in (
            ([UUID(trail_tag)], "unavailable"),
            ([UUID(hike_tag), UUID(hike_tag)], "only once"),
            ([uuid4()], "deleted"),
        ):
            with pytest.raises(TagViolation, match=message) as invalid_tags:
                write_assignments(db, owner, selected)

            assert invalid_tags.value.field == "tag_ids"
            assert assignments(db, owner) == [UUID(hike_tag)]

    base = {"source": {"name": "Woodland"}, "country_codes": ["SE"]}
    trail = editor_client.post("/api/locations", json={**base, "tag_ids": [trail_tag]}).json()
    path = "/api/locations/" + trail["id"]
    invalid = editor_client.put(path, json={**base, "kind": "area", "tag_ids": [trail_tag]})
    assert invalid.status_code == 422
    assert editor_client.get(path).json()["kind"] == "trail"
    area = editor_client.put(path, json={**base, "kind": "area", "tag_ids": [area_tag]})
    assert area.is_success, area.text
    assert [tag["id"] for tag in area.json()["tags"]] == [area_tag]


def delete_while_locked(db: Session, client: TestClient, tag_path: str, signature: str) -> Response:
    from time import monotonic, sleep

    from sqlalchemy import text

    with ThreadPoolExecutor(max_workers=1) as pool:
        try:
            pid = db.scalar(text("select pg_backend_pid()"))
            waiting = pool.submit(delete_confirmed, client, tag_path, signature)
            deadline = monotonic() + 5
            blocked = text(
                "select exists (select 1 from pg_stat_activity where :pid = any(pg_blocking_pids(pid)))"
            )
            while True:
                db.execute(text("select pg_stat_clear_snapshot()"))
                if db.scalar(blocked, {"pid": pid}):
                    break

                assert monotonic() < deadline and not waiting.done(), (
                    "Expected deletion to wait for the pending write"
                )
                sleep(0.01)

            db.commit()
        finally:
            db.rollback()

        return waiting.result(timeout=5)


def test_deletion_waits_for_publication_before_checking_the_last_tag(
    migrated_postgres: sessionmaker[Session], postgres_editor_client: TestClient
) -> None:
    from knut_vandrar_backend.hikes.editing import lock_editor
    from tests.test_kv55_domain import publishable_plan

    client = postgres_editor_client
    hike_id, _, tag_id = publishable_plan(client, publish=False)
    tag_path = f"{PATH}/{tag_id}"
    preview = deletion_preview(client, tag_path)
    with migrated_postgres() as db:
        hike = lock_editor(db, UUID(hike_id))
        hike.published = True
        response = delete_while_locked(db, client, tag_path, preview["signature"])

    assert response.status_code == 409
    assert "last tag" in response.json()["detail"]
    assert client.get(f"/api/hikes/{hike_id}").json()["publication_blockers"] == []


def test_assignment_can_commit_while_delete_waits_for_registry_lock(
    migrated_postgres: sessionmaker[Session], postgres_editor_client: TestClient
) -> None:
    client = postgres_editor_client
    tag = create_tag(client, "Rocky terrain")
    tag_path = f"{PATH}/{tag}"
    preview = deletion_preview(client, tag_path)
    hike = client.post("/_test/published-hikes", json=_planned_payload()).json()
    assert client.post(f"/api/hike-imports/{hike['id']}/unpublish").is_success
    with migrated_postgres() as db:
        owner = db.get_one(Hike, UUID(hike["id"]))
        write_assignments(db, owner, [UUID(tag)])
        response = delete_while_locked(db, client, tag_path, preview["signature"])

    assert response.status_code == 409
    updated = response.json()["detail"]["preview"]
    assert [item["id"] for item in updated["assignments"]] == [hike["id"]]
    assert delete_confirmed(client, tag_path, updated["signature"]).status_code == 204
