"""Isolated API database and media storage; never uses a running service."""

from collections.abc import Iterator
from contextlib import contextmanager, nullcontext
from dataclasses import replace
from pathlib import Path

import pytest
from cryptography.fernet import Fernet
from fastapi import Request
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend import settings as config
from knut_vandrar_backend.api import auth
from knut_vandrar_backend.api.hikes import (
    DatabaseSession,
    _detail,
)
from knut_vandrar_backend.api.schemas.hike import HikeRead
from knut_vandrar_backend.database import dependencies
from knut_vandrar_backend.database.base import Base
from knut_vandrar_backend.database.revision import supported_schema
from knut_vandrar_backend.database.session import create_database_engine
from knut_vandrar_backend.hikes.editing import _replace_cards, _set_source_label
from knut_vandrar_backend.hikes.values import (
    GpxCollectionCard,
    HikeWrite,
    RouteCard,
    YouTubeVideoCard,
)
from knut_vandrar_backend.main import app
from knut_vandrar_backend.models.enums import RouteDirection
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.reference import InfoCardType, Language
from knut_vandrar_backend.models.translation import (
    TranslationConfiguration,
    TranslationFieldPolicy,
)
from knut_vandrar_backend.overnights import location, poi
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tags.service import write_assignments
from knut_vandrar_backend.tracking import connection, worker
from knut_vandrar_backend.translations import model_catalog
from knut_vandrar_backend.translations.core import unique_slug
from knut_vandrar_backend.translations.fields import FIELDS
from tests.helpers import TEST_WRITE_TOKEN

pytest_plugins = ("tests.postgres",)


def pytest_addoption(parser: pytest.Parser) -> None:
    parser.addoption(
        "--profile-listings",
        action="store_true",
        help="Measure warmed list/detail latency and concurrent pool acquisition on the native catalogue.",
    )


def seed_published_hike(payload: HikeWrite, request: Request, db: DatabaseSession) -> HikeRead:
    """Seed a pre-import hike for regression tests of editing and public reads."""
    # Treat fixtures as already published Alpha content. This keeps read and child
    # workflow tests independent of the current publication policy for new hikes.
    values = payload.model_dump(exclude={"source", "cards", "tag_ids", "named_route_url"})
    if values["track_collection_id"] and values["route_direction"] is None:
        values["route_direction"] = RouteDirection.FORWARD

    route_url = None
    if payload.named_route_url:
        route_url = str(payload.named_route_url)

    hike = Hike(
        **values,
        published=True,
        initial_status=payload.status,
        named_route_url=route_url,
    )
    db.add(hike)
    db.flush()
    for locale in ("cs", "en", "sv"):
        hike.translations.append(
            HikeTranslation(
                locale_code=locale,
                title=payload.source.title,
                tagline=payload.source.tagline,
                summary_markdown=payload.source.summary_markdown,
                description_markdown=payload.source.description_markdown,
                slug=unique_slug(db, locale, payload.source.title, hike.id),
            )
        )
    translation = hike.translations[0]
    if payload.source.geographic_label is not None:
        _set_source_label(db, hike.id, payload.source.geographic_label, None)
    if payload.tag_ids:
        write_assignments(db, hike, payload.tag_ids)

    _replace_cards(db, hike, payload)
    db.flush()
    result = _detail(db, hike, translation, request, admin=True)
    db.commit()

    return result


