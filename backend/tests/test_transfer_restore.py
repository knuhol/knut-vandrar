"""Exercise both sides of the offline handoff using isolated PostgreSQL databases."""

import subprocess
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import replace
from hashlib import sha256
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import Engine, make_url, text
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend.api import photos
from knut_vandrar_backend.database import dependencies
from knut_vandrar_backend.database.revision import require_current_schema
from knut_vandrar_backend.database.session import create_database_engine
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking import credentials
from scripts.preservation.capture import ARCHIVED, archived_profiles, database_digest, row_inventory
from scripts.preservation.catalogue import REVISION, TABLES, check_beta
from scripts.preservation.media import KmlOrigin, capture_media
from scripts.preservation.rows import compare_rows, sequence_state, source_rows, source_snapshot
from scripts.preservation.transfer_rows import verify_rows
from tests.test_preservation_media import (
    COLLECTION,
    HIKE,
    NEIGHBOR,
    OTHER_PHOTO,
    PHOTO,
    ROUTE,
    make_store,
)
from tests.test_preservation_rows import seed

RestoredPair = tuple[Engine, Engine, Path, dict[tuple[UUID, str], KmlOrigin]]


@contextmanager
def _empty_database(postgres_url: str) -> Iterator[Engine]:
    # The postgres_url fixture admits only the private kv_test maintenance endpoint.
    admin = create_database_engine(postgres_url)
    name = f"kv47_test_{uuid4().hex}"
    engine = create_database_engine(admin.url.set(database=name))
    try:
        with admin.connect().execution_options(isolation_level="AUTOCOMMIT") as db:
            db.exec_driver_sql(f"CREATE DATABASE {name} TEMPLATE template0")
            try:
                yield engine
            finally:
                engine.dispose()
                db.exec_driver_sql(f"DROP DATABASE {name} WITH (FORCE)")
    finally:
        admin.dispose()


def _round_trip(source: Engine, archive: Path, restored: Engine) -> None:
    # Stream across stdin/stdout to use the same commands in the containerized lane.
    with archive.open("xb") as stream:
        subprocess.run(
            ["pg_dump", "--format=custom", f"--dbname={source.url.database}"],
            stdout=stream,
            check=True,
            timeout=30,
        )
    _restore(archive, restored)


def _restore(archive: Path, restored: Engine) -> None:
    with archive.open("rb") as incoming:
        subprocess.run(
            [
                "pg_restore",
                "--exit-on-error",
                "--no-owner",
                "--no-privileges",
                f"--dbname={restored.url.database}",
            ],
            stdin=incoming,
            check=True,
            timeout=30,
        )


def _load_alpha(engine: Engine, tmp_path: Path) -> tuple[Path, dict[tuple[UUID, str], KmlOrigin]]:
    with engine.begin() as db:
        db.exec_driver_sql((Path(__file__).parent / "fixtures/alpha_065.sql").read_text())
        db.execute(text("INSERT INTO alembic_version VALUES (:revision)"), {"revision": REVISION})
        db.exec_driver_sql("""
            INSERT INTO languages (code, name, is_source)
            VALUES ('sv', 'Swedish', false), ('en', 'English', true)
        """)
        seed(db)
    store = make_store(engine, tmp_path)
    with engine.begin() as db:
        db.execute(
            text("""
            UPDATE hikes SET published = false WHERE id = :private;
            UPDATE hikes SET track_collection_id = :collection, route_direction = 'forward',
                start_stage = :route, end_stage = :route WHERE id = :public;
            INSERT INTO hike_translations (id, hike_id, locale_code, title, summary_markdown, slug)
            VALUES (gen_random_uuid(), :public, 'en', 'Ridge', 'View', 'ridge'),
                   (gen_random_uuid(), :private, 'en', 'Draft', 'Draft', 'draft');
            INSERT INTO photo_translations (photo_id, locale_code, alt, caption)
            VALUES (:photo, 'en', 'View from ridge', NULL),
                   (:other, 'en', 'Draft view', 'Unpublished');
            UPDATE legacy_translation_configuration_snapshots SET glossary =
                '[{"term":"ridge"},{"term":"peak","hint": null},{"term":"ridge"}]';
            SELECT setval('garmin_settings_id_seq', 17, true)
            """),
            {
                "public": HIKE,
                "private": NEIGHBOR,
                "collection": COLLECTION,
                "route": ROUTE,
                "photo": PHOTO,
                "other": OTHER_PHOTO,
            },
        )

    return store.root.resolve(), store.origins


@pytest.fixture
def restored_pair(
    postgres_url: str,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    request: pytest.FixtureRequest,
) -> Iterator[RestoredPair]:
    url = make_url(postgres_url)
    monkeypatch.setenv("PGHOST", str(url.query.get("host") or url.host))
    monkeypatch.setenv("PGPORT", str(url.port))
    monkeypatch.setenv("PGUSER", url.username or "")
    monkeypatch.setenv("PGPASSWORD", url.password or "")
    archives = tmp_path / "archives"
    archives.mkdir(mode=0o700)
    with _empty_database(postgres_url) as source, _empty_database(postgres_url) as target:
        with _empty_database(postgres_url) as original:
            root, origins = _load_alpha(original, tmp_path)
            with original.begin() as db:
                db.exec_driver_sql("""
                    INSERT INTO translation_jobs(id,entity_type,entity_id,field_type,target_locale,
                        profile_fingerprint,reason,status)
                    VALUES (gen_random_uuid(),'hike',gen_random_uuid(),'hike.title','sv',repeat('a',64),'fixture','failed')
                """)
            if getattr(request, "param", None) == "with-credential":
                key = Fernet.generate_key()
                ciphertext = Fernet(key).encrypt(b"synthetic-only").decode()
                with original.begin() as db:
                    db.execute(
                        text("UPDATE garmin_settings SET password_ciphertext=:value"),
                        {"value": ciphertext},
                    )
                monkeypatch.setattr(
                    credentials,
                    "settings",
                    replace(settings, garmin_encryption_key=SecretStr(key.decode())),
                )
            # Retain this independently before the dump, never derive it from a mutable restore.
            with source_snapshot(original) as db:
                fingerprint = database_digest(db, row_inventory(db))
                (tmp_path / "frozen-rows.sha256").write_text(fingerprint)
            _round_trip(original, archives / "alpha.dump", source)
            with source_snapshot(original) as before, source_snapshot(source) as after:
                for name, table in TABLES.items():
                    compare_rows(table, source_rows(before, name), source_rows(after, name))
                assert sequence_state(before) == sequence_state(after) == (17, True)
        source.dispose()
        yield source, target, root, origins


