"""Shared API payloads, images, and translation requests for tests."""

from datetime import UTC, datetime, timedelta
from io import BytesIO
from typing import Any, cast
from uuid import UUID

from fastapi.testclient import TestClient
from httpx2 import Response
from PIL import Image
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend.database import dependencies
from knut_vandrar_backend.locations.classification import LOWLAND_LOCATION_TAG_ID
from knut_vandrar_backend.main import app
from knut_vandrar_backend.models.tag import LocationTag, Tag, TagTranslation
from knut_vandrar_backend.models.translation import TranslationJob

TEST_WRITE_TOKEN = "test-write-token-" + "a" * 32


def _png_image(size: tuple[int, int]) -> bytes:
    output = BytesIO()
    Image.new("RGB", size, (20, 100, 180)).save(output, format="PNG")

    return output.getvalue()


def _planned_payload(**overrides: object) -> dict[str, object]:
    start = datetime(2026, 5, 1, 9, tzinfo=UTC)
    payload: dict[str, object] = {
        "status": "planned",
        "planned_start_at": start.isoformat(),
        "planned_end_at": (start + timedelta(days=13, hours=23)).isoformat(),
        "source": {
            "title": "Hike through the Highlands",
            "tagline": "A few days outside",
            "summary_markdown": "A short summary reused on both pages.",
            "description_markdown": "## The plan\n\nFollow the trail.",
        },
        "cards": [{"type": "route", "url": "https://example.com/route.gpx"}],
    }
    payload.update(overrides)

    return payload


def _db_session(client: TestClient) -> Session:
    factory = cast(sessionmaker[Session], app.state.testing_session_local)

    return factory()


def _get_jobs(client: TestClient) -> list[dict[str, object]]:
    db = _db_session(client)
    jobs = db.scalars(select(TranslationJob)).all()
    result: list[dict[str, object]] = [{"target_locale": job.target_locale} for job in jobs]
    db.close()

    return result


def _save_translation(
    client: TestClient,
    kind: str,
    field: str,
    owner: str,
    locale: str,
    text: str | None,
    *,
    confirm: bool = False,
    draft_owner: str | None = None,
) -> Response:
    path = f"/api/translations/fields/{kind}/{field}/{owner}"
    units = client.get(path).json()
    unit = next(item for item in units if item["locale"] == locale)

    if draft_owner:
        query = f"?draft_owner={draft_owner}"
    else:
        query = ""

    return client.patch(
        f"{path}/{locale}{query}",
        json={
            "action": "save",
            "source_fingerprint": unit["source_fingerprint"] or "",
            "source_revision": unit["source_revision"],
            "target_revision": unit["target_revision"],
            "text": text,
            "confirm_protected_removal": confirm,
        },
    )


def _select_uploaded_cover(
    client: TestClient,
    hike_id: str,
    content: bytes,
    previous: str | None = None,
) -> dict[str, Any]:
    path = f"/api/hikes/{hike_id}"
    upload = client.post(path + "/photos", content=content)
    assert upload.status_code == 201, upload.text
    selected = client.put(
        path + "/photos/cover",
        json={"photo_id": upload.json()["id"], "expected": previous},
    )
    assert selected.status_code == 200, selected.text

    return cast(dict[str, Any], client.get(path).json())


def _localized_changes(kind: str, **fields: str) -> list[dict[str, object]]:
    return [
        {
            "field_type": f"{kind}.{field}",
            "locale": locale,
            "source_fingerprint": None,
            "source_revision": None,
            "target_revision": None,
            "text": value,
        }
        for field, value in fields.items()
        for locale in ("en", "sv")
    ]


def _complete_location(
    client: TestClient, path: str, *, swedish: dict[str, str] | None = None
) -> None:
    source = client.get(path + "?locale=cs").json()
    owner = path.rsplit("/", 1)[-1]
    for field in ("name", "season_note", "overnight_restrictions_note"):
        if not (value := source.get(field)):
            continue
        for locale in ("en", "sv"):
            text = value
            if locale == "sv" and swedish is not None:
                text = swedish.get(field, value)

            result = _save_translation(client, "location", field, owner, locale, text)
            assert result.is_success, result.text
    prepare_location(client, UUID(owner))


def prepare_location(client: TestClient, place: UUID) -> None:
    with dependencies.SessionLocal.begin() as db:
        tag = LOWLAND_LOCATION_TAG_ID
        if not db.get(Tag, tag):
            db.add(Tag(id=tag, name_key="lowlands", icon="tag", position=0))
            db.flush()
            for locale in ("cs", "en", "sv"):
                db.add(TagTranslation(tag_id=tag, locale_code=locale, name="Lowlands"))
        db.add(LocationTag(location_id=place, tag_id=tag))
    path = f"/api/locations/{place}/photos"
    uploaded = client.post(path, content=_png_image((32, 24)))
    assert uploaded.is_success, uploaded.text
    result = client.put(
        path + "/selection", json={"cover": {"photo_id": uploaded.json()["id"], "expected": None}}
    )
    assert result.is_success, result.text
