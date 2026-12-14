import unicodedata
from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from knut_vandrar_backend.models.enums import PageKey, PageTemplate
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.page import PageDefinition, PageLocale
from knut_vandrar_backend.models.photo import Photo, PhotoDerivative, PhotoTranslation
from knut_vandrar_backend.models.track import TrackCollection
from tests.helpers import _db_session


def test_search_matches_names_and_named_relations_in_both_directions(
    reader_client: TestClient, editor_client: TestClient
) -> None:
    with _db_session(editor_client) as db, db.begin():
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
        track = TrackCollection(hike_id=hike.id, name="Ridge A", source_id="ridge")
        db.add(track)
        db.flush()
        hike_id, first_id = str(hike.id), str(track.id)

    path = "/api/admin-search"
    assert reader_client.get(path, params={"q": "ridge"}).status_code == 401
    hits = editor_client.get(path, params={"q": "RIDGE", "limit": 1}).json()
    assert [(hit["entity"], hit["id"], hit["name_match"]) for hit in hits] == [
        ("trackCollection", first_id, True),
        ("hike", hike_id, False),
    ]
    assert hits[1]["related"]["title"] == "Ridge A"
    assert hits[0]["related"] is None
    reverse = editor_client.get(path, params={"q": "%"}).json()
    assert len(reverse) == 2
    assert all(hit["related"]["title"] == "Autumn 100%" for hit in reverse if not hit["name_match"])
    assert editor_client.get(path, params={"q": "_"}).json() == []


def _search_photo(hike_id: UUID) -> Photo:
    return Photo(
        hike_id=hike_id,
        original_type="image/jpeg",
        digest="a" * 64,
        derivatives={
            "thumbnail": PhotoDerivative(kind="thumbnail", sha256="b" * 64, width=1),
            "fullscreen": PhotoDerivative(kind="fullscreen", sha256="c" * 64, width=1),
        },
        width=1,
        height=1,
    )


def test_search_preserves_location_kinds_child_owners_and_page_variants(
    editor_client: TestClient,
) -> None:
    trail = editor_client.post(
        "/api/locations", json={"english": {"name": "Northern trail"}, "country_codes": ["SE"]}
    ).json()
    with _db_session(editor_client) as db, db.begin():
        hike = Hike(location_id=UUID(trail["id"]))
        db.add_all([hike, PageDefinition(key=PageKey.ABOUT, template=PageTemplate.ABOUT)])
        db.flush()
        photo = _search_photo(hike.id)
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
                PhotoTranslation(photo_id=photo.id, locale_code="en", alt="Cloudberries"),
                PageLocale(page_key="about", locale="sv", content={"title": "Northern journeys"}),
            ]
        )
        hike_id = str(hike.id)

    hits = {
        hit["entity"]: hit
        for hit in editor_client.get("/api/admin-search", params={"q": "northern"}).json()
    }
    assert hits["hike"]["name_match"]
    assert "photo" not in hits
    (child,) = editor_client.get("/api/admin-search", params={"q": "cloudberries"}).json()
    assert child["hike_id"] == hike_id
    assert child["related"]["id"] == hike_id
    assert hits["page"]["locale"] == "sv"
    assert hits["trail"]["name_match"]


def test_exact_trail_precedes_partial_hike_and_related_template(editor_client: TestClient) -> None:
    trail = editor_client.post(
        "/api/locations", json={"english": {"name": "Bergslagsleden"}, "country_codes": ["SE"]}
    ).json()
    with _db_session(editor_client) as db, db.begin():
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
                ),
            ]
        )

    hits = editor_client.get("/api/admin-search", params={"q": "BERGSLAGSLEDEN"}).json()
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
    editor_client: TestClient, name: str, plain: str
) -> None:
    trail = editor_client.post(
        "/api/locations", json={"english": {"name": name}, "country_codes": ["SE"]}
    ).json()
    with _db_session(editor_client) as db, db.begin():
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
                    source_id="stages",
                ),
            ]
        )

    for query in (plain, plain.upper(), name.upper(), unicodedata.normalize("NFD", name)):
        hits = editor_client.get("/api/admin-search", params={"q": query}).json()
        assert [(hit["entity"], hit["title"], hit["name_match"]) for hit in hits] == [
            ("trail", name, True),
            ("hike", title, True),
            ("trackCollection", "Stages", False),
        ]
        assert hits[-1]["related"]["title"] == name

    assert editor_client.get("/api/admin-search", params={"q": "\u030c"}).json() == []


def test_localized_search_includes_original_spelling_relationships_and_deduplication(
    editor_client: TestClient,
) -> None:
    from tests.test_field_translations import change, edit_source, location, read

    owner, _ = location(editor_client)
    owner_id = owner.split("/")[-1]
    target = f"/api/translations/fields/location/name/{owner_id}"
    units = editor_client.get(target).json()
    for unit in units:
        if unit["locale"] == "cs":
            raw = "Žlutá řeka"
        else:
            raw = "Žlutá řeka leden"

        assert change(editor_client, target, unit, action="save", text=raw).is_success

    assert edit_source(editor_client, owner, "name", "National Park", "English river").is_success
    assert change(
        editor_client, target, read(editor_client, target), action="revoke_approval"
    ).is_success
    with _db_session(editor_client) as db, db.begin():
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

    hits = editor_client.get("/api/admin-search", params={"q": "zluta reka", "limit": 1}).json()
    assert [(hit["entity"], hit["title"], hit["name_match"]) for hit in hits] == [
        ("trail", "English river", True),
        ("hike", "English hike", False),
    ]
    assert (hits[0]["matched_locale"], hits[0]["matched_text"]) == ("cs", "Žlutá řeka")
    assert (hits[1]["related"]["matched_locale"], hits[1]["related"]["matched_text"]) == (
        "cs",
        "Žlutá řeka",
    )


def test_photo_search_uses_same_title_projection_in_all_languages(
    editor_client: TestClient,
) -> None:
    with _db_session(editor_client) as db, db.begin():
        hike = Hike()
        db.add(hike)
        db.flush()
        photo = _search_photo(hike.id)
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
        assert editor_client.get("/api/admin-search", params={"q": query}).json() == []

    for query, locale in (("Moss", None), ("Mossa", "sv"), ("Cesky les", "cs")):
        (hit,) = editor_client.get("/api/admin-search", params={"q": query}).json()
        assert hit["id"] == owner and hit["title"] == "Moss"
        assert hit["matched_locale"] == locale
