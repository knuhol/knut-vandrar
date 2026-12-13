"""Admin listings expose compact, deterministic discovery across the full dataset."""

from typing import get_args
from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from knut_vandrar_backend.api.admin_listings import ListingResource, listings
from knut_vandrar_backend.models.enums import HikeStatus, PageKey, PageTemplate, RouteDirection
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.location import HikingLocation, LocationTranslation
from knut_vandrar_backend.models.page import PageDefinition, PageLocale
from knut_vandrar_backend.models.track import TrackCollection
from tests.helpers import _db_session, _planned_payload, _png_image, _select_uploaded_cover

LISTINGS = "/api/admin-listings"


@pytest.mark.parametrize(
    "resource",
    [
        "hikes",
        "locations",
        "achievements",
        "photos",
        "page-locales",
        "track-collections",
    ],
)
def test_listing_requires_admin_and_returns_an_empty_page(
    reader_client: TestClient, editor_client: TestClient, resource: str
) -> None:
    path = f"{LISTINGS}/{resource}"
    assert reader_client.get(path).status_code == 401
    assert editor_client.get(path).json() == {"items": [], "total": 0, "limit": 20, "offset": 0}


def test_retired_region_contract_matches_listing_dispatch(editor_client: TestClient) -> None:
    assert set(get_args(ListingResource)) == set(listings)
    assert editor_client.get(f"{LISTINGS}/regions").status_code == 422
    assert editor_client.get("/api/regions").status_code == 404
    schema = editor_client.get("/openapi.json").json()
    assert not any("Region" in name for name in schema["components"]["schemas"])


def test_search_sort_and_ties_span_server_pages(editor_client: TestClient) -> None:
    with _db_session(editor_client) as db, db.begin():
        for index in range(1, 252):
            entity_id = UUID(int=index)

            if index < 249:
                name = f"Region {index:03d}"
            else:
                name = "Northern 100% plateau"

            db.add(HikingLocation(id=entity_id))
            db.add(LocationTranslation(location_id=entity_id, locale_code="en", name=name))

    path = f"{LISTINGS}/locations"
    pages = [
        editor_client.get(path, params={"offset": offset, "limit": 100}).json()
        for offset in (0, 100, 200)
    ]
    items = [row for page in pages for row in page["items"]]
    assert all(page["total"] == 251 for page in pages)
    assert [len(page["items"]) for page in pages] == [100, 100, 51]
    assert len({row["id"] for row in items}) == 251
    assert items[-1]["title"] == "Region 248"
    matching = editor_client.get(path, params={"q": "PLATEAU 100%", "limit": 1, "offset": 1}).json()
    assert matching["total"] == 3
    assert matching["items"][0]["id"] == str(UUID(int=250))
    assert editor_client.get(path, params={"q": "%_"}).json()["total"] == 0
    assert (
        editor_client.get(path, params={"sort": "title-desc", "limit": 1}).json()["items"][0][
            "title"
        ]
        == "Region 248"
    )


