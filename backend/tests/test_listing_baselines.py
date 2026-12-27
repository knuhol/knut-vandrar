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
        "en": "7ba963fb678db558ec198667b1812b578ed58c9d7feede2897710816939732a4",
        "sv": "9820ca90299e428de6117a6c6b52cb868b5163c216a5e7a559331924ea9f8e06",
        "cs": "b2225068daedf599e18cca43797409f36e74bd9f1597fc70632b71ef993cd811",
    },
    "/api/locations": {
        "en": "9bb1b1554b4f49357e814a053412ead15ec06bd9dd30aff91477adcb98c7f778",
        "sv": "a13a3dea288075e804e6fa228012325a160cd7ef4bb25c267639f6fc02016534",
        "cs": "62270bcda177fc9db70d9a5d41b2bfdf56e44eeee047a7ac207de2ca34e26fc6",
    },
    "/api/hikes/collection": dict.fromkeys(
        LOCALES, "bf602ef5b53be2b081bdf263b025c3e6b069427c67746f0414ffa459d0b43d7d"
    ),
}
# Mixed-catalogue responses after the Czech-source cutover, including a draft with incomplete translations.
MIXED_DIGESTS = {
    (
        "reader",
        "en",
        "/api/hikes",
    ): "f1e3c41f6271c561cfaf962d9aa8110dc05836ffffeb52c91b82d97636507066",
    (
        "reader",
        "en",
        "/api/locations",
    ): "2d6275d3375447cb7dce64bd2f39652674f98abe08561457f222951fa6cbed01",
    (
        "reader",
        "en",
        "/api/hikes/collection",
    ): "94c306130ab4404e43f2154d15514198bb1234f5d0dfed191324fa1988db3af7",
    (
        "reader",
        "sv",
        "/api/hikes",
    ): "2b3e4a77eb2bcb421e8c9163582a38516f4fd3acc6780656b65d74a804325677",
    (
        "reader",
        "sv",
        "/api/locations",
    ): "dc494eaed6bfc4359fec4710e45ec5b581c8087429b44a2aaf531081df9c5a1a",
    (
        "reader",
        "sv",
        "/api/hikes/collection",
    ): "25bdcfd41471e4fda9cd06dc9ac25a8c13b05ae705114aa5175e150c6daf9281",
    (
        "reader",
        "cs",
        "/api/hikes",
    ): "9d45e33dbfef5447ac6dfefd50af45604eb244558ef6c9dd1991cc455cffe762",
    (
        "reader",
        "cs",
        "/api/locations",
    ): "d798e9fbbc2faa4dd5b025c49992ca892f06d6abf3cd17e0a775943bb913690b",
    (
        "reader",
        "cs",
        "/api/hikes/collection",
    ): "617770744423dbebab07462855178014dacfe7f1c6488962e4cb70e1c12e8cd2",
    (
        "editor",
        "en",
        "/api/hikes",
    ): "ec2604aa30a581a05450ddae055a2872d36c7f38cb9689ca52c1522cca7b5904",
    (
        "editor",
        "en",
        "/api/locations",
    ): "71d86a30eed55fe187e8620604dd150d1d7c7039513c77c09afe7c0db89938e7",
    (
        "editor",
        "en",
        "/api/hikes/collection",
    ): "94c306130ab4404e43f2154d15514198bb1234f5d0dfed191324fa1988db3af7",
    (
        "editor",
        "sv",
        "/api/hikes",
    ): "0ce69018221191eb83996c0c047cace78efc2ae2154cfb5bf4d63f9673d69605",
    (
        "editor",
        "sv",
        "/api/locations",
    ): "a5c3d8ecfc15c93c3df8d437fda50d92d6e67f3675dd6b2aef15bcde92f1d036",
    (
        "editor",
        "sv",
        "/api/hikes/collection",
    ): "25bdcfd41471e4fda9cd06dc9ac25a8c13b05ae705114aa5175e150c6daf9281",
    (
        "editor",
        "cs",
        "/api/hikes",
    ): "2eb749167e18e94b4e209376be1123a7eacdcb57a2710b7fa1cb2e967390d5d2",
    (
        "editor",
        "cs",
        "/api/locations",
    ): "420249510af9032077c08ff823f8f26d2a5fdb74edee6de3204810a1e65c8dc7",
    (
        "editor",
        "cs",
        "/api/hikes/collection",
    ): "617770744423dbebab07462855178014dacfe7f1c6488962e4cb70e1c12e8cd2",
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
        db.add_all(
            TagTranslation(tag_id=tag.id, locale_code=code, name="Fixture tag") for code in LOCALES
        )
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
            if index == 1:
                hike.translations.pop()  # The draft is missing its Czech title.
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
                db.add_all(
                    PhotoTranslation(photo_id=photo.id, locale_code=code, alt=f"Photo {index}")
                    for code in LOCALES
                )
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
            public_ids = [str(UUID(int=index)) for index in range(1, 1001) if index != 1]
            ids = public_ids
            if role == "editor":
                ids = [str(UUID(int=index)) for index in range(1, 1001)]

            location_ids = [str(UUID(int=10000 + index)) for index in range(1, 54) if index != 2]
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
