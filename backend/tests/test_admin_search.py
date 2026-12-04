import unicodedata
from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from knut_vandrar_backend.models.enums import PageKey, PageTemplate
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.location import LocationRegion, Region, RegionTranslation
from knut_vandrar_backend.models.page import PageDefinition, PageLocale
from knut_vandrar_backend.models.photo import Photo, PhotoTranslation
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
        ("trackCollection", first_id, True),
        ("hike", hike_id, False),
    ]
    assert hits[1]["related"]["title"] == "Ridge A"
    assert hits[0]["related"] is None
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
        db.add_all([region, hike, PageDefinition(key=PageKey.ABOUT, template=PageTemplate.ABOUT)])
        db.flush()
        photo = Photo(
            hike_id=hike.id, original_type="image/jpeg", digest="a" * 64, width=1, height=1
        )
        db.add(photo)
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
                PhotoTranslation(photo_id=photo.id, locale_code="en", alt="Cloudberries"),
                PageLocale(page_key="about", locale="sv", content={"title": "Northern journeys"}),
            ]
        )
        hike_id = str(hike.id)

    hits = {
        hit["entity"]: hit
        for hit in client.get("/api/admin-search", params={"q": "northern"}).json()
    }
    assert hits["region"]["related"]["id"] == trail["id"]
    assert "photo" not in hits
    (child,) = client.get("/api/admin-search", params={"q": "cloudberries"}).json()
    assert child["hike_id"] == hike_id
    assert child["related"]["id"] == hike_id
    assert hits["page"]["locale"] == "sv"
    assert hits["trail"]["name_match"]
    assert (
        client.get("/api/admin-search", params={"q": "lapland"}).json()[-1]["related"]["title"]
        == "Lapland"
    )


def test_exact_trail_precedes_partial_hike_and_related_template(client: TestClient) -> None:
    trail = client.post(
        "/api/locations", json={"english": {"name": "Bergslagsleden"}, "country_codes": ["SE"]}
    ).json()
    with _db_session(client) as db, db.begin():
        hike = Hike(location_id=UUID(trail["id"]))
        db.add(hike)
        db.flush()
        db.add_all(
            [
                HikeTranslation(
                    hike_id=hike.id,
                    locale_code="en",
                    title="Bergslagsleden in May",
                    slug="may",
                    summary_markdown="",
                ),
                TrackCollection(
                    location_id=UUID(trail["id"]),
                    name="Stages",
                    source_id="stages",
                    direction="forward",
                ),
            ]
        )
    hits = client.get("/api/admin-search", params={"q": "BERGSLAGSLEDEN"}).json()
    assert [row["entity"] for row in hits] == ["trail", "hike", "trackCollection"]
    assert hits[-1]["related"]["id"] == trail["id"]


@pytest.mark.parametrize(
    ("name", "plain"),
    [
        ("Åsöleden i Änggården", "asoleden i anggarden"),
        ("Příliš žluťoučký kůň", "prilis zlutoucky kun"),
    ],
)
def test_accent_folding_for_ranked_names_and_relationships(
    client: TestClient, name: str, plain: str
) -> None:
    trail = client.post(
        "/api/locations", json={"english": {"name": name}, "country_codes": ["SE"]}
    ).json()
    with _db_session(client) as db, db.begin():
        hike = Hike(location_id=UUID(trail["id"]))
        db.add(hike)
        db.flush()
        # A decomposed stored value must match the same queries as a precomposed name.
        title = unicodedata.normalize("NFD", name) + " in May"
        db.add_all(
            [
                HikeTranslation(
                    hike_id=hike.id, locale_code="en", title=title, slug="may", summary_markdown=""
                ),
                TrackCollection(
                    location_id=UUID(trail["id"]),
                    name="Stages",
                    direction="forward",
                    source_id="stages",
                ),
            ]
        )
    for query in (plain, plain.upper(), name.upper(), unicodedata.normalize("NFD", name)):
        hits = client.get("/api/admin-search", params={"q": query}).json()
        assert [(hit["entity"], hit["title"], hit["name_match"]) for hit in hits] == [
            ("trail", name, True),
            ("hike", title, True),
            ("trackCollection", "Stages", False),
        ]
        assert hits[-1]["related"]["title"] == name
    assert client.get("/api/admin-search", params={"q": "\u030c"}).json() == []


def test_localized_search_includes_original_spelling_relationships_and_deduplication(
    client: TestClient,
) -> None:
    from tests.test_field_translations import change, edit_source, location, read

    owner, _ = location(client)
    owner_id = owner.split("/")[-1]
    target = f"/api/translations/fields/location/name/{owner_id}"
    units = client.get(target).json()
    for unit in units:
        raw = "Žlutá řeka" if unit["locale"] == "cs" else "Žlutá řeka leden"
        assert change(client, target, unit, action="save", text=raw).is_success
    assert edit_source(client, owner, "name", "National Park", "English river").is_success
    assert change(client, target, read(client, target), action="revoke_approval").is_success
    with _db_session(client) as db, db.begin():
        hike = Hike(location_id=UUID(owner_id))
        db.add(hike)
        db.flush()
        db.add(
            HikeTranslation(
                hike_id=hike.id,
                locale_code="en",
                title="English hike",
                slug="english-hike",
                summary_markdown="",
            )
        )
    hits = client.get("/api/admin-search", params={"q": "zluta reka", "limit": 1}).json()
    assert [(hit["entity"], hit["title"], hit["name_match"]) for hit in hits] == [
        ("trail", "English river", True),
        ("hike", "English hike", False),
    ]
    assert (hits[0]["matched_locale"], hits[0]["matched_text"]) == ("cs", "Žlutá řeka")
    assert (hits[1]["related"]["matched_locale"], hits[1]["related"]["matched_text"]) == (
        "cs",
        "Žlutá řeka",
    )


def test_photo_search_uses_same_title_projection_in_all_languages(client: TestClient) -> None:
    with _db_session(client) as db, db.begin():
        hike = Hike()
        db.add(hike)
        db.flush()
        photo = Photo(
            hike_id=hike.id, original_type="image/jpeg", digest="a" * 64, width=1, height=1
        )
        db.add(photo)
        db.flush()
        db.add_all(
            [
                PhotoTranslation(
                    photo_id=photo.id, locale_code="en", alt="Moss", caption="English-only caption"
                ),
                PhotoTranslation(
                    photo_id=photo.id, locale_code="sv", alt="Mossa", caption="Svensk bildtext"
                ),
                PhotoTranslation(
                    photo_id=photo.id,
                    locale_code="cs",
                    alt="",
                    caption="Český les " + "p" * 160 + "distant tail",
                ),
            ]
        )
        owner = str(photo.id)
    for query in ("English-only caption", "Svensk bildtext", "distant tail"):
        assert client.get("/api/admin-search", params={"q": query}).json() == []
    for query, locale in (("Moss", None), ("Mossa", "sv"), ("Cesky les", "cs")):
        (hit,) = client.get("/api/admin-search", params={"q": query}).json()
        assert hit["id"] == owner and hit["title"] == "Moss"
        assert hit["matched_locale"] == locale