def test_hikes_keep_drafts_and_use_card_and_photo_thumbnails(editor_client: TestClient) -> None:
    trail = editor_client.post(
        "/api/locations",
        json={"english": {"name": "Muddus National Park"}, "country_codes": ["SE"]},
    ).json()
    hike = editor_client.post(
        "/_test/published-hikes", json=_planned_payload(location_id=trail["id"])
    ).json()
    cover = _select_uploaded_cover(editor_client, hike["id"], _png_image((80, 40)))
    photo = editor_client.post(
        f"/api/hikes/{hike['id']}/photos", content=_png_image((80, 40))
    ).json()
    draft_id = UUID(int=1)
    with _db_session(editor_client) as db, db.begin():
        db.add(Hike(id=draft_id, published=False, status=HikeStatus.ABORTED))
        db.add(
            HikeTranslation(
                hike_id=draft_id, locale_code="en", title="", slug="draft", summary_markdown=""
            )
        )

    hikes = editor_client.get(f"{LISTINGS}/hikes", params={"sort": "recent"}).json()["items"]
    assert [row["id"] for row in hikes] == [hike["id"], str(draft_id)]
    selected = editor_client.get(f"{LISTINGS}/hikes", params={"entity_id": hike["id"]}).json()
    assert selected["total"] == 1 and selected["items"] == [hikes[0]]
    directory = editor_client.get(
        f"{LISTINGS}/locations/directory", params={"entity_id": str(draft_id)}
    ).json()
    assert directory["items"] == [] and directory["total"] == 0
    assert hikes[0]["context"] == "Muddus National Park"
    assert hikes[0]["start_at"] == "2026-05-01T09:00:00Z"
    assert hikes[0]["thumbnail_url"] == cover["cover_sources"]["card"].removeprefix(
        "http://testserver"
    )
    assert editor_client.get(hikes[0]["thumbnail_url"]).headers["content-type"] == "image/webp"
    assert not hikes[1]["published"] and hikes[1]["title"] == ""
    assert (
        editor_client.get(f"{LISTINGS}/hikes", params={"q": "park highlands"}).json()["total"] == 1
    )
    assert editor_client.get(f"{LISTINGS}/hikes", params={"status": "unknown"}).json()["total"] == 0
    aborted = editor_client.get(f"{LISTINGS}/hikes", params={"status": "aborted"}).json()["items"]
    assert [row["id"] for row in aborted] == [str(draft_id)]

    photos = editor_client.get(f"{LISTINGS}/photos", params={"q": "highlands"}).json()
    assert photos["total"] == len(photos["items"]) == 2
    by_id = {row["id"]: row for row in photos["items"]}
    assert set(by_id) == {cover["cover_photo_id"], photo["id"]}
    assert by_id[photo["id"]]["thumbnail_url"] == photo["thumbnail_url"]
    assert editor_client.get(photo["thumbnail_url"]).headers["content-type"] == "image/webp"


def test_tracks_include_every_attachment_and_filter_hike_use(editor_client: TestClient) -> None:
    trail = editor_client.post(
        "/api/locations", json={"english": {"name": "Sarek"}, "country_codes": ["SE"]}
    ).json()
    with _db_session(editor_client) as db, db.begin():
        hike = Hike(location_id=UUID(trail["id"]))
        db.add(hike)
        db.flush()
        used = TrackCollection(name="A Selected", source_id="selected", hike_id=hike.id)
        db.add_all(
            [
                used,
                TrackCollection(
                    name="B Reusable", source_id="spare", location_id=UUID(trail["id"])
                ),
            ]
        )
        db.flush()
        hike.track_collection_id = used.id
        hike.route_direction = RouteDirection.BACKWARD

    path = f"{LISTINGS}/track-collections"
    rows = editor_client.get(path).json()["items"]
    assert [row["status"] for row in rows] == ["hike", "trail"]
    assert [row["can_delete"] for row in rows] == [False, True]
    attached = editor_client.get(path, params={"status": "hike"}).json()["items"]
    assert [row["title"] for row in attached] == ["A Selected"]


def test_page_search_includes_page_key_and_keeps_each_locale_independent(
    editor_client: TestClient,
) -> None:
    with _db_session(editor_client) as db, db.begin():
        db.add(PageDefinition(key=PageKey.ABOUT, template=PageTemplate.ABOUT))
        db.flush()
        db.add_all(
            [
                PageLocale(
                    page_key="about", locale="en", published=True, content={"title": "About me"}
                ),
                PageLocale(
                    page_key="about",
                    locale="sv",
                    published=False,
                    content={"title": "Om mig", "body_markdown": "Private draft"},
                ),
            ]
        )

    rows = editor_client.get(
        f"{LISTINGS}/page-locales", params={"q": "about", "status": "sv"}
    ).json()["items"]
    assert len(rows) == 1
    assert rows[0]["title"] == "Om mig" and rows[0]["published"] is False
    assert "content" not in rows[0]


