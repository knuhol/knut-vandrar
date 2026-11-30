from uuid import UUID

from fastapi.testclient import TestClient

from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.location import LocationRegion, Region, RegionTranslation
from knut_vandrar_backend.models.page import PageLocale
from knut_vandrar_backend.models.photo import Photo
from knut_vandrar_backend.models.track import TrackCollection
from tests.helpers import _db_session


def test_search_matches_names_and_named_relations_in_both_directions(client: TestClient) -> None:
    with _db_session(client) as db, db.begin():
        hike = Hike()
        db.add(hike)
        db.flush()
        db.add(
            HikeTranslation(
                hike_id=hike.id,
                locale_code="en",
                title="Autumn 100%",
                slug="autumn",
                summary_markdown="",
            )
        )
        tracks = [
            TrackCollection(hike_id=hike.id, name=name, source_id=name)
            for name in ("Ridge A", "Ridge B")
        ]
        db.add_all(tracks)
        db.flush()
        hike_id, first_id = str(hike.id), str(tracks[0].id)

    path = "/api/admin-search"
    assert client.get(path, params={"q": "ridge"}, headers={"Authorization": ""}).status_code == 401
    hits = client.get(path, params={"q": "RIDGE", "limit": 1}).json()
    assert [(hit["entity"], hit["id"], hit["name_match"]) for hit in hits] == [
        ("hike", hike_id, False),
        ("trackCollection", first_id, True),
    ]
    assert hits[0]["related"]["title"] == "Ridge A"
    assert hits[1]["related"]["id"] == hike_id
    reverse = client.get(path, params={"q": "%"}).json()
    assert len(reverse) == 3
    assert all(hit["related"]["title"] == "Autumn 100%" for hit in reverse if not hit["name_match"])
    assert client.get(path, params={"q": "_"}).json() == []


def test_search_preserves_location_kinds_child_owners_and_page_variants(client: TestClient) -> None:
    trail = client.post(
        "/api/locations", json={"english": {"name": "Northern trail"}, "country_codes": ["SE"]}
    ).json()
    with _db_session(client) as db, db.begin():
        region = Region()
        hike = Hike(location_id=UUID(trail["id"]))
        db.add_all([region, hike])
        db.flush()
        db.add_all(
            [
                HikeTranslation(
                    hike_id=hike.id,
                    locale_code="en",
                    title="Northern walk",
                    slug="northern-walk",
                    summary_markdown="",
                ),
                RegionTranslation(region_id=region.id, locale_code="en", name="Lapland"),
                LocationRegion(location_id=UUID(trail["id"]), region_id=region.id),
                Photo(
                    hike_id=hike.id, original_type="image/jpeg", digest="a" * 64, width=1, height=1
                ),
                PageLocale(page_key="about", locale="sv", content={"title": "Northern journeys"}),
            ]
        )
        hike_id = str(hike.id)

    hits = {
        hit["entity"]: hit
        for hit in client.get("/api/admin-search", params={"q": "northern"}).json()
    }
    assert hits["region"]["related"]["id"] == trail["id"]
    assert hits["photo"]["hike_id"] == hike_id
    assert hits["photo"]["related"]["id"] == hike_id
    assert hits["page"]["locale"] == "sv"
    assert hits["trail"]["name_match"]
    assert (
        client.get("/api/admin-search", params={"q": "lapland"}).json()[-1]["related"]["title"]
        == "Lapland"
    )