@pytest.fixture(autouse=True)
def isolate_migration_media(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # Historical migrations import settings at execution, including in an Alembic subprocess.
    media = tmp_path / "migration-media"
    monkeypatch.setenv("MEDIA_ROOT", str(media))
    monkeypatch.setattr(config, "settings", replace(settings, media_root=media))


@pytest.fixture(autouse=True)
def isolate_request_workers(monkeypatch: pytest.MonkeyPatch) -> None:
    from knut_vandrar_backend.tracking import credentials

    monkeypatch.setattr(
        credentials,
        "settings",
        replace(settings, garmin_encryption_key=SecretStr(Fernet.generate_key().decode())),
    )
    from knut_vandrar_backend.editorial.api import editorial

    # Admission windows belong to one application lifetime. Isolate synthetic API clients by test.
    monkeypatch.setattr(editorial, "middleware_stack", None)
    # Ordinary requests use the production router and session policy without starting jobs.
    # Scheduler and worker tests exercise their real entry points explicitly.
    monkeypatch.setattr(app.router, "lifespan_context", lambda _: nullcontext())
    monkeypatch.setattr(worker, "fetch_fixes", lambda *_: [])


@pytest.fixture
def api_auth(monkeypatch: pytest.MonkeyPatch) -> None:
    configured = replace(settings, api_write_token=SecretStr(TEST_WRITE_TOKEN))
    monkeypatch.setattr(auth, "settings", configured)
    monkeypatch.setattr(dependencies, "settings", configured)


@pytest.fixture
def api_services(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    test_models = {"test-model", "another-model"}
    monkeypatch.setattr(
        model_catalog,
        "LEGACY_EFFORTS",
        model_catalog.LEGACY_EFFORTS | dict.fromkeys(test_models, ("medium",)),
    )
    monkeypatch.setattr(
        model_catalog, "model_inventory", lambda: (dict.fromkeys(test_models), None)
    )
    monkeypatch.setattr(location, "_check", lambda latitude, longitude, window: "land")
    monkeypatch.setattr(poi, "match_accommodation", lambda latitude, longitude: poi.DEFAULT)
    poi.resolve_accommodation.cache_clear()
    from knut_vandrar_backend.api import (
        destinations,
        hike_imports,
        hikes,
        location_photos,
        photos,
        tracking,
        tracks,
    )
    from knut_vandrar_backend.editorial import location_gallery, operations
    from knut_vandrar_backend.hikes import reconcile, route_countries
    from knut_vandrar_backend.locations import publication
    from knut_vandrar_backend.tracking import discovery, routes, store

    for module in (discovery, reconcile):
        monkeypatch.setattr(module, "nearby_place", lambda *_: None)

    for module in (
        destinations,
        hike_imports,
        hikes,
        location_gallery,
        location_photos,
        operations,
        photos,
        publication,
        reconcile,
        route_countries,
        routes,
        store,
        tracking,
        tracks,
    ):
        monkeypatch.setattr(module, "settings", replace(settings, media_root=tmp_path / "media"))


@contextmanager
def mounted_api_database(
    sessions: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> Iterator[sessionmaker[Session]]:
    with monkeypatch.context() as patch:
        patch.setattr(dependencies, "SessionLocal", sessions)
        patch.setattr(app.state, "testing_session_local", sessions, raising=False)
        app.add_api_route(
            "/_test/published-hikes",
            seed_published_hike,
            methods=["POST"],
            status_code=201,
            include_in_schema=False,
        )
        seed_route = app.router.routes[-1]
        try:
            yield sessions
        finally:
            app.router.routes.remove(seed_route)


@pytest.fixture
def api_database(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, api_services: None
) -> Iterator[sessionmaker[Session]]:
    engine = create_database_engine(f"sqlite:///{tmp_path / 'test.db'}")
    Base.metadata.create_all(bind=engine)
    # Command and worker tests use this disposable database as a current installation.
    with engine.begin() as connection:
        connection.exec_driver_sql("CREATE TABLE alembic_version (version_num TEXT PRIMARY KEY)")
        connection.exec_driver_sql("INSERT INTO alembic_version VALUES (?)", (supported_schema(),))

    testing_session_local = sessionmaker[Session](bind=engine, autoflush=False)
    with testing_session_local.begin() as db:
        db.add_all(
            [
                Language(code="en", name="English", enabled=True, is_source=False),
                Language(code="sv", name="Swedish", enabled=True, is_source=False),
                Language(code="cs", name="Czech", enabled=True, is_source=True),
                InfoCardType(
                    type="route",
                    sort_order_active=1,
                    sort_order_finished=1,
                    data_structure=RouteCard.model_json_schema(),
                ),
                InfoCardType(
                    type="youtube_video",
                    sort_order_active=2,
                    sort_order_finished=2,
                    data_structure=YouTubeVideoCard.model_json_schema(),
                ),
                InfoCardType(
                    type="gpx_collection",
                    sort_order_active=7,
                    sort_order_finished=7,
                    data_structure=GpxCollectionCard.model_json_schema(),
                ),
            ]
        )

    with testing_session_local.begin() as db:
        general = TranslationConfiguration(
            name="General content",
            model="test-model",
            reasoning_effort="medium",
            instructions="",
            swedish={"instructions": "Swedish directions", "glossary": []},
            english={"instructions": "English directions", "glossary": []},
        )
        db.add(general)
        db.flush()
        for field in FIELDS.values():
            configuration_id = None
            if not field.manual_default:
                configuration_id = general.id

            db.add(
                TranslationFieldPolicy(
                    field_type=field.key,
                    configuration_id=configuration_id,
                )
            )

    try:
        with mounted_api_database(testing_session_local, monkeypatch) as sessions:
            yield sessions
    finally:
        engine.dispose()


@pytest.fixture
def reader_client(api_database: sessionmaker[Session], api_auth: None) -> Iterator[TestClient]:
    with TestClient(app) as reader:
        yield reader


@pytest.fixture
def editor_client(api_database: sessionmaker[Session], api_auth: None) -> Iterator[TestClient]:
    with TestClient(app, headers={"Authorization": f"Bearer {TEST_WRITE_TOKEN}"}) as editor:
        yield editor


@pytest.fixture
def postgres_api(
    migrated_postgres: sessionmaker[Session],
    monkeypatch: pytest.MonkeyPatch,
    api_auth: None,
    api_services: None,
) -> Iterator[sessionmaker[Session]]:
    with mounted_api_database(migrated_postgres, monkeypatch) as sessions:
        yield sessions


@pytest.fixture
def postgres_editor_client(postgres_api: sessionmaker[Session]) -> Iterator[TestClient]:
    with TestClient(app, headers={"Authorization": f"Bearer {TEST_WRITE_TOKEN}"}) as editor:
        yield editor


@pytest.fixture
def postgres_reader_client(postgres_api: sessionmaker[Session]) -> Iterator[TestClient]:
    with TestClient(app) as reader:
        yield reader


@pytest.fixture()
def mapshare_ready(editor_client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    from knut_vandrar_backend.api import field, mapshare
    from knut_vandrar_backend.tracking import discovery

    configured = replace(settings, garmin_mapshare_username="fixture")
    for module in (mapshare, discovery, field):
        monkeypatch.setattr(module, "settings", configured)

    monkeypatch.setattr(connection, "settings", configured)
    monkeypatch.setattr(connection, "fetch_fixes", lambda *_: [])
    assert editor_client.put("/api/settings/mapshare", json={"password": "fixture"}).is_success