def test_location_directory_counts_only_direct_owners_and_preserves_links(
    reader_client: TestClient,
    editor_client: TestClient,
) -> None:
    trail = editor_client.post(
        "/api/locations", json={"english": {"name": "Trail"}, "country_codes": ["SE"]}
    ).json()
    editor_client.post(
        "/api/locations",
        json={"kind": "area", "english": {"name": "Area"}, "country_codes": ["FI"]},
    ).json()
    with _db_session(editor_client) as db, db.begin():
        hike = Hike(location_id=UUID(trail["id"]), published=False)
        db.add(hike)
        db.flush()
        db.add_all(
            [
                HikeTranslation(
                    hike_id=hike.id,
                    locale_code="en",
                    title="Walk",
                    summary_markdown="",
                    slug="walk",
                ),
                TrackCollection(
                    location_id=UUID(trail["id"]),
                    name="Trail route",
                    source_id="trail",
                ),
                TrackCollection(hike_id=hike.id, name="Recorded route", source_id="hike"),
            ]
        )

    directory = f"{LISTINGS}/locations/directory"
    assert reader_client.get(directory).status_code == 401
    first = editor_client.get(directory, params={"limit": 1}).json()
    assert first["total"] == 2
    assert first["items"][0]["kind"] == "area"
    assert first["items"][0]["hike_count"] == 0
    second = editor_client.get(directory, params={"limit": 1, "offset": 1}).json()["items"][0]
    assert (second["hike_count"], second["track_collection_count"]) == (1, 1)
    assert second["has_published_hikes"] is False
    assert second["country_codes"] == ["SE"]
    path = f"{LISTINGS}/locations/{trail['id']}"
    assert reader_client.get(f"{path}/hikes").status_code == 401
    assert [row["name"] for row in editor_client.get(f"{path}/hikes").json()["items"]] == ["Walk"]
    assert [
        row["name"] for row in editor_client.get(f"{path}/track-collections").json()["items"]
    ] == ["Trail route"]


def test_location_links_search_before_counting_and_paging(editor_client: TestClient) -> None:
    trail = editor_client.post(
        "/api/locations", json={"english": {"name": "Search trail"}, "country_codes": ["SE"]}
    ).json()
    with _db_session(editor_client) as db, db.begin():
        db.add_all(
            TrackCollection(location_id=UUID(trail["id"]), name=name, source_id=name)
            for name in ("Autumn walk", "Boulder walk", "Cedar walk", "Zeta ridge", "Zeta loop")
        )

    path = f"{LISTINGS}/locations/{trail['id']}/track-collections"
    matches = editor_client.get(path, params={"query": " ZETA ", "limit": 1, "offset": 1}).json()
    assert matches["total"] == 2
    assert [row["name"] for row in matches["items"]] == ["Zeta ridge"]
    assert editor_client.get(path, params={"query": "%"}).json()["total"] == 0


def test_named_relationships_are_reciprocal(editor_client: TestClient) -> None:
    area = editor_client.post(
        "/api/locations",
        json={"kind": "area", "english": {"name": "Forest"}, "country_codes": ["SE"]},
    ).json()
    with _db_session(editor_client) as db, db.begin():
        hike = Hike(location_id=UUID(area["id"]))
        db.add(hike)
        db.flush()
        db.add(
            HikeTranslation(
                hike_id=hike.id,
                locale_code="en",
                title="Forest walk",
                slug="forest",
                summary_markdown="",
            )
        )
        current = TrackCollection(name="Current route", source_id="current", hike_id=hike.id)
        db.add(current)
        db.flush()
        hike.track_collection_id = current.id
        hike.route_direction = RouteDirection.FORWARD
        hike_id = str(hike.id)

    row = editor_client.get(f"{LISTINGS}/hikes").json()["items"][0]
    assert {(link["name"], link["role"]) for link in row["relations"]} == {
        ("Forest", "location"),
        ("Current route", "selected"),
        ("Current route", "owned"),
    }
    tracks = editor_client.get(f"{LISTINGS}/track-collections").json()["items"]
    assert [row["title"] for row in tracks] == ["Current route"]
    assert [(link["id"], link["role"]) for link in tracks[0]["relations"]] == [
        (hike_id, "owner"),
        (hike_id, "selected"),
    ]


def test_grouped_hike_paging_keeps_active_and_planned_hikes_first(
    editor_client: TestClient,
) -> None:
    with _db_session(editor_client) as db, db.begin():
        db.add_all(
            Hike(id=UUID(int=index), status=status)
            for index, status in enumerate(
                [HikeStatus.COMPLETED, HikeStatus.PLANNED, HikeStatus.ONGOING], start=1
            )
        )

    for sort in ["recent", "title-asc", "title-desc"]:
        rows = editor_client.get(
            f"{LISTINGS}/hikes", params={"grouped": True, "sort": sort, "limit": 2}
        ).json()["items"]
        assert [row["status"] for row in rows] == ["ongoing", "planned"]