def _assert_http_views(
    engine: Engine,
    media: Path,
    source_photo: dict[str, bytes],
    reader: TestClient,
    editor: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    sessions = sessionmaker[Session](bind=engine, autoflush=False)
    with monkeypatch.context() as patch:
        patch.setattr(dependencies, "SessionLocal", sessions)
        patch.setattr(photos, "settings", replace(settings, media_root=media))

        gallery = f"/api/hikes/{HIKE}/photos"
        response = reader.get(gallery)
        assert response.status_code == 200
        assert response.json() == editor.get(gallery).json()
        [public] = response.json()["items"]
        assert (public["id"], public["alt"], public["caption"]) == (
            str(PHOTO),
            "View from ridge",
            None,
        )
        assert [item["width"] for item in public["sources"]] == [7, 13, 29]
        assert public["thumbnail_url"] == public["sources"][0]["url"]
        assert public["image_url"] == public["sources"][-1]["url"]
        for item, variant in zip(
            public["sources"], ("thumbnail", "gallery-960", "fullscreen"), strict=True
        ):
            url = item["url"]
            expected = source_photo[f"photo/{variant}"]
            digest = sha256(expected).hexdigest()
            assert url == f"/api/photos/{PHOTO}/images/{variant}/{digest}?locale=en"
            image = reader.get(url, follow_redirects=False)
            assert image.status_code == 200
            assert image.headers["content-type"] == "image/webp"
            assert image.content == expected

        draft = f"/api/hikes/{NEIGHBOR}/photos"
        assert reader.get(draft).status_code == 404
        [private] = editor.get(draft).json()["items"]
        assert (private["id"], private["caption"]) == (str(OTHER_PHOTO), "Unpublished")
        assert reader.get(private["thumbnail_url"]).status_code == 404
        assert editor.get(private["thumbnail_url"]).status_code == 200

        original = f"/api/photos/{PHOTO}/original"
        assert reader.get(original).status_code == 401
        assert editor.get(original).content == source_photo["original"]


def test_transfer_and_recovery(
    restored_pair: RestoredPair,
    postgres_url: str,
    reader_client: TestClient,
    editor_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    from scripts.preservation.conversion import convert, lookup_profile
    from tests.test_transfer import make_plan

    source, target, root, origins = restored_pair
    with source_snapshot(source) as src:
        before = {name: list(source_rows(src, name)) for name in TABLES}
        media = capture_media(src, root, origins)
    source_photo = {
        record.role: (root / record.relative_name).read_bytes()
        for record in media
        if record.owner == f"hike/{HIKE}/photo/{PHOTO}"
    }
    source.dispose()
    plan = make_plan(source, target, root, origins, tmp_path)
    convert(plan)
    generation = plan.inputs.generation / "media"
    _assert_http_views(target, generation, source_photo, reader_client, editor_client, monkeypatch)

    with _empty_database(postgres_url) as restored:
        _round_trip(target, tmp_path / "beta.dump", restored)
        with source_snapshot(source) as src, restored.begin() as db:
            db.exec_driver_sql("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
            require_current_schema(db)
            check_beta(db)
            verify_rows(src, db, media)
        _assert_http_views(
            restored, generation, source_photo, reader_client, editor_client, monkeypatch
        )

    # Switch back to the original generation through its frozen 065 contract.
    # This includes the archived profile IDs, ordered duplicate terms and JSON null.
    with source_snapshot(source) as src:
        for name, table in TABLES.items():
            compare_rows(table, before[name], source_rows(src, name))
        assert sequence_state(src) == (17, True)
        assert capture_media(src, root, origins) == media
        recovered = archived_profiles(
            src, plan.inputs.generation / "archives" / "alpha.dump", plan.inputs.dump_sha256
        )
        assert recovered == {row.identity[0]: row for row in before[ARCHIVED]}

    # Recover an archived profile from a new restore without either original database identity.
    dump = plan.inputs.generation / "archives" / "alpha.dump"
    review = (plan.inputs.generation / "review.json").read_bytes()
    with _empty_database(postgres_url) as recovery:
        _restore(dump, recovery)
        with source_snapshot(recovery) as db:
            profile = before[ARCHIVED][0]
            key = UUID(profile.identity[0])
            assert lookup_profile(db, dump, review, plan.approved, key) == profile
            with pytest.raises(ValueError, match="Archive digest"):
                lookup_profile(db, tmp_path / "beta.dump", review, plan.approved, key)
            with pytest.raises(ValueError, match="approval"):
                lookup_profile(db, dump, review + b" ", plan.approved, key)
