"""Admin listings expose compact, deterministic discovery across the full dataset."""

from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.location import Region, RegionTranslation
from knut_vandrar_backend.models.page import PageLocale
from knut_vandrar_backend.models.track import TrackCollection
from tests.helpers import _db_session, _planned_payload, _png_image

LISTINGS = "/api/admin-listings"


@pytest.mark.parametrize(
    "resource",
    [
        "hikes",
        "locations",
        "regions",
        "achievements",
        "photos",
        "page-locales",
        "track-collections",
    ],
)
def test_listing_requires_admin_and_returns_an_empty_page(
    client: TestClient, resource: str
) -> None:
    path = f"{LISTINGS}/{resource}"
    assert client.get(path, headers={"Authorization": ""}).status_code == 401
    assert client.get(path).json() == {"items": [], "total": 0, "limit": 20, "offset": 0}


def test_search_sort_and_ties_span_server_pages(client: TestClient) -> None:
    with _db_session(client) as db, db.begin():
        for index in range(1, 252):
            entity_id = UUID(int=index)
            name = f"Region {index:03d}" if index < 249 else "Northern 100% plateau"
            db.add(Region(id=entity_id))
            db.add(RegionTranslation(region_id=entity_id, locale_code="en", name=name))
    path = f"{LISTINGS}/regions"
    pages = [
        client.get(path, params={"offset": offset, "limit": 100}).json() for offset in (0, 100, 200)
    ]
    items = [row for page in pages for row in page["items"]]
    assert all(page["total"] == 251 for page in pages)
    assert [len(page["items"]) for page in pages] == [100, 100, 51]
    assert len({row["id"] for row in items}) == 251
    assert items[-1]["title"] == "Region 248"
    matching = client.get(path, params={"q": "PLATEAU 100%", "limit": 1, "offset": 1}).json()
    assert matching["total"] == 3
    assert matching["items"][0]["id"] == str(UUID(int=250))
    assert client.get(path, params={"q": "%_"}).json()["total"] == 0
    assert (
        client.get(path, params={"sort": "title-desc", "limit": 1}).json()["items"][0]["title"]
        == "Region 248"
    )


def test_hikes_keep_drafts_and_use_card_and_photo_thumbnails(client: TestClient) -> None:
    trail = client.post(
        "/api/locations",
        json={"english": {"name": "Muddus National Park"}, "country_codes": ["SE"]},
    ).json()
    hike = client.post(
        "/_test/published-hikes", json=_planned_payload(location_id=trail["id"])
    ).json()
    cover = client.put(f"/api/hikes/{hike['id']}/cover-image", content=_png_image((80, 40))).json()
    photo = client.post(f"/api/hikes/{hike['id']}/photos", content=_png_image((80, 40))).json()
    draft_id = UUID(int=1)
    with _db_session(client) as db, db.begin():
        db.add(Hike(id=draft_id, published=False, status=HikeStatus.ABORTED))
        db.add(
            HikeTranslation(
                hike_id=draft_id, locale_code="en", title="", slug="draft", summary_markdown=""
            )
        )

    hikes = client.get(f"{LISTINGS}/hikes", params={"sort": "recent"}).json()["items"]
    assert [row["id"] for row in hikes] == [hike["id"], str(draft_id)]
    assert hikes[0]["context"] == "Muddus National Park"
    assert hikes[0]["start_at"] == "2026-05-01T09:00:00Z"
    assert hikes[0]["thumbnail_url"] == cover["cover_sources"]["card"].removeprefix(
        "http://testserver"
    )
    assert client.get(hikes[0]["thumbnail_url"]).headers["content-type"] == "image/webp"
    assert not hikes[1]["published"] and hikes[1]["title"] == ""
    assert client.get(f"{LISTINGS}/hikes", params={"q": "park highlands"}).json()["total"] == 1
    assert client.get(f"{LISTINGS}/hikes", params={"status": "unknown"}).json()["total"] == 0
    aborted = client.get(f"{LISTINGS}/hikes", params={"status": "aborted"}).json()["items"]
    assert [row["id"] for row in aborted] == [str(draft_id)]

    photos = client.get(f"{LISTINGS}/photos", params={"q": "highlands"}).json()["items"]
    assert len(photos) == 1
    assert photos[0]["thumbnail_url"] == photo["thumbnail_url"]
    assert client.get(photos[0]["thumbnail_url"]).headers["content-type"] == "image/webp"


def test_tracks_include_every_attachment_and_filter_hike_use(client: TestClient) -> None:
    trail = client.post(
        "/api/locations", json={"english": {"name": "Sarek"}, "country_codes": ["SE"]}
    ).json()
    with _db_session(client) as db, db.begin():
        used = TrackCollection(name="A Selected", source_id="selected")
        db.add_all(
            [
                used,
                TrackCollection(name="B Unattached", source_id="unattached"),
                TrackCollection(
                    name="C Trail",
                    source_id="trail",
                    location_id=UUID(trail["id"]),
                    direction="backward",
                ),
            ]
        )
        db.flush()
        db.add(Hike(track_collection_id=used.id))
    path = f"{LISTINGS}/track-collections"
    rows = client.get(path).json()["items"]
    assert [row["status"] for row in rows] == ["hike", "unattached", "trail"]
    assert rows[-1]["direction"] == "backward"
    attached = client.get(path, params={"status": "hike"}).json()["items"]
    assert [row["title"] for row in attached] == ["A Selected"]


def test_page_search_includes_page_key_and_keeps_each_locale_independent(
    client: TestClient,
) -> None:
    with _db_session(client) as db, db.begin():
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
    rows = client.get(f"{LISTINGS}/page-locales", params={"q": "about", "status": "sv"}).json()[
        "items"
    ]
    assert len(rows) == 1
    assert rows[0]["title"] == "Om mig" and rows[0]["published"] is False
    assert "content" not in rows[0]
