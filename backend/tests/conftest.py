"""Isolated API database and media storage; never uses a running service."""

import os
from collections.abc import Generator, Iterator
from dataclasses import replace
from pathlib import Path

import pytest
from cryptography.fernet import Fernet
from fastapi import Request
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend import main
from knut_vandrar_backend.api import auth
from knut_vandrar_backend.api.hikes import (
    DatabaseSession,
    _detail,
    _replace_cards,
    _set_source_label,
)
from knut_vandrar_backend.api.schemas.hike import (
    GpxCollectionCard,
    HikeRead,
    HikeWrite,
    RouteCard,
    YouTubeVideoCard,
)
from knut_vandrar_backend.database.base import Base
from knut_vandrar_backend.database.dependencies import get_db
from knut_vandrar_backend.database.session import create_database_engine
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


def pytest_sessionstart(session: pytest.Session) -> None:
    if os.getenv("REQUIRE_NATIVE_POSTGRES_TESTS") != "1":
        return
    variables = [f"KV{issue}_TEST_POSTGRES_URL" for issue in (45, 48, 54, 55, 56)]
    missing = [name for name in variables if not os.getenv(name)]
    if missing:
        raise pytest.UsageError("Native PostgreSQL coverage requires " + ", ".join(missing))


def seed_published_hike(payload: HikeWrite, request: Request, db: DatabaseSession) -> HikeRead:
    """Seed a pre-import hike for regression tests of editing and public reads."""
    # Treat fixtures as already published Alpha content. This keeps read and child
    # workflow tests independent of the current publication policy for new hikes.
    values = payload.model_dump(exclude={"english", "cards", "tag_ids", "named_route_url"})
    if values["track_collection_id"] and values["route_direction"] is None:
        values["route_direction"] = RouteDirection.FORWARD
    hike = Hike(
        **values,
        published=True,
        initial_status=payload.status,
        named_route_url=str(payload.named_route_url) if payload.named_route_url else None,
    )
    db.add(hike)
    db.flush()
    translation = HikeTranslation(
        locale_code="en",
        title=payload.english.title,
        tagline=payload.english.tagline,
        summary_markdown=payload.english.summary_markdown,
        description_markdown=payload.english.description_markdown,
        slug=unique_slug(db, "en", payload.english.title, hike.id),
    )
    hike.translations.append(translation)
    if payload.english.geographic_label is not None:
        _set_source_label(db, hike.id, payload.english.geographic_label, None)
    if payload.tag_ids:
        write_assignments(db, hike, payload.tag_ids)
    _replace_cards(db, hike, payload)
    db.flush()
    result = _detail(db, hike, translation, request, admin=True)
    db.commit()
    return result


@pytest.fixture(autouse=True)
def isolate_replay_scheduler(monkeypatch: pytest.MonkeyPatch) -> None:
    from knut_vandrar_backend.tracking import credentials

    monkeypatch.setattr(
        credentials,
        "settings",
        replace(settings, garmin_encryption_key=SecretStr(Fernet.generate_key().decode())),
    )
    monkeypatch.setattr(main, "validate_garmin_credential", lambda: None)
    # Request fixtures use test databases. Native replay tests drive the scheduler explicitly.
    monkeypatch.setattr(main, "settings", replace(settings, deployment_environment="prod"))
    monkeypatch.setattr(worker, "fetch_fixes", lambda *_: [])


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setattr(
        auth, "settings", replace(settings, api_write_token=SecretStr(TEST_WRITE_TOKEN))
    )
    test_models = {"test-model", "another-model"}
    monkeypatch.setattr(
        model_catalog,
        "MODEL_EFFORTS",
        model_catalog.MODEL_EFFORTS | dict.fromkeys(test_models, ("medium",)),
    )
    monkeypatch.setattr(
        model_catalog, "model_inventory", lambda: (dict.fromkeys(test_models), None)
    )
    monkeypatch.setattr(location, "_check", lambda latitude, longitude, window: "land")
    monkeypatch.setattr(poi, "match_accommodation", lambda latitude, longitude: poi.DEFAULT)
    poi.resolve_accommodation.cache_clear()
    from knut_vandrar_backend.api import hike_imports, hikes, photos, tracking, tracks
    from knut_vandrar_backend.hikes import reconcile
    from knut_vandrar_backend.tracking import discovery, routes, store

    for module in (discovery, reconcile):
        monkeypatch.setattr(module, "nearby_place", lambda *_: None)

    for module in (hike_imports, hikes, photos, reconcile, routes, store, tracking, tracks):
        monkeypatch.setattr(module, "settings", replace(settings, media_root=tmp_path / "media"))
    engine = create_database_engine(f"sqlite:///{tmp_path / 'test.db'}")
    Base.metadata.create_all(bind=engine)
    testing_session_local = sessionmaker[Session](bind=engine, autoflush=False)
    app.state.testing_session_local = testing_session_local
    with testing_session_local.begin() as db:
        db.add_all(
            [
                Language(code="en", name="English", enabled=True, is_source=True),
                Language(code="sv", name="Swedish", enabled=True, is_source=False),
                Language(code="cs", name="Czech", enabled=True, is_source=False),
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
            czech={"instructions": "Czech directions", "glossary": []},
        )
        db.add(general)
        db.flush()
        for field in FIELDS.values():
            db.add(
                TranslationFieldPolicy(
                    field_type=field.key,
                    configuration_id=None if field.manual_default else general.id,
                    missing=field.default_missing,
                )
            )

    def override_get_db() -> Generator[Session, None, None]:
        db = testing_session_local()
        try:
            yield db
        finally:
            db.close()

    app.add_api_route(
        "/_test/published-hikes",
        seed_published_hike,
        methods=["POST"],
        status_code=201,
        include_in_schema=False,
    )
    seed_route = app.router.routes[-1]
    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as test_client:
            test_client.headers["Authorization"] = f"Bearer {TEST_WRITE_TOKEN}"
            yield test_client
    finally:
        app.router.routes.remove(seed_route)
        app.dependency_overrides.pop(get_db, None)
        del app.state.testing_session_local
        engine.dispose()


@pytest.fixture()
def mapshare_ready(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    from knut_vandrar_backend.api import field, mapshare
    from knut_vandrar_backend.tracking import discovery

    configured = replace(settings, garmin_mapshare_username="fixture")
    for module in (mapshare, discovery, field):
        monkeypatch.setattr(module, "settings", configured)
    monkeypatch.setattr(connection, "settings", configured)
    monkeypatch.setattr(connection, "fetch_fixes", lambda *_: [])
    assert client.put("/api/settings/mapshare", json={"password": "fixture"}).is_success
