"""Serve synthetic hiking records, SQLite and media inside the test container."""

import asyncio
import json
import os
import socket
import sys
import threading
import time
from contextlib import contextmanager
from datetime import UTC, datetime
from io import BytesIO
from pathlib import Path
from urllib.request import Request, urlopen
from uuid import UUID

HIKE = UUID("a0000000-0000-4000-8000-000000000001")
DRAFT = UUID("a0000000-0000-4000-8000-000000000002")
UNLOCATED = UUID("a0000000-0000-4000-8000-000000000004")
NEIGHBOR = UUID("a0000000-0000-4000-8000-000000000003")
LOCATION = UUID("b0000000-0000-4000-8000-000000000001")
PHOTO = UUID("c0000000-0000-4000-8000-000000000001")
TITLES = {"en": "Juniper ridge", "sv": "Enåsen", "cs": "Jalovcový hřeben"}
LOCATION_NAMES = {**TITLES, "sv": "Enåsleden"}
TOKEN = "browser-fixture-only-" + "x" * 36
PROXY_PROOF = "browser-fixture-only-" + "p" * 36


def landscape():
    from PIL import Image, ImageDraw

    image = Image.new("RGB", (1100, 620), "#bccfcf")
    canvas = ImageDraw.Draw(image)
    canvas.polygon(
        [
            (0, 390),
            (290, 130),
            (600, 370),
            (940, 180),
            (1100, 290),
            (1100, 620),
            (0, 620),
        ],
        fill="#647b75",
    )
    canvas.polygon(
        [
            (0, 410),
            (260, 302),
            (670, 444),
            (950, 340),
            (1100, 370),
            (1100, 620),
            (0, 620),
        ],
        fill="#344e44",
    )
    canvas.polygon([(320, 620), (545, 430), (580, 420), (478, 620)], fill="#d0bc93")
    stream = BytesIO()
    image.save(stream, format="PNG")

    return stream.getvalue()


def map_tile(elevation=False):
    from PIL import Image, ImageDraw

    if elevation:
        colour = (128, 0, 0)
    else:
        colour = "#d2ddca"

    image = Image.new("RGB", (256, 256), colour)
    if not elevation:
        draw = ImageDraw.Draw(image)
        draw.line([(0, 90), (80, 120), (180, 95), (256, 110)], fill="#9bbac6", width=6)
        draw.line([(40, 0), (95, 78), (120, 154), (175, 256)], fill="#aa9678", width=3)

    output = BytesIO()
    image.save(output, format="PNG")

    return output.getvalue()


