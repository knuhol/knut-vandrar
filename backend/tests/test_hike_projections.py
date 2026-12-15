"""Language fallback and child visibility on public and editorial hike reads."""

from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, event, insert, update
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend.database import dependencies
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike, HikeCover, HikeCoverDerivative, HikeTranslation
from knut_vandrar_backend.models.location import (
    HikeGeographicLabel,
    HikeGeographicLabelTranslation,
    HikingLocation,
    LocationTranslation,
)
from knut_vandrar_backend.models.photo import Photo, PhotoDerivative


@pytest.mark.parametrize("lane", ["sqlite", "postgres"])
def test_shared_location_and_private_children_follow_effective_locale(
    lane: str,
    api_database: sessionmaker[Session],
    request: pytest.FixtureRequest,
    monkeypatch: pytest.MonkeyPatch,
    editor_client: TestClient,
    reader_client: TestClient,
) -> None:
    if lane == "sqlite":
        sessions = api_database
    else:
        sessions = request.getfixturevalue("migrated_postgres")

    monkeypatch.setattr(dependencies, "SessionLocal", sessions)
    with sessions.begin() as db:
        shared = HikingLocation(id=UUID(int=11), published=True)
        private = HikingLocation(id=UUID(int=12), published=False)
        db.add_all([shared, private])
        db.flush()
        for locale in ("cs", "sv", "en"):
            for place, name in [(shared, "Shared"), (private, "Private")]:
                db.add(
                    LocationTranslation(
                        location_id=place.id, locale_code=locale, name=f"{name} {locale}"
                    )
                )

        for index, place in [(1, shared), (2, shared), (3, private)]:
            hike = Hike(
                id=UUID(int=index), status=HikeStatus.PLANNED, published=index != 1, location=place
            )
            db.add(hike)
            db.flush()
            db.add(HikeGeographicLabel(id=hike.id))
            db.flush()
            locales: tuple[str, ...] = ("cs", "sv", "en")
            if index == 1:
                locales = ("cs",)

            for locale in locales:
                db.add(
                    HikeTranslation(
                        hike_id=hike.id,
                        locale_code=locale,
                        title=f"Hike {index} {locale}",
                        slug=f"hike-{index}-{locale}",
                        summary_markdown="",
                    )
                )
                db.add(
                    HikeGeographicLabelTranslation(
                        label_id=hike.id,
                        locale_code=locale,
                        geographic_label=f"Label {index} {locale}",
                    )
                )

    for locale in ("cs", "sv", "en"):
        params = {"locale": locale}
        page = editor_client.get("/api/hikes", params=params).json()
        assert page["total"] == 3
        draft, translated, private_place = page["items"]
        assert (draft["translation"]["locale"], draft["location"]["name"]) == ("cs", "Shared cs")
        assert draft["translation"]["geographic_label"] == "Label 1 cs"
        assert translated["translation"]["slug"] == f"hike-2-{locale}"
        assert translated["translation"]["geographic_label"] == f"Label 2 {locale}"
        assert translated["location"]["name"] == f"Shared {locale}"
        assert private_place["location"]["name"] == f"Private {locale}"

        public_page = reader_client.get("/api/hikes", params=params).json()
        assert public_page["total"] == 2
        assert public_page["items"][0] == translated
        assert public_page["items"][1]["location"] is None
        compact = reader_client.get("/api/hikes/collection", params=params).json()
        assert [
            (row["title"], row["geographic_label"], row["location_name"]) for row in compact
        ] == [
            (f"Hike 2 {locale}", f"Label 2 {locale}", f"Shared {locale}"),
            (f"Hike 3 {locale}", f"Label 3 {locale}", ""),
        ]

        drafts = editor_client.get("/api/hikes/collection-drafts", params=params).json()
        assert [
            (row["title"], row["geographic_label"], row["location_name"]) for row in drafts
        ] == [("Hike 1 cs", "Label 1 cs", "Shared cs")]


def test_compact_collection_loads_one_derivative_set_per_500_covers(
    api_database: sessionmaker[Session], reader_client: TestClient
) -> None:
    with api_database.begin() as db:
        engine = db.get_bind()
        assert isinstance(engine, Engine)
        ids = [UUID(int=index) for index in range(1, 502)]
        db.execute(
            insert(Hike),
            [{"id": key, "status": HikeStatus.PLANNED, "published": key != ids[-1]} for key in ids],
        )
        db.execute(
            insert(HikeTranslation),
            [
                {
                    "hike_id": key,
                    "locale_code": locale,
                    "title": f"Hike {key.int}",
                    "slug": f"hike-{key.int}",
                    "summary_markdown": "",
                }
                for key in ids
                for locale in ("cs", "en", "sv")
            ],
        )
        db.execute(
            insert(Photo),
            [
                {
                    "id": key,
                    "hike_id": key,
                    "original_type": "image/jpeg",
                    "digest": "a" * 64,
                    "width": 640,
                    "height": 480,
                }
                for key in ids
            ],
        )
        db.execute(
            insert(PhotoDerivative),
            [
                {"photo_id": key, "kind": kind, "width": 640, "sha256": digest * 64}
                for key in ids
                for kind, digest in (("thumbnail", "b"), ("fullscreen", "c"))
            ],
        )
        db.execute(
            insert(HikeCover),
            [
                {"hike_id": key, "photo_id": key, "content_type": "image/jpeg", "sha256": "d" * 64}
                for key in ids
            ],
        )
        db.execute(
            insert(HikeCoverDerivative),
            [{"hike_id": key, "kind": "card", "sha256": "e" * 64} for key in ids],
        )

    statements: list[str] = []

    def observe(connection: object, cursor: object, statement: str, *args: object) -> None:
        statements.append(statement)

    for size, batches in [(500, 1), (501, 2)]:
        if size == 501:
            with api_database.begin() as db:
                db.execute(update(Hike).where(Hike.id == ids[-1]).values(published=True))

        statements.clear()
        event.listen(engine, "before_cursor_execute", observe)
        try:
            response = reader_client.get("/api/hikes/collection")
        finally:
            event.remove(engine, "before_cursor_execute", observe)

        assert response.is_success, response.text
        rows = response.json()
        assert [row["id"] for row in rows] == [str(key) for key in ids[:size]]
        assert rows[-1]["cover_sources"]["card"].endswith(f"variant=card&v={'e' * 64}")
        assert rows[-1]["cover_sources"]["thumbnail"].endswith(f"variant=thumbnail&v={'b' * 64}")
        assert (
            sum("FROM hike_photo_derivatives" in statement for statement in statements) == batches
        )
        assert (
            sum("FROM hike_cover_derivatives" in statement for statement in statements) == batches
        )
        assert len(statements) <= 12
