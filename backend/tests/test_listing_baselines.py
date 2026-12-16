"""Public and editorial listing contracts and reproducible request-only SQL baselines."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from hashlib import sha256
from time import perf_counter
from typing import Any
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy import Engine, event
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend.database import dependencies
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike, HikeCover, HikeTranslation
from knut_vandrar_backend.models.location import HikingLocation, LocationLogo, LocationTranslation
from knut_vandrar_backend.models.photo import Photo, PhotoDerivative, PhotoTranslation
from knut_vandrar_backend.models.tag import LocationTag, Tag, TagTranslation
from tests.listing_latency import profile_catalogue

LOCALES = ("en", "sv", "cs")
PATHS = ("/api/hikes", "/api/locations", "/api/hikes/collection")
SQL_BUDGET = {"/api/hikes": 24, "/api/locations": 18, "/api/hikes/collection": 12}
# Captured response bytes for the ten-row audit fixture on both engines.
TEN_ROW_DIGESTS = {
    "/api/hikes": {
        "en": "8bb7b153940bf7b4683b4272e0715cee6f9e667cbf1908c33437638aca5f097c",
        "sv": "780a0faa710d3da0f493e6bb37c0e6c0cc361ec50180a576f89662f785590578",
        "cs": "eaa45bf834fe117ddf866ef5b17e7aa57b2fa1eb9102945cf71ace9f7af0e17c",
    },
    "/api/locations": {
        "en": "a49626459efc150bdc20fef10e594d1a263136f6ee41d9821f6a8895c10afa7c",
        "sv": "f2d84345d8838830ffb8eaa763f8272e903a0ca4a450314358215d3f84a2c7e6",
        "cs": "77eff983a41869be79eb13b80c9027348834972ccb161a6d476949c27120aca1",
    },
    "/api/hikes/collection": dict.fromkeys(
        LOCALES, "cb2779297ca935f6c8930220b2ec7d5c4d4fe8e98e4ed8e7c8dc2422a43bf093"
    ),
}
# Mixed-catalogue responses after the Czech-source cutover, including intentionally incomplete fixtures.
MIXED_DIGESTS = {
    (
        "reader",
        "en",
        "/api/hikes",
    ): "9520be6ddb7e7a4a2169db694e97876a40d2c07ff8708ed5e53a17ea495fc950",
    (
        "reader",
        "en",
        "/api/locations",
    ): "e90fe35ff90b44453e56af85cdad9fe447d8e487813bec16c09c504b47fef4d3",
    (
        "reader",
        "en",
        "/api/hikes/collection",
    ): "7b073442680a6b6e68a73589b4e6a755422401310468417551a427da1b99dc63",
    (
        "reader",
        "sv",
        "/api/hikes",
    ): "3b05db5d2499f7b25baa15b9d4d3c10674072a77096c54a548e2ee37b4e2bd5b",
    (
        "reader",
        "sv",
        "/api/locations",
    ): "535776a69d087575994711026d953ce0a60246a118de999ad080572c0a0b2af1",
    (
        "reader",
        "sv",
        "/api/hikes/collection",
    ): "bfaec148a812318e61f36d5cf3c61e5347d7e149dc26c4df42588812a782b9c7",
    (
        "reader",
        "cs",
        "/api/hikes",
    ): "46e6011a432e9839f3d3bc39e69011c28813ee34553ddebb1549aebf9f7108ec",
    (
        "reader",
        "cs",
        "/api/locations",
    ): "a3f5840c85adedd6f59bccda7d39580957f424253c03b310e0dcb891ee122391",
    (
        "reader",
        "cs",
        "/api/hikes/collection",
    ): "9b47e54aca302cfb56be099f6f21f774f3178894ae15f0345cfa37f76a85e6c6",
    (
        "editor",
        "en",
        "/api/hikes",
    ): "8e7c6bf4fbefb8e7c428c127b95f996a3e228d45de6059a6aacbce7214883f71",
    (
        "editor",
        "en",
        "/api/locations",
    ): "fbd409a0f8b3eab63ae940513d6527004951c38db72d963f9027098315417dec",
    (
        "editor",
        "en",
        "/api/hikes/collection",
    ): "7b073442680a6b6e68a73589b4e6a755422401310468417551a427da1b99dc63",
    (
        "editor",
        "sv",
        "/api/hikes",
    ): "4792bb3b63bf3f6a3fa3840a810fdb1546da15eb2fb7f1d658a6caafbfcfc6f5",
    (
        "editor",
        "sv",
        "/api/locations",
    ): "4bafee780f988ec4cc093ac199b370476e866304c0d27c217c7ba87bd2e2f975",
    (
        "editor",
        "sv",
        "/api/hikes/collection",
    ): "bfaec148a812318e61f36d5cf3c61e5347d7e149dc26c4df42588812a782b9c7",
    (
        "editor",
        "cs",
        "/api/hikes",
    ): "ec0797e51c57ea124c1d57a6387fdb2af10bd6f3e27485b71709dfee37b4a819",
    (
        "editor",
        "cs",
        "/api/locations",
    ): "230e27ed9f525dfa18998a50d371e72c2671c67137775134673d64c78005b712",
    (
        "editor",
        "cs",
        "/api/hikes/collection",
    ): "9b47e54aca302cfb56be099f6f21f774f3178894ae15f0345cfa37f76a85e6c6",
}
START = datetime(2026, 1, 1, tzinfo=UTC)


def add_place(db: Session, index: int, published: bool = True) -> HikingLocation:
    place = HikingLocation(id=UUID(int=10000 + index), published=published)
    db.add(place)
    db.flush()
    db.add_all(
        LocationTranslation(location_id=place.id, locale_code=lang, name=f"Place {index}")
        for lang in LOCALES
    )

    return place


def add_hike(db: Session, index: int, place: HikingLocation, *, published: bool = True) -> Hike:
    hike = Hike(
        id=UUID(int=index),
        created_at=START,
        updated_at=START,
        status=HikeStatus.PLANNED,
        published=published,
        location_id=place.id,
        planned_start_at=START,
        planned_end_at=START + timedelta(days=5),
        distance_km=Decimal("100"),
        start_latitude=Decimal("61"),
        start_longitude=Decimal("12"),
        time_zone="Europe/Stockholm",
    )
    for lang in LOCALES:
        hike.translations.append(
            HikeTranslation(
                locale_code=lang,
                updated_at=START,
                title=f"Hike {index}",
                slug=f"hike-{index}",
                summary_markdown="Summary",
            )
        )

    db.add(hike)

    return hike


def measure_read(
    sessions: sessionmaker[Session],
    client: TestClient,
    role: str,
    path: str,
    locale: str,
    size: int,
    *,
    profile_page: bool = False,
) -> tuple[Response, int]:
    with sessions() as db:
        engine = db.get_bind()

    assert isinstance(engine, Engine)
    count = 0
    page_query: tuple[str, Any] | None = None

    def observe(
        connection: object,
        cursor: object,
        statement: str,
        parameters: Any,
        context: object,
        executemany: bool,
    ) -> None:
        nonlocal count, page_query
        count += 1
        if (
            profile_page
            and page_query is None
            and statement.lstrip().startswith("SELECT")
            and "ORDER BY" in statement
            and "LIMIT" in statement
        ):
            page_query = statement, parameters

    event.listen(engine, "before_cursor_execute", observe)
    try:
        start = perf_counter()
        response = client.get(path, params={"locale": locale, "limit": size})
        milliseconds = (perf_counter() - start) * 1000
    finally:
        event.remove(engine, "before_cursor_execute", observe)

    assert response.status_code == 200, response.text
    print(
        engine.dialect.name,
        role,
        path,
        locale,
        size,
        count,
        len(response.content),
        sha256(response.content).hexdigest(),
        round(milliseconds, 2),
    )
    if profile_page:
        assert page_query is not None
        sql, params = page_query
        with engine.connect() as connection:
            explanation = connection.exec_driver_sql(
                "EXPLAIN (FORMAT JSON) " + sql, params
            ).scalar_one()[0]
            if path == "/api/hikes" and role == "editor":
                assert "JIT" not in explanation, "The admin page should only select saved hikes"

            plan = explanation["Plan"]

        nodes = [plan]
        accesses = set()
        while nodes:
            node = nodes.pop()
            accesses.add(
                " ".join(
                    filter(
                        None, (node["Node Type"], node.get("Relation Name"), node.get("Index Name"))
                    )
                )
            )
            nodes.extend(node.get("Plans", []))

        print(
            "Page plan", path, role, locale, plan["Plan Rows"], plan["Total Cost"], sorted(accesses)
        )

    return response, count


@pytest.mark.parametrize("lane", ["sqlite", "postgres"])
def test_audited_listing_series(
    lane: str,
    api_database: sessionmaker[Session],
    request: pytest.FixtureRequest,
    monkeypatch: pytest.MonkeyPatch,
    reader_client: TestClient,
    editor_client: TestClient,
) -> None:
    if lane == "sqlite":
        sessions = api_database
    else:
        sessions = request.getfixturevalue("migrated_postgres")

    monkeypatch.setattr(dependencies, "SessionLocal", sessions)
    previous = 0
    for size in (1, 5, 10):
        with sessions.begin() as db:
            for index in range(previous + 1, size + 1):
                add_hike(db, index, add_place(db, index))

        previous = size
        for locale in LOCALES:
            for path in PATHS:
                reader_payload = b""
                for role, client in [("reader", reader_client), ("editor", editor_client)]:
                    response, count = measure_read(sessions, client, role, path, locale, size)
                    body = response.json()
                    if path.endswith("collection"):
                        rows = body
                    else:
                        assert (body["total"], body["limit"], body["offset"]) == (size, size, 0)
                        rows = body["items"]

                    if path == "/api/locations":
                        offset = 10000
                    else:
                        offset = 0

                    assert [row["id"] for row in rows] == [
                        str(UUID(int=offset + index)) for index in range(1, size + 1)
                    ]
                    assert 0 < count <= SQL_BUDGET[path]
                    if size == 10:
                        assert sha256(response.content).hexdigest() == TEN_ROW_DIGESTS[path][locale]
                    if role == "reader":
                        reader_payload = response.content
                    else:
                        assert response.content == reader_payload


@pytest.mark.parametrize("lane", ["sqlite", "postgres"])
def test_mixed_catalogue(
    lane: str,
    api_database: sessionmaker[Session],
    request: pytest.FixtureRequest,
    monkeypatch: pytest.MonkeyPatch,
    reader_client: TestClient,
    editor_client: TestClient,
) -> None:
    if lane == "sqlite":
        sessions = api_database
    else:
        sessions = request.getfixturevalue("migrated_postgres")

    monkeypatch.setattr(dependencies, "SessionLocal", sessions)
    with sessions.begin() as db:
        public, private = add_place(db, 1), add_place(db, 2, published=False)
        shared = [add_place(db, index) for index in range(3, 54)]
        tag = Tag(id=UUID(int=20000), name_key="fixture-tag", icon="route", position=0)
        db.add(tag)
        db.flush()
        db.add(TagTranslation(tag_id=tag.id, locale_code="en", name="Fixture tag"))
        db.add(LocationTag(location_id=public.id, tag_id=tag.id))
        db.add(
            LocationLogo(
                location_id=public.id, content_type="image/png", content=b"fixture", sha256="a" * 64
            )
        )
        for index in range(1, 1001):
            # One private hike and location with their own child, plus public hikes sharing a place.
            place = shared[index % len(shared)]
            if index == 1:
                place = private
            elif index == 2:
                place = public

            hike = add_hike(db, index, place, published=index != 1)
            if index == 3:
                hike.translations.pop()  # The public Czech title is missing.
            if index < 3:
                db.flush()
                photo = Photo(
                    id=UUID(int=30000 + index),
                    hike_id=hike.id,
                    original_type="image/jpeg",
                    digest="a" * 64,
                    derivatives={
                        "thumbnail": PhotoDerivative(kind="thumbnail", sha256="b" * 64, width=1),
                        "fullscreen": PhotoDerivative(kind="fullscreen", sha256="c" * 64, width=1),
                    },
                    width=1,
                    height=1,
                )
                db.add(photo)
                db.flush()
                db.add(PhotoTranslation(photo_id=photo.id, locale_code="en", alt=f"Photo {index}"))
                db.add(
                    HikeCover(
                        hike_id=hike.id,
                        photo_id=photo.id,
                        content_type="image/jpeg",
                        sha256="d" * 64,
                    )
                )

        db.flush()
        # Refresh statistics for only this schema's synthetic catalogue before profiling.
        if lane == "postgres":
            db.connection().exec_driver_sql(
                "ANALYZE hikes, hike_translations, hiking_locations, location_translations"
            )

    for role, client in [("reader", reader_client), ("editor", editor_client)]:
        for locale in LOCALES:
            public_ids = [
                str(UUID(int=index))
                for index in range(1, 1001)
                if index != 1 and (index != 2 or locale == "en") and (index != 3 or locale != "cs")
            ]
            ids = public_ids
            if role == "editor":
                ids = [str(UUID(int=index)) for index in range(1, 1001)]

            location_ids = [
                str(UUID(int=10000 + index))
                for index in range(1, 54)
                if index != 2 and (index != 1 or role == "editor" or locale == "en")
            ]
            if role == "editor":
                location_ids.insert(0, str(UUID(int=10002)))

            for path, expected in [("/api/hikes", ids), ("/api/locations", location_ids)]:
                counts = []
                for size in (1, 5, 10, 50):
                    response, count = measure_read(
                        sessions,
                        client,
                        role,
                        path,
                        locale,
                        size,
                        profile_page=lane == "postgres" and size == 50 and locale == "en",
                    )
                    assert 0 < count <= SQL_BUDGET[path], (role, locale, path, size, count)
                    counts.append(count)
                    if size == 50:
                        assert (
                            sha256(response.content).hexdigest()
                            == MIXED_DIGESTS[role, locale, path]
                        )

                    page = response.json()
                    assert page["total"] == len(expected)
                    assert [row["id"] for row in page["items"]] == expected[:size]
                    if path == "/api/hikes":
                        for row in page["items"]:
                            assert bool(row["cover_image_url"]) == (UUID(row["id"]).int <= 2)

                assert max(counts) - min(counts) <= 2, (role, locale, path, counts)
                empty = client.get(path, params={"locale": locale, "offset": len(expected)}).json()
                assert empty["total"] == len(expected) and empty["items"] == []

            compact, count = measure_read(
                sessions, client, role, "/api/hikes/collection", locale, 1000
            )
            assert 0 < count <= SQL_BUDGET["/api/hikes/collection"]
            assert (
                sha256(compact.content).hexdigest()
                == MIXED_DIGESTS[role, locale, "/api/hikes/collection"]
            )
            assert [row["id"] for row in compact.json()] == public_ids

        locations = client.get("/api/locations").json()
        row = next(item for item in locations["items"] if item["id"] == str(UUID(int=10001)))
        assert row["logo_url"] and [tag["name"] for tag in row["tags"]] == ["Fixture tag"]
        expected_status = 200
        if role == "reader":
            expected_status = 404

        assert client.get(f"/api/hikes/{UUID(int=1)}/photos").status_code == expected_status
        gallery = client.get(f"/api/hikes/{UUID(int=2)}/photos").json()
        assert gallery["total"] == 1 and gallery["items"][0]["id"] == str(UUID(int=30002))
        assert gallery["items"][0]["alt"] == "Photo 2"
        if lane == "postgres" and request.config.getoption("--profile-listings"):
            with sessions() as db:
                engine = db.get_bind()
                assert isinstance(engine, Engine)

            profile_catalogue(engine, client, role, LOCALES)
