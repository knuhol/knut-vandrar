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
        "en": "3de8f312abebd9f9729d0fe882ae5a57f185a5b556b4171365380ca2f6a2b499",
        "sv": "ad2abf9f0195a02dcca6f2af3affa2b6e05ca4c22c32b18de17c788e4345d0a8",
        "cs": "a7a562756f3ebff76f53166d345edc2206398f3c45b5577f5e97fd5cecd4ecdb",
    },
    "/api/locations": {
        "en": "a49626459efc150bdc20fef10e594d1a263136f6ee41d9821f6a8895c10afa7c",
        "sv": "f2d84345d8838830ffb8eaa763f8272e903a0ca4a450314358215d3f84a2c7e6",
        "cs": "77eff983a41869be79eb13b80c9027348834972ccb161a6d476949c27120aca1",
    },
    "/api/hikes/collection": dict.fromkeys(
        LOCALES, "eadbb68bdb53b5ad87fc3df587805eca60f3b63ecb19651977d20c53e6a9d26f"
    ),
}
# Mixed-catalogue responses after the Czech-source cutover, including a draft with incomplete translations.
MIXED_DIGESTS = {
    (
        "reader",
        "en",
        "/api/hikes",
    ): "c6628f871c00a6ecd39844c7083b669907aefb752cba8d9d8c4b8ae49513e3f1",
    (
        "reader",
        "en",
        "/api/locations",
    ): "e90fe35ff90b44453e56af85cdad9fe447d8e487813bec16c09c504b47fef4d3",
    (
        "reader",
        "en",
        "/api/hikes/collection",
    ): "6d2c62507838f179e8df62a7bc063729e286d970320428a6cc3dcc3e94c0818f",
    (
        "reader",
        "sv",
        "/api/hikes",
    ): "11654f0113f28d1ee7e3b11ed6364d9b4128940a050ba9bf4d3f5fb43c976e30",
    (
        "reader",
        "sv",
        "/api/locations",
    ): "b5852e28bccae8ebd05f28ddbb0a306f53ba8bfdff9bd10417a8ffbf403cbe32",
    (
        "reader",
        "sv",
        "/api/hikes/collection",
    ): "bc8ba4d48f78765a937a03e82995d2a3083398da96a17e82432384d12d92c1c5",
    (
        "reader",
        "cs",
        "/api/hikes",
    ): "1413a7891974bd77eff0fc19b3acc672c6d826bec8f64f6b81abea9ce44fe942",
    (
        "reader",
        "cs",
        "/api/locations",
    ): "1f72ed7e89cfa1ef447ae374fda8ee27094ae576fb868a15aee2ab312dd8b2b0",
    (
        "reader",
        "cs",
        "/api/hikes/collection",
    ): "7aa06eb618dc4340868a56d13ee9bddaa7d69f203db329d6214bb04fc9f8b3c1",
    (
        "editor",
        "en",
        "/api/hikes",
    ): "b8fdc349ee22e61b201152d0da7eff0766e9da894c975177c100c3a9e01e8b0f",
    (
        "editor",
        "en",
        "/api/locations",
    ): "fbd409a0f8b3eab63ae940513d6527004951c38db72d963f9027098315417dec",
    (
        "editor",
        "en",
        "/api/hikes/collection",
    ): "6d2c62507838f179e8df62a7bc063729e286d970320428a6cc3dcc3e94c0818f",
    (
        "editor",
        "sv",
        "/api/hikes",
    ): "8b900a2d35a9154de6754eb4b038f2a1ad3d6d1cabe8143da0c8500ef11a16f1",
    (
        "editor",
        "sv",
        "/api/locations",
    ): "127cfd1da109de0faf87607067533adf3916404d442d065c7b45f5a91d81928f",
    (
        "editor",
        "sv",
        "/api/hikes/collection",
    ): "bc8ba4d48f78765a937a03e82995d2a3083398da96a17e82432384d12d92c1c5",
    (
        "editor",
        "cs",
        "/api/hikes",
    ): "26c6da955fb5c734d4419fd9acfab1ce720a562d7187d1c41ef64a50da9a48f5",
    (
        "editor",
        "cs",
        "/api/locations",
    ): "c4ebfeeaeb080965e23a965b3c03d819996a4c6f075b8ddf0d29f2e8f493126b",
    (
        "editor",
        "cs",
        "/api/hikes/collection",
    ): "7aa06eb618dc4340868a56d13ee9bddaa7d69f203db329d6214bb04fc9f8b3c1",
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
