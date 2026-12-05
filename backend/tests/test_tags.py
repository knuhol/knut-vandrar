"""Tag invariants across registry, assignment, translations and route processing."""

from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import timedelta
from pathlib import Path
from threading import Barrier
from uuid import UUID

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tag import TagEntity
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tags.service import assignments, write_assignments
from knut_vandrar_backend.tracking import routes
from knut_vandrar_backend.tracks.gpx import store
from tests.helpers import _db_session, _planned_payload
from tests.test_dependency_integrity import migrated_postgres as migrated_postgres

PATH = "/api/admin/tags"


def create_tag(client: TestClient, name: str, **fields: object) -> str:
    response = client.post(PATH, json={"english": {"name": name}, "icon": "tag", **fields})
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def test_group_order_member_moves_and_deletion_preserve_assignments(client: TestClient) -> None:
    first = create_tag(client, "Mountains")
    group = client.post(f"{PATH}/groups", json={"name": "Terrain"}).json()["id"]
    second = create_tag(client, "Coast", group_id=group)
    third = create_tag(client, "Inland", group_id=group)
    last = create_tag(client, "Long hike")
    registry = client.get(PATH).json()
    assert [row["id"] for row in registry["order"]] == [first, group, last]
    assert [row["id"] for row in registry["tags"]] == [first, second, third, last]
    order = [registry["order"][2], *registry["order"][:2]]
    result = client.put(f"{PATH}/order", json={"before": registry["order"], "order": order})
    assert [row["id"] for row in result.json()["tags"]] == [last, first, second, third]
    result = client.put(
        f"{PATH}/groups/{group}",
        json={
            "name": "Terrain",
            "applies_to": ["trail"],
            "expected_members": [second, third],
            "members": [{"id": third}, {"id": second}, {"id": first}],
        },
    )
    assert result.is_success, result.text
    trail = client.post(
        "/api/locations",
        json={
            "english": {"name": "Coastal path"},
            "country_codes": ["SE"],
            "tag_ids": [first, last],
        },
    )
    assert trail.is_success, trail.text
    assert [tag["id"] for tag in trail.json()["tags"]] == [last, first]
    assert client.delete(f"{PATH}/groups/{group}").status_code == 204
    saved = client.get(PATH).json()
    assert [row["id"] for row in saved["order"]] == [last, third, second, first]
    assert all(row["applies_to"] == ["trail"] for row in saved["tags"][1:])
    detail = client.get("/api/locations/" + trail.json()["id"]).json()
    assert [tag["id"] for tag in detail["tags"]] == [last, first]
    assert client.delete(f"{PATH}/{first}").status_code == 204
    assert client.get("/api/locations/" + trail.json()["id"]).json()["tags"] == [detail["tags"][0]]


def test_duplicate_names_similarity_and_icon_validation(client: TestClient) -> None:
    tag = create_tag(client, "Coastal ridge")
    duplicate = client.post(
        PATH,
        json={
            "english": {"name": "  COASTAL\t RIDGE  "},
            "icon": "tag",
            "acknowledged_matches": [tag],
        },
    )
    assert duplicate.status_code == 422
    assert duplicate.json()["detail"][0]["code"] == "duplicate_tag"
    fuzzy = client.post(PATH, json={"english": {"name": "Ridge, coastal"}, "icon": "mountain"})
    assert fuzzy.status_code == 422
    assert fuzzy.json()["detail"][0]["matches"][0]["id"] == tag
    create_tag(client, "Ridge, coastal", acknowledged_matches=[tag])
    assert (
        client.post(PATH, json={"english": {"name": "River"}, "icon": "unknown-icon"}).status_code
        == 422
    )


