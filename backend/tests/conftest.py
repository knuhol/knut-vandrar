"""Isolated API database and media storage; never uses a running service."""

from collections.abc import Generator, Iterator
from dataclasses import replace
from pathlib import Path

import pytest
from fastapi import Request
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend import main
from knut_vandrar_backend.api import auth
from knut_vandrar_backend.api.hikes import DatabaseSession, replace_hike
from knut_vandrar_backend.api.schemas.hike import (
    GpxCollectionCard,
    HikeRead,
    HikeWrite,
    LivePositionCard,
    RouteCard,
    YouTubeVideoCard,
)
from knut_vandrar_backend.database.base import Base
from knut_vandrar_backend.database.dependencies import get_db
from knut_vandrar_backend.database.session import create_database_engine
from knut_vandrar_backend.main import app
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.reference import InfoCardType, Language
from knut_vandrar_backend.models.translation import (
    TranslationConfiguration,
    TranslationFieldPolicy,
)
from knut_vandrar_backend.overnights import location, poi
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking import connection, worker
from knut_vandrar_backend.translations import model_catalog
from knut_vandrar_backend.translations.fields import FIELDS
from tests.helpers import TEST_WRITE_TOKEN


def seed_published_hike(payload: HikeWrite, request: Request, db: DatabaseSession) -> HikeRead:
    """Seed a pre-import hike for regression tests of editing and public reads."""
    hike = Hike()
    db.add(hike)
    db.flush()
    db.add(
        HikeTranslation(
            hike_id=hike.id,
            locale_code="en",
            slug=str(hike.id),
            title="",
            summary_markdown="",
        )
    )
    db.flush()
    return replace_hike(hike.id, payload, request, db)


@pytest.fixture(autouse=True)
def isolate_replay_scheduler(monkeypatch: pytest.MonkeyPatch) -> None:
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
    from knut_vandrar_backend.api import hikes, photos

    for module in (hikes, photos):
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
                    type="live_position",
                    sort_order_active=3,
                    sort_order_finished=3,
                    data_structure=LivePositionCard.model_json_schema(),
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
    from knut_vandrar_backend.api import mapshare

    configured = replace(settings, garmin_mapshare_username="fixture")
    monkeypatch.setattr(mapshare, "settings", configured)
    monkeypatch.setattr(connection, "settings", configured)
    monkeypatch.setattr(connection, "fetch_fixes", lambda *_: [])
    assert client.put(
        "/api/settings/mapshare", json={"active": False, "password": "fixture"}
    ).is_success
