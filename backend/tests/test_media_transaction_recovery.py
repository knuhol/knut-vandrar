"""Exercise lost application processes against disposable PostgreSQL and real media."""

import base64
import json
import os
import signal
import subprocess
import sys
from collections.abc import Iterator
from dataclasses import replace
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from time import monotonic, sleep
from uuid import UUID, uuid4
from zipfile import ZipFile

import pytest
from fastapi import HTTPException
from PIL import Image
from sqlalchemy import Connection, Engine, make_url, text
from sqlalchemy.orm import Session

from knut_vandrar_backend.api import location_photos, photos
from knut_vandrar_backend.api.photos import set_cover, upload_photo
from knut_vandrar_backend.api.schemas.photo import LocationSelection, PhotoCoverWrite
from knut_vandrar_backend.api.tracks import CreateTemplate, create_collection
from knut_vandrar_backend.database.session import create_database_engine
from knut_vandrar_backend.media.inventory import media_references
from knut_vandrar_backend.media.storage import file_digest, key_digest
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracks.uploads import RouteFile
from tests.test_track_bundle import export

HIKE, PHOTO, OTHER, REQUEST, LOCATION = (UUID(int=i) for i in range(1, 6))
GATE = 541001
CLEANUP = {"release": [], "retire_legacy": False}
ENDPOINT = ("-m", "knut_vandrar_backend.media.endpoint")
WORKER = ("-m", "tests.test_media_transaction_recovery")
Native = tuple[Engine, dict[str, str], Path]


def raster(color: str) -> bytes:
    data = BytesIO()
    Image.new("RGB", (97, 61), color).save(data, "PNG")

    return data.getvalue()


def run_python(env: dict[str, str], *args: str, data: bytes = b"") -> bytes:
    result = subprocess.run(
        [sys.executable, *args], input=data, capture_output=True, env=env, timeout=30
    )
    assert result.returncode == 0, result.stderr.decode(errors="replace")

    return result.stdout


@pytest.fixture
def native_media(postgres_url: str, tmp_path: Path) -> Iterator[Native]:
    url = make_url(postgres_url)
    admin = create_database_engine(url)
    name = f"kv54_test_{uuid4().hex}"
    engine = create_database_engine(url.set(database=name))
    root = tmp_path / "media"
    env = {
        **os.environ,
        "DATABASE_URL": engine.url.render_as_string(hide_password=False),
        "POSTGRES_PORT": str(url.port or 5432),
        "MEDIA_ROOT": str(root),
        "PYTHONPATH": str(Path(__file__).resolve().parents[1] / "src"),
    }
    try:
        with admin.connect().execution_options(isolation_level="AUTOCOMMIT") as db:
            db.exec_driver_sql(f"CREATE DATABASE {name}")
            try:
                run_python(env, "-m", "alembic", "upgrade", "head")
                yield engine, env, root
            finally:
                engine.dispose()
                db.exec_driver_sql(f"DROP DATABASE IF EXISTS {name} WITH (FORCE)")
    finally:
        admin.dispose()


def wait_for_advisory(db: Connection, application: str) -> None:
    stop = monotonic() + 10
    while monotonic() < stop:
        if (
            db.execute(
                text("SELECT wait_event FROM pg_stat_activity WHERE application_name = :name"),
                {"name": application},
            ).scalar()
            == "advisory"
        ):
            return

        sleep(0.02)

    pytest.fail(f"{application} never reached the expected PostgreSQL lock wait")


def files(root: Path) -> dict[str, bytes]:
    return {
        p.relative_to(root).as_posix(): p.read_bytes()
        for category in ("images", "tracks")
        for p in (root / category).glob("[a-f0-9][a-f0-9]/*")
        if p.is_file()
    }