@contextmanager
def serve(directory):
    import uvicorn
    from fastapi.responses import JSONResponse, Response
    from sqlalchemy.orm import sessionmaker

    backend_source = Path("/app/src")
    sys.path.insert(0, str(backend_source))
    os.environ.update(
        PYTHON_DOTENV_DISABLED="1",
        API_WRITE_TOKEN=TOKEN,
        EDITORIAL_BINDING_KEY="browser-fixture-only-" + "k" * 36,
        API_ACCESS_PROXY_SECRET=PROXY_PROOF,
        API_HOST="127.0.0.1",
        API_PORT="8000",
        DATABASE_URL="postgresql://fixture@127.0.0.1:1/unreachable",
        POSTGRES_PORT="1",
        CORS_ORIGINS="*",
        DEPLOYMENT_ENVIRONMENT="local",
        MEDIA_ROOT=str(directory / "media"),
    )
    from knut_vandrar_backend import main
    from knut_vandrar_backend.database import dependencies
    from knut_vandrar_backend.database.base import Base
    from knut_vandrar_backend.database.session import create_database_engine
    from knut_vandrar_backend.hikes import reconcile
    from knut_vandrar_backend.models.enums import HikeStatus, PageKey, PageTemplate
    from knut_vandrar_backend.models.hike import (
        Hike,
        HikeRouteCountries,
        HikeSlugAlias,
        HikeTranslation,
    )
    from knut_vandrar_backend.models.location import HikingLocation, LocationTranslation
    from knut_vandrar_backend.models.page import PageDefinition, PageLocale
    from knut_vandrar_backend.models.reference import Language
    from knut_vandrar_backend.models.tag import Tag, TagTranslation
    from knut_vandrar_backend.models.translation import (
        TranslationConfiguration,
        TranslationFieldPolicy,
    )
    from knut_vandrar_backend.tags.service import name_key
    from knut_vandrar_backend.translations.fields import FIELDS, SOURCE

    if not Path(main.__file__).resolve().is_relative_to(backend_source):
        raise RuntimeError("FastAPI was imported from outside the exported backend tree.")

    app = main.app
    # Import the real recording without looking up names on an external map service.
    reconcile.nearby_place = lambda *_: None
    engine = create_database_engine(f"sqlite:///{directory / 'fixture.sqlite'}")
    Base.metadata.create_all(engine)
    sessions = sessionmaker(bind=engine, autoflush=False)
    dependencies.SessionLocal = sessions
    fixed = datetime(2026, 6, 8, 8, tzinfo=UTC)
    with sessions.begin() as db:
        db.add_all(
            [
                Language(code=code, name=name, enabled=True, is_source=code == SOURCE)
                for code, name in (
                    ("en", "English"),
                    ("sv", "Swedish"),
                    ("cs", "Czech"),
                )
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
                for code, name in LOCATION_NAMES.items()
            ]
        )
        for position, (icon, names) in enumerate(
            (
                ("trees", {"en": "Woodland", "sv": "Skog", "cs": "Les"}),
                ("mountain", {"en": "Mountains", "sv": "Fjäll", "cs": "Hory"}),
                ("tag", {"en": "Landmark", "sv": "Landmärke", "cs": "Orientační bod"}),
            )
        ):
            tag = Tag(name_key=name_key(names[SOURCE]), icon=icon, position=position)
            db.add(tag)
            db.flush()
            db.add_all(
                TagTranslation(tag_id=tag.id, locale_code=locale, name=name)
                for locale, name in names.items()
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
                planned_end_at=datetime(2027, 9, 2, 16, tzinfo=UTC),
                distance_km=638,
            )
        )
        db.flush()
        db.add(HikeSlugAlias(hike_id=HIKE, locale_code="en", slug="old-juniper"))
        draft = Hike(
            id=DRAFT,
            location_id=LOCATION,
            published=False,
            status=HikeStatus.PLANNED,
            initial_status=HikeStatus.PLANNED,
            created_at=fixed,
            updated_at=fixed,
        )
        db.add(draft)
        # Both undated hikes follow Juniper. The draft sorts before the public neighbor.
        db.add(
            Hike(
                id=NEIGHBOR,
                location_id=LOCATION,
                published=True,
                status=HikeStatus.PLANNED,
                initial_status=HikeStatus.PLANNED,
                created_at=fixed,
                updated_at=fixed,
            )
        )
        db.add(
            Hike(
                id=UNLOCATED,
                published=True,
                status=HikeStatus.PLANNED,
                initial_status=HikeStatus.PLANNED,
                created_at=fixed,
                updated_at=fixed,
            )
        )
        db.flush()
        db.add(
            HikeTranslation(
                hike_id=draft.id,
                locale_code=SOURCE,
                title="Unpublished ridge notes",
                slug="private-ridge",
                summary_markdown="Private research notes.",
                created_at=fixed,
                updated_at=fixed,
            )
        )
        db.add_all(
            [
                PageDefinition(key=PageKey.ABOUT, template=PageTemplate.ABOUT),
                PageDefinition(key=PageKey.PRIVACY_POLICY, template=PageTemplate.STANDARD),
            ]
        )
        db.flush()
        about_titles = {
            "en": "Field notes from the ridge",
            "sv": "Anteckningar från åsen",
            "cs": "Zápisky z dlouhého putování po horském hřebeni",
        }
        for code, title in TITLES.items():
            db.add(
                HikeTranslation(
                    hike_id=NEIGHBOR,
                    locale_code=code,
                    title="Pine ridge",
                    slug="pine-ridge",
                    summary_markdown="Through the pines.",
                    created_at=fixed,
                    updated_at=fixed,
                )
            )
            db.add(
                HikeTranslation(
                    hike_id=UNLOCATED,
                    locale_code=code,
                    title={
                        "cs": "Dvě různé cesty k vodopádu Njupeskär",
                        "en": "Two ways to get to Njupeskär waterfall",
                        "sv": "Två olika vägar till vattenfallet Njupeskär",
                    }[code],
                    slug="two-paths",
                    summary_markdown="Across the valley.",
                    created_at=fixed,
                    updated_at=fixed,
                )
            )
            copy = {
                "eyebrow": title,
                "title": about_titles[code],
                "introduction": title,
                "body_markdown": "## " + title + "\n\n" + about_titles[code],
            }
            db.add_all(
                [
                    PageLocale(
                        page_key=PageKey.ABOUT,
                        locale=code,
                        published=True,
                        indexable=True,
                        content={
                            **copy,
                            "type": "about",
                            "portrait_alt": title,
                            "caption": title,
                            "aside_title": title,
                            "aside_text": about_titles[code],
                            "cta_title": title,
                            "cta_text": about_titles[code],
                            "cta": title,
                        },
                    ),
                    PageLocale(
                        page_key=PageKey.PRIVACY_POLICY,
                        locale=code,
                        published=True,
                        indexable=False,
                        content={**copy, "type": "standard"},
                    ),
                ]
            )
            db.add(
                HikeTranslation(
                    hike_id=HIKE,
                    locale_code=code,
                    title=title,
                    hiking_locality={
                        "en": "Juniper ridge",
                        "sv": "Dalgången mellan Rövarleden och Järnsjöleden",
                        "cs": "Údolí pod hřebenem",
                    }[code],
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

        # The comparison also runs against the original English-source revision.
        target = "english"
        if SOURCE == "en":
            target = "czech"

        target_configuration = {target: {"instructions": "", "glossary": []}}
        policy = TranslationConfiguration(
            id=UUID("d0000000-0000-4000-8000-000000000001"),
            name="Fixture content",
            model="fixture",
            reasoning_effort="medium",
            instructions="",
            swedish={"instructions": "", "glossary": []},
            **target_configuration,
        )
        db.add(policy)
        db.flush()
        for field in FIELDS.values():
            configuration_id = None
            if not field.manual_default:
                configuration_id = policy.id

            legacy_policy = {}
            if SOURCE == "en":
                legacy_policy["missing"] = field.default_missing

            db.add(
                TranslationFieldPolicy(
                    field_type=field.key,
                    configuration_id=configuration_id,
                    **legacy_policy,
                )
            )

    art = landscape()
    tile = map_tile()
    dem = map_tile(elevation=True)
    sock = socket.socket()
    sock.bind(("0.0.0.0", 8000))
    ready = False
    origin = f"http://127.0.0.1:{sock.getsockname()[1]}"
    # Authenticate and seed an actual cover. The router's scheduler and external workers stay off.

    # Test-only coordination lives in this disposable API, outside application code.
    reads = {
        f"/api/hikes/{HIKE}/photos": "gallery",
        f"/api/hikes/{HIKE}/neighbors/en": "neighbors",
        f"/api/hikes/{HIKE}/planned-map": "map",
    }
    held = None
    blocked = asyncio.Event()
    release = asyncio.Event()
    observed = []

    @app.middleware("http")
    async def hold_secondary(request, call_next):
        nonlocal held
        path = request.url.path
        if path == "/browser-ready":
            if ready:
                return Response(status_code=200)
            return Response(status_code=503)
        if path == "/browser-barrier" and request.method == "POST":
            action = request.query_params.get("action")
            if action in {"fail-gallery", "fail-neighbors"}:
                held = action
                observed.clear()
            elif action in reads.values():
                held = action
                blocked.clear()
                release.clear()
                observed.clear()
            elif action == "wait":
                await asyncio.wait_for(blocked.wait(), timeout=12)
            elif action == "release":
                held = None
                release.set()
            else:
                return Response(status_code=400)

            return JSONResponse(observed)
        if held:
            read = reads.get(path)
            if path == "/api/hikes/en/juniper":
                if "include_page_content" in request.query_params:
                    read = "combined"
                else:
                    read = "essential"
            if read:
                observed.append(read)
            if read and held == f"fail-{read}":
                return Response(status_code=503)
            if read == held or read == "combined":
                blocked.set()
                await asyncio.wait_for(release.wait(), timeout=20)
        if request.url.path == "/browser-tile.png":
            return Response(tile, media_type="image/png")
        if request.url.path == "/browser-dem.png":
            return Response(dem, media_type="image/png")
        if request.url.path == "/browser-landscape.png":
            return Response(art, media_type="image/png")

        return await call_next(request)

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

        headers = {"Authorization": f"Bearer {TOKEN}", "Content-Type": "image/png"}
        photos = f"{origin}/api/hikes/{HIKE}/photos"
        upload = Request(f"{photos}?request_id={PHOTO}", data=art, headers=headers)
        with urlopen(upload, timeout=15) as result:
            cover = {"photo_id": json.load(result)["id"], "expected": None}
        headers["Content-Type"] = "application/json"
        apply = Request(photos + "/cover", json.dumps(cover).encode(), headers, method="PUT")
        with urlopen(apply, timeout=15), sessions.begin() as db:
            db.add(
                HikeRouteCountries(
                    hike_id=HIKE,
                    status=HikeStatus.PLANNED,
                    country_codes=["SE", "NO"],
                    hike_updated_at=db.get_one(Hike, HIKE).updated_at,
                    checked_at=fixed,
                )
            )
        ready = True

        yield sock.getsockname()[1]
    finally:
        server.should_exit = True
        thread.join(timeout=10)
        sock.close()
        engine.dispose()


if __name__ == "__main__":
    with serve(Path("/fixture")):
        threading.Event().wait()
