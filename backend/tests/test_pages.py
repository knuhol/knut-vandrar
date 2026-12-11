"""Independent page publication, template validation, and migrated content."""

from collections.abc import Iterator
from pathlib import Path

import pytest
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.operations import Operations
from alembic.script import ScriptDirectory
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend.database import dependencies
from knut_vandrar_backend.database.session import create_database_engine


@pytest.fixture()
def api_database(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> Iterator[sessionmaker[Session]]:
    """Serve the rows created by the original page migrations with the shared request policy."""
    engine = create_database_engine(f"sqlite:///{tmp_path / 'pages.db'}")
    config = Config()
    config.set_main_option("script_location", str(Path(__file__).resolve().parents[1] / "alembic"))
    scripts = ScriptDirectory.from_config(config)
    with engine.begin() as connection, Operations.context(MigrationContext.configure(connection)):
        for revision in (
            "012_manual_pages",
            "013_privacy_policy",
            "014_umami_privacy_policy",
        ):
            migration = scripts.get_revision(revision)
            assert migration is not None
            migration.module.upgrade()
    sessions = sessionmaker[Session](engine)

    monkeypatch.setattr(dependencies, "SessionLocal", sessions)
    try:
        yield sessions
    finally:
        engine.dispose()


def test_migrated_content_and_no_locale_fallback(reader_client: TestClient) -> None:
    for locale in ("en", "sv", "cs"):
        response = reader_client.get(f"/api/pages/about?locale={locale}")
        assert response.status_code == 200
        page = response.json()
        assert page["content"]["type"] == "about"
        assert "[current_age]" in page["content"]["body_markdown"]
        assert "[years_in_sweden]" in page["content"]["body_markdown"]
        assert page["available_locales"] == ["cs", "en", "sv"]
    notes = reader_client.get("/api/pages/czech-translation-notes?locale=cs").json()
    assert notes["content"]["title"] == "Proč píšu hike a trail"
    assert "Section hike" in notes["content"]["body_markdown"]
    for locale in ("sv", "en"):
        assert (
            reader_client.get(f"/api/pages/czech-translation-notes?locale={locale}").status_code
            == 404
        )
    assert reader_client.get("/api/pages/about?locale=de").status_code == 422
    assert len(reader_client.get("/api/pages").json()) == 7


def test_admin_reads_are_private_and_publication_is_independent(
    editor_client: TestClient, reader_client: TestClient
) -> None:
    assert reader_client.get("/api/page-locales").status_code == 401
    rows = editor_client.get("/api/page-locales").json()["items"]
    row = next(row for row in rows if row["page_key"] == "about" and row["locale"] == "sv")
    entity_id = row.pop("id")
    row["published"] = False
    assert reader_client.put(f"/api/page-locales/{entity_id}", json=row).status_code == 401
    assert editor_client.put(f"/api/page-locales/{entity_id}", json=row).status_code == 200
    assert reader_client.get(f"/api/page-locales/{entity_id}").status_code == 401
    assert reader_client.get("/api/pages/about?locale=sv").status_code == 404
    assert reader_client.get("/api/pages/about?locale=en").json()["available_locales"] == [
        "cs",
        "en",
    ]
    assert len(reader_client.get("/api/pages").json()) == 6
    row["published"] = True
    row["indexable"] = False
    assert editor_client.put(f"/api/page-locales/{entity_id}", json=row).status_code == 200
    assert reader_client.get("/api/pages/about?locale=sv").json()["indexable"] is False


def test_manual_locale_create_update_delete_and_template_validation(
    editor_client: TestClient, reader_client: TestClient
) -> None:
    payload = {
        "page_key": "czech-translation-notes",
        "locale": "sv",
        "published": False,
        "content": {
            "type": "standard",
            "eyebrow": "Language",
            "title": "Notes",
            "introduction": "Intro",
            "body_markdown": "Body",
        },
    }
    response = editor_client.post("/api/page-locales", json=payload)
    assert response.status_code == 201
    entity_id = response.json()["id"]
    assert reader_client.get("/api/pages/czech-translation-notes?locale=sv").status_code == 404
    assert editor_client.post("/api/page-locales", json=payload).status_code == 409
    payload["published"] = True
    assert editor_client.put(f"/api/page-locales/{entity_id}", json=payload).status_code == 200
    assert reader_client.get("/api/pages/czech-translation-notes?locale=sv").json()[
        "available_locales"
    ] == ["cs", "sv"]
    payload["page_key"] = "about"
    assert editor_client.put(f"/api/page-locales/{entity_id}", json=payload).status_code == 422
    path = f"/api/page-locales/{entity_id}"
    assert editor_client.request("DELETE", path, json=response.json()).status_code == 412
    published = editor_client.get(path).json()
    assert published["published"] is True
    assert editor_client.request("DELETE", path, json=published).status_code == 204
    assert reader_client.get("/api/pages/czech-translation-notes?locale=sv").status_code == 404


def test_privacy_policy_is_published_editable_and_not_indexable(
    editor_client: TestClient, reader_client: TestClient
) -> None:
    for locale in ("sv", "en", "cs"):
        response = reader_client.get(f"/api/pages/privacy-policy?locale={locale}")
        assert response.status_code == 200
        page = response.json()
        assert page["content"]["type"] == "standard"
        assert page["indexable"] is False
        assert page["available_locales"] == ["cs", "en", "sv"]
        assert "umami.vandrar.se" in page["content"]["body_markdown"]
        assert "knut-analytics-consent" not in page["content"]["body_markdown"]
        assert "Google Analytics" not in page["content"]["body_markdown"]
        assert "**Cookie settings**" not in page["content"]["body_markdown"]
        assert "**Inställningar för kakor**" not in page["content"]["body_markdown"]
        assert "**Nastavení cookies**" not in page["content"]["body_markdown"]
    rows = editor_client.get("/api/page-locales").json()["items"]
    row = next(row for row in rows if row["page_key"] == "privacy-policy" and row["locale"] == "en")
    entity_id = row.pop("id")
    row["content"]["title"] = "Updated privacy policy"
    assert editor_client.put(f"/api/page-locales/{entity_id}", json=row).status_code == 200
    assert (
        reader_client.get("/api/pages/privacy-policy?locale=en").json()["content"]["title"]
        == "Updated privacy policy"
    )


def test_conditional_draft_storage_and_publication(
    editor_client: TestClient, reader_client: TestClient
) -> None:
    path = "/api/page-locales"
    draft = editor_client.post(
        path + "/drafts",
        json={
            "page_key": "czech-translation-notes",
            "locale": "en",
            "content": {"type": "standard"},
        },
    )
    assert draft.status_code == 201, draft.text
    path += "/" + draft.json()["id"]

    def write(key: str, before: str, value: str) -> Response:
        return editor_client.patch(
            path,
            json={
                "changes": [{"path": ["content", key], "before": before, "value": value}],
                "context": {
                    "published": False,
                    "locale": "en",
                    "page_key": "czech-translation-notes",
                },
            },
        )

    assert write("title", "", "First").status_code == 200
    independent = write("body_markdown", "", "Independent edit")
    assert independent.json()["content"]["title"] == "First"
    assert write("title", "", "Other tab").status_code == 412
    assert write("title", "", "First").status_code == 200  # acknowledgement lost
    assert reader_client.get("/api/pages/czech-translation-notes?locale=en").status_code == 404
    blocked = editor_client.post(path + "/publication", json=independent.json())
    assert blocked.status_code == 422
    assert any(item["loc"][-1] == "eyebrow" for item in blocked.json()["detail"])
    assert write("eyebrow", "", "Language").status_code == 200
    ready = write("introduction", "", "Introduction")
    assert editor_client.post(path + "/publication", json=independent.json()).status_code == 412
    assert editor_client.post(path + "/publication", json=ready.json()).json()["published"]
    assert write("title", "First", "Late autosave").status_code == 412
    assert (
        reader_client.get("/api/pages/czech-translation-notes?locale=en").json()["content"]["title"]
        == "First"
    )