def test_incompatible_scope_membership_and_atomic_editor_write(client: TestClient) -> None:
    group = client.post(f"{PATH}/groups", json={"name": "Waymarking"}).json()["id"]
    marked = create_tag(client, "Marked", group_id=group)
    unmarked = create_tag(client, "Unmarked", group_id=group, acknowledged_matches=[marked])
    standalone = create_tag(client, "Paint blazes")
    base = {"english": {"name": "Forest"}, "country_codes": ["SE"], "kind": "area"}
    created = client.post("/api/locations", json={**base, "tag_ids": [marked, standalone]})
    assert created.is_success, created.text
    path = "/api/locations/" + created.json()["id"]
    rejected = client.put(
        path, json={**base, "english": {"name": "Wrong"}, "tag_ids": [marked, unmarked]}
    )
    assert rejected.status_code == 422
    assert "Remove one" in rejected.json()["detail"][0]["msg"]
    assert client.get(path).json()["name"] == "Forest"
    incompatible = client.put(
        f"{PATH}/groups/{group}",
        json={"name": "Waymarking", "applies_to": ["trail"]},
    )
    assert incompatible.status_code == 422
    assert incompatible.json()["detail"][0]["affected"][0]["entity"] == "hiking_area"
    availability = client.post(
        f"{PATH}/membership-options",
        json={"members": [marked, unmarked], "applies_to": None},
    )
    assert availability.json() == [
        {"tag_id": standalone, "reason": "conflict", "conflicting_tag": "Marked", "affected": []}
    ]
    preview = client.post(
        f"{PATH}/membership-options",
        json={"members": [marked, unmarked], "candidates": [standalone]},
    )
    assert preview.is_success, preview.text
    assert preview.json()[0]["affected"] == [
        {"id": created.json()["id"], "name": "Forest", "entity": "hiking_area"}
    ]
    conflicting = client.put(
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
    assert client.get(f"{PATH}/{standalone}").json()["group_id"] is None
    assert client.delete(f"{PATH}/groups/{group}").status_code == 204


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
            db.add(TagTranslation(tag_id=tag.id, name=name, locale_code="en"))

    barrier = Barrier(2)

    def assign(tag_id: UUID) -> bool:
        with migrated_postgres.begin() as db:
            hike = db.get(Hike, hike_id)
            assert hike is not None
            barrier.wait(timeout=5)
            from knut_vandrar_backend.tags.service import lock_registry

            lock_registry(db)
            try:
                write_assignments(db, hike, [*assignments(db, hike), tag_id], TagEntity.HIKE)
            except HTTPException as error:
                assert error.status_code == 422
                return False
            return True

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(assign, ids)) == [False, True]
    with migrated_postgres() as db:
        saved = db.get(Hike, hike_id)
        assert saved is not None
        assert len(assignments(db, saved)) == 1