@pytest.mark.parametrize(
    ("kind", "phase"),
    [
        ("photo", "before"),
        ("photo", "commit"),
        ("photo", "rollback"),
        ("photo", "after"),
        ("cover", "commit"),
        ("cover", "rollback"),
        ("location_photo", "commit"),
        ("location_photo", "rollback"),
        ("location_cover", "commit"),
        ("location_cover", "rollback"),
        ("gpx", "commit"),
        ("gpx", "rollback"),
    ],
)
def test_cleanup_waits_for_killed_publication(native_media: Native, kind: str, phase: str) -> None:
    engine, env, root = native_media
    run_python(env, *WORKER, "seed", kind)
    deferred = phase in {"commit", "rollback"}
    table = {
        "photo": "hike_photos",
        "cover": "hike_covers",
        "gpx": "track_routes",
        "location_photo": "location_photos",
        "location_cover": "location_covers",
    }[kind]
    with engine.begin() as db:
        _, old_keys = media_references(db)
        if deferred:
            db.exec_driver_sql(f"""
                CREATE FUNCTION pause_media_commit() RETURNS trigger LANGUAGE plpgsql AS $$
                BEGIN
                    PERFORM pg_advisory_xact_lock({GATE});
                    IF current_setting('kv54.test_rollback', true) = 'on' THEN
                        RAISE EXCEPTION 'intentional deferred abort';
                    END IF;
                    RETURN NEW;
                END $$;
                CREATE CONSTRAINT TRIGGER pause_media_commit AFTER INSERT OR UPDATE ON {table}
                DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION pause_media_commit();
            """)

    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as gate:
        if deferred:
            gate.exec_driver_sql(f"SELECT pg_advisory_lock({GATE})")

        try:
            with subprocess.Popen(
                [sys.executable, *WORKER, phase, kind],
                env={**env, "PGAPPNAME": "kv54-publisher"},
                stdout=subprocess.PIPE,
            ) as writer:
                try:
                    if deferred:
                        wait_for_advisory(gate, "kv54-publisher")
                    else:
                        assert writer.stdout is not None
                        assert writer.stdout.readline() == b"at-commit-boundary\n"

                    physical = files(root)
                    new_keys = physical.keys() - old_keys
                    assert new_keys
                    writer.kill()
                    assert writer.wait(timeout=10) == -signal.SIGKILL
                finally:
                    if writer.poll() is None:
                        writer.kill()

            with subprocess.Popen(
                [sys.executable, *ENDPOINT, "cleanup", "test"],
                env={**env, "PGAPPNAME": "kv54-cleanup"},
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
            ) as cleaner:
                try:
                    assert cleaner.stdin is not None
                    cleaner.stdin.write(json.dumps(CLEANUP).encode())
                    cleaner.stdin.close()
                    cleaner.stdin = None
                    if deferred:
                        wait_for_advisory(gate, "kv54-cleanup")
                        assert files(root) == physical
                        gate.exec_driver_sql(f"SELECT pg_advisory_unlock({GATE})")

                    result, _ = cleaner.communicate(timeout=10)
                    assert cleaner.returncode == 0
                finally:
                    if cleaner.poll() is None:
                        cleaner.kill()
        finally:
            if deferred:
                gate.exec_driver_sql("SELECT pg_advisory_unlock_all()")

    plan = json.loads(result)
    success = phase in {"commit", "after"}
    if success:
        assert new_keys.isdisjoint(plan["obsolete"])
    else:
        assert new_keys <= plan["obsolete"].keys()

    run_python(
        env, *ENDPOINT, "cleanup-apply", "test", data=json.dumps({**CLEANUP, "plan": plan}).encode()
    )
    with engine.begin() as db:
        _, keys = media_references(db)
        if success:
            assert new_keys <= keys
            expected_cover = OTHER
        else:
            assert keys == old_keys
            expected_cover = PHOTO

        if kind == "location_cover":
            assert (
                db.exec_driver_sql("SELECT photo_id FROM location_covers").scalar_one()
                == expected_cover
            )
        if kind == "cover":
            assert (
                db.exec_driver_sql("SELECT photo_id FROM hike_covers").scalar_one()
                == expected_cover
            )

    assert files(root) == {key: physical[key] for key in keys}
    assert all(file_digest(root / key) == key_digest(key) for key in keys)


