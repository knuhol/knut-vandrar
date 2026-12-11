"""One loopback-only hiking API with fixed records and disposable SQLite and media."""

import os
import socket
import sys
import threading
import time
from contextlib import contextmanager
from datetime import UTC, datetime
from io import BytesIO
from uuid import UUID

HIKE = UUID("a0000000-0000-4000-8000-000000000001")
LOCATION = UUID("b0000000-0000-4000-8000-000000000001")
TITLES = {"en": "Juniper ridge", "sv": "Enåsen", "cs": "Jalovcový hřeben"}
TOKEN = "visual-fixture-only-" + "x" * 36


def landscape():
    from PIL import Image, ImageDraw

    image = Image.new("RGB", (1100, 620), "#bccfcf")
    canvas = ImageDraw.Draw(image)
    canvas.polygon(
        [(0, 390), (290, 130), (600, 370), (940, 180), (1100, 290), (1100, 620), (0, 620)],
        fill="#647b75",
    )
    canvas.polygon(
        [(0, 410), (260, 302), (670, 444), (950, 340), (1100, 370), (1100, 620), (0, 620)],
        fill="#344e44",
    )
    canvas.polygon([(320, 620), (545, 430), (580, 420), (478, 620)], fill="#d0bc93")
    stream = BytesIO()
    image.save(stream, format="PNG")
    return stream.getvalue()


def map_tile(elevation=False):
    from PIL import Image, ImageDraw

    image = Image.new("RGB", (256, 256), (128, 0, 0) if elevation else "#d2ddca")
    if not elevation:
        draw = ImageDraw.Draw(image)
        draw.line([(0, 90), (80, 120), (180, 95), (256, 110)], fill="#9bbac6", width=6)
        draw.line([(40, 0), (95, 78), (120, 154), (175, 256)], fill="#aa9678", width=3)
    output = BytesIO()
    image.save(output, format="PNG")
    return output.getvalue()


@contextmanager
def serve(directory, source):
    import uvicorn
    from fastapi.responses import Response
    from fastapi.testclient import TestClient
    from sqlalchemy.orm import sessionmaker

    sys.path.insert(0, str(source / "backend/src"))
    # Disable legacy discovery as well, so older revisions cannot acquire workstation configuration.
    os.environ.update(
        PYTHON_DOTENV_DISABLED="1",
        API_WRITE_TOKEN=TOKEN,
        API_HOST="127.0.0.1",
        API_PORT="8000",
        DATABASE_URL="postgresql://fixture@127.0.0.1:1/unreachable",
        POSTGRES_PORT="1",
        CORS_ORIGINS="*",
        DEPLOYMENT_ENVIRONMENT="local",
        MEDIA_ROOT=str(directory / "media"),
    )
    from knut_vandrar_backend.database import dependencies
    from knut_vandrar_backend.database.base import Base
    from knut_vandrar_backend.database.session import create_database_engine
    from knut_vandrar_backend.main import app
    from knut_vandrar_backend.models.enums import HikeStatus
    from knut_vandrar_backend.models.hike import Hike, HikeTranslation
    from knut_vandrar_backend.models.location import HikingLocation, LocationTranslation
    from knut_vandrar_backend.models.reference import Language
    from knut_vandrar_backend.models.translation import (
        TranslationConfiguration,
        TranslationFieldPolicy,
    )
    from knut_vandrar_backend.translations.fields import FIELDS

    engine = create_database_engine(f"sqlite:///{directory / 'fixture.sqlite'}")
    Base.metadata.create_all(engine)
    sessions = sessionmaker(bind=engine, autoflush=False)
    dependencies.SessionLocal = sessions
    fixed = datetime(2026, 6, 8, 8, tzinfo=UTC)
    with sessions.begin() as db:
        db.add_all(
            [
                Language(code=code, name=name, enabled=True, is_source=code == "en")
                for code, name in (("en", "English"), ("sv", "Swedish"), ("cs", "Czech"))
            ]
        )
        db.add(HikingLocation(id=LOCATION, published=True, created_at=fixed, updated_at=fixed))
        db.flush()
        db.add_all(
            [
                LocationTranslation(
                    location_id=LOCATION,
                    locale_code=code,
                    name=name,
                    created_at=fixed,
                    updated_at=fixed,
                )
                for code, name in TITLES.items()
            ]
        )
        db.add(
            Hike(
                id=HIKE,
                location_id=LOCATION,
                published=True,
                status=HikeStatus.PLANNED,
                initial_status=HikeStatus.PLANNED,
                created_at=fixed,
                updated_at=fixed,
                planned_start_at=datetime(2027, 6, 8, 8, tzinfo=UTC),
                planned_end_at=datetime(2027, 6, 15, 16, tzinfo=UTC),
                distance_km=112,
            )
        )
        db.flush()
        for code, title in TITLES.items():
            db.add(
                HikeTranslation(
                    hike_id=HIKE,
                    locale_code=code,
                    title=title,
                    slug="juniper",
                    summary_markdown={
                        "en": "Across an open ridge.",
                        "sv": "Över en öppen ås.",
                        "cs": "Přes otevřený hřeben.",
                    }[code],
                    created_at=fixed,
                    updated_at=fixed,
                )
            )
        policy = TranslationConfiguration(
            name="Fixture content",
            model="fixture",
            reasoning_effort="medium",
            instructions="",
            swedish={"instructions": "", "glossary": []},
            czech={"instructions": "", "glossary": []},
        )
        db.add(policy)
        db.flush()
        for field in FIELDS.values():
            db.add(
                TranslationFieldPolicy(
                    field_type=field.key,
                    configuration_id=None if field.manual_default else policy.id,
                    missing=field.default_missing,
                )
            )
    art = landscape()
    tile, dem = map_tile(), map_tile(elevation=True)
    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    origin = f"http://127.0.0.1:{sock.getsockname()[1]}"
    # Authenticate and seed an actual cover. The router's scheduler and external workers stay off.
    sealed = False

    @app.middleware("http")
    async def read_only(request, call_next):
        if sealed and request.method not in {"GET", "HEAD", "OPTIONS"}:
            return Response(status_code=405)
        if request.url.path == "/visual-tile.png":
            return Response(tile, media_type="image/png")
        if request.url.path == "/visual-dem.png":
            return Response(dem, media_type="image/png")
        if request.url.path == "/visual-landscape.png":
            return Response(art, media_type="image/png")
        return await call_next(request)

    client = TestClient(app, base_url=origin, headers={"Authorization": f"Bearer {TOKEN}"})
    photo = client.post(f"/api/hikes/{HIKE}/photos", content=art)
    photo.raise_for_status()
    applied = client.put(
        f"/api/hikes/{HIKE}/photos/cover", json={"photo_id": photo.json()["id"], "expected": None}
    )
    applied.raise_for_status()
    client.close()

    sealed = True

    server = uvicorn.Server(
        uvicorn.Config(app, lifespan="off", access_log=False, log_level="warning")
    )
    thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
    thread.start()
    try:
        until = time.monotonic() + 15
        while not server.started:
            if not thread.is_alive() or time.monotonic() >= until:
                raise RuntimeError("The synthetic API failed to start.")
            time.sleep(0.05)
        yield origin
    finally:
        server.should_exit = True
        thread.join(timeout=10)
        sock.close()
        engine.dispose()