def test_changes_to_tags_leave_compiled_route_and_hike_projection_intact(
    client: TestClient,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from knut_vandrar_backend.api import tracking
    from knut_vandrar_backend.models.enums import HikeStatus
    from knut_vandrar_backend.models.overnight import OvernightStay
    from knut_vandrar_backend.models.track import TrackCollection, TrackRoute
    from knut_vandrar_backend.models.tracking import GarminPoint, GarminSettings, GarminSync
    from knut_vandrar_backend.stages.service import reconcile
    from tests.test_garmin_tracking import _fix

    monkeypatch.setattr(routes, "settings", replace(settings, media_root=tmp_path))
    monkeypatch.setattr(
        tracking, "settings", replace(settings, garmin_mapshare_username="test-only")
    )
    first = create_tag(client, "Full trail")
    second = create_tag(client, "Loop", icon="repeat")
    hike = client.post("/_test/published-hikes", json=_planned_payload()).json()
    hike_id = UUID(hike["id"])
    fixes = [_fix(0, 15), _fix(10, 15.003), _fix(20, 15.006)]
    now = fixes[-1].recorded_at + timedelta(minutes=1)
    with _db_session(client) as db, db.begin():
        entry = db.get(Hike, hike_id)
        assert entry is not None
        entry.status = HikeStatus.ONGOING
        entry.actual_start_at = fixes[0].recorded_at
        collection = TrackCollection(name="Test route", source_id="route", details={"staged": True})
        db.add(collection)
        db.flush()
        entry.track_collection_id = collection.id
        for position, (start, end) in enumerate(((15, 15.003), (15.003, 15.006))):
            gpx = f"""<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1"><trk>
                <trkseg><trkpt lat="59" lon="{start}"/><trkpt lat="59" lon="{end}"/></trkseg>
                </trk></gpx>"""
            db.add(
                TrackRoute(
                    source_id=str(position),
                    collection_id=collection.id,
                    digest=store(tmp_path, gpx.encode()),
                    details={"source_order": position, "stage": str(position + 1)},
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
                GarminSettings(id=1, active=True, password="synthetic test configuration"),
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
        assert reconcile(db, entry, route, fixes) == 2

    path = "/api/hikes/" + str(hike_id)
    before = client.get(path).json()
    map_before = client.get(path + "/planned-map")
    gpx_before = client.get(path + "/route.gpx")
    stages_before = client.get(path + "/stages")
    assert map_before.is_success and gpx_before.is_success and stages_before.is_success
    with _db_session(client) as db:
        entry = db.get(Hike, hike_id)
        assert entry is not None
        live_before = tracking.read_tracking_progress(
            db, entry, now, replaying=False, include_stages=True
        )
        assert live_before.position is not None
        assert live_before.completed is not None and live_before.completed > 0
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
                {"path": ["english", "name"], "before": "Full trail", "value": "Entire route"}
            ],
        },
    )
    assert name.is_success, name.text
    order = client.get(PATH).json()["order"]
    assert client.put(f"{PATH}/order", json={"before": order, "order": order[::-1]}).is_success
    assert client.delete(f"{PATH}/{second}").is_success
    after = client.get(path).json()
    assert after.pop("tags")[0]["name"] == "Entire route"
    before.pop("tags")
    assert before == after
    assert after["overnights"] == [{"accommodation_type": "tent", "night_count": 1}]
    assert client.get(path + "/planned-map").json() == map_before.json()
    assert client.get(path + "/route.gpx").content == gpx_before.content
    assert client.get(path + "/stages").json() == stages_before.json()
    with _db_session(client) as db:
        entry = db.get(Hike, hike_id)
        assert entry is not None
        assert routes.compiled_route(db, entry) is route
        assert reconcile(db, entry, route, fixes) == 2
        assert (
            tracking.read_tracking_progress(db, entry, now, replaying=False, include_stages=True)
            == live_before
        )


def test_tag_search_and_group_usage_return_all_relationship_counts(client: TestClient) -> None:
    group = client.post(f"{PATH}/groups", json={"name": "Landscape"}).json()["id"]
    tag = create_tag(client, "Wetlands", group_id=group)
    for name in ("Amber trail", "Birch trail"):
        result = client.post(
            "/api/locations",
            json={
                "kind": "trail",
                "country_codes": ["SE"],
                "english": {"name": name},
                "tag_ids": [tag],
            },
        )
        assert result.is_success, result.text
    result = client.post(
        "/api/locations",
        json={
            "kind": "area",
            "country_codes": ["SE"],
            "english": {"name": "Low valley"},
            "tag_ids": [tag],
        },
    )
    assert result.is_success, result.text
    response = client.get("/api/admin-search", params={"q": "Wetlands"})
    assert response.is_success, response.text
    hit = next(row for row in response.json() if row["entity"] == "tag")
    assert [(row["entity"], row["count"], row["first"]["name"]) for row in hit["tag_usage"]] == [
        ("hiking_area", 1, "Low valley"),
        ("trail", 2, "Amber trail"),
    ]
    assert client.get(f"{PATH}/groups/{group}/usage-summary").json() == hit["tag_usage"]
    linked = client.get(
        f"{PATH}/groups/{group}/usage", params={"entity": "trail", "query": "Birch"}
    )
    assert linked.is_success, linked.text
    assert linked.json()["total"] == 1
    assert linked.json()["items"][0]["name"] == "Birch trail"