def test_exact_upload_repairs_missing_and_corrupt_files(
    native_media: Native, monkeypatch: pytest.MonkeyPatch
) -> None:
    engine, env, root = native_media
    monkeypatch.setattr(photos, "settings", replace(settings, media_root=root))
    run_python(env, *WORKER, "seed", "photo")
    with Session(engine, autoflush=False) as db:
        uploaded = upload_photo(HIKE, raster("gold"), db, request_id=REQUEST)

    with engine.begin() as db:
        db.exec_driver_sql("UPDATE photo_translations SET caption = 'Retained caption'")

    expected = files(root)
    first, second = sorted(expected)
    (root / first).unlink()
    (root / second).write_bytes(b"corrupt")
    with Session(engine, autoflush=False) as db, pytest.raises(HTTPException) as conflict:
        upload_photo(HIKE, raster("blue"), db, request_id=REQUEST)

    assert conflict.value.status_code == 409
    with Session(engine, autoflush=False) as db:
        repaired = upload_photo(HIKE, raster("gold"), db, request_id=REQUEST)

    assert repaired["id"] == uploaded["id"] == REQUEST
    assert repaired["sort_order"] == uploaded["sort_order"]
    assert repaired["caption"] == "Retained caption"
    assert files(root) == expected


def worker(phase: str, kind: str) -> None:
    from knut_vandrar_backend.database.session import engine

    class PausingSession(Session):
        def commit(self) -> None:
            if phase == "before":
                self.flush()
                print("at-commit-boundary", flush=True)
                sleep(15)

            super().commit()
            if phase == "after":
                print("at-commit-boundary", flush=True)
                sleep(15)

    with PausingSession(engine, autoflush=False) as db:
        if phase == "seed":
            db.execute(
                text(
                    "INSERT INTO hikes(id, published, status, initial_status) VALUES (:id, false, 'planned', 'planned')"
                ),
                {"id": HIKE},
            )
            if kind in {"gpx", "location_photo", "location_cover"}:
                db.execute(
                    text("INSERT INTO hiking_locations(id, kind) VALUES (:id, 'trail')"),
                    {"id": LOCATION},
                )

            db.commit()
            if kind == "location_cover":
                location_photos.upload(LOCATION, raster("red"), db, request_id=PHOTO)
                location_photos.upload(LOCATION, raster("blue"), db, request_id=OTHER)
                location_photos.save_selection(
                    LOCATION,
                    LocationSelection(cover=PhotoCoverWrite(photo_id=PHOTO, expected=None)),
                    db,
                )
            if kind == "cover":
                upload_photo(HIKE, raster("red"), db, request_id=PHOTO)
                upload_photo(HIKE, raster("blue"), db, request_id=OTHER)
                set_cover(HIKE, PhotoCoverWrite(photo_id=PHOTO, expected=None), db)

            return
        if phase == "rollback":
            db.execute(text("SET LOCAL kv54.test_rollback = 'on'"))
        if kind == "photo":
            upload_photo(HIKE, raster("gold"), db, request_id=REQUEST)
        elif kind == "location_photo":
            location_photos.upload(LOCATION, raster("gold"), db, request_id=REQUEST)
        elif kind == "location_cover":
            location_photos.save_selection(
                LOCATION,
                LocationSelection(cover=PhotoCoverWrite(photo_id=OTHER, expected=PHOTO)),
                db,
            )
        elif kind == "cover":
            set_cover(HIKE, PhotoCoverWrite(photo_id=OTHER, expected=PHOTO), db)
        else:
            # Construct the incoming GPX outside the destination, which may not exist yet.
            with TemporaryDirectory() as directory:
                manifest, data = export(Path(directory))
                data["collection"]["route_names"] = ["Trail 7A ←"]
                route = manifest.parent / data["routes"][0]["filename"]
                archive = BytesIO()
                with ZipFile(archive, "w") as zipped:
                    zipped.writestr(manifest.name, json.dumps(data))
                    zipped.write(route, route.name)

            create_collection(
                CreateTemplate(
                    location_id=LOCATION,
                    orientation="preserve",
                    file=RouteFile(
                        filename="template.zip",
                        content=base64.b64encode(archive.getvalue()).decode(),
                    ),
                ),
                db,
            )


if __name__ == "__main__":
    worker(sys.argv[1], sys.argv[2])
