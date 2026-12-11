"""Preserve original bytes and recorded raster identity across the historical media upgrade."""

import hashlib
from dataclasses import replace
from io import BytesIO
from pathlib import Path
from uuid import uuid4

import pytest
from alembic.config import Config
from PIL import Image
from sqlalchemy import create_engine, text

from alembic import command
from knut_vandrar_backend import settings
from knut_vandrar_backend.media.storage import file_key, media_path


def test_revision_056_verifies_and_preserves_a_legacy_gallery(
    postgres_url: str, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    admin = create_engine(postgres_url)
    schema = f"kv_test_{uuid4().hex}"
    with admin.begin() as connection:
        connection.execute(text(f"CREATE SCHEMA {schema}"))
    engine = create_engine(admin.url.update_query_dict({"options": f"-csearch_path={schema}"}))
    try:
        root = tmp_path / "legacy-media"
        monkeypatch.setattr(
            settings,
            "settings",
            replace(settings.settings, database_url=engine.url, media_root=root),
        )
        config = Config("alembic.ini")
        command.upgrade(config, "055_unified_tags")
        hike, photo = uuid4(), uuid4()
        source = root / "photos" / str(photo)
        source.mkdir(parents=True)
        files = {}
        # The old policy allowed a narrow panorama beyond today's per-edge limit.
        for kind, width, codec in (
            ("original", 33_000, "PNG"),
            ("thumbnail", 64, "WEBP"),
            ("fullscreen", 256, "WEBP"),
        ):
            output = BytesIO()
            with Image.new("RGB", (width, 1), "#345678") as image:
                image.save(output, codec)
            files[kind] = output.getvalue()
            (source / kind).write_bytes(files[kind])
        digests = {kind: hashlib.sha256(content).hexdigest() for kind, content in files.items()}
        with engine.begin() as connection:
            connection.execute(
                text("INSERT INTO hikes (id, status) VALUES (:id, 'planned')"), {"id": hike}
            )
            connection.execute(
                text("""INSERT INTO hike_photos (id,hike_id,sort_order,original_type,digest,width,height)
                       VALUES (:id,:hike,0,'image/jpeg',:digest,256,1)"""),
                {"id": photo, "hike": hike, "digest": digests["original"]},
            )
        with pytest.raises(RuntimeError, match="expected image/jpeg, found image/png"):
            command.upgrade(config, "056_unified_photo_storage")
        with engine.begin() as connection:
            assert (
                connection.scalar(text("SELECT version_num FROM alembic_version"))
                == "055_unified_tags"
            )
            connection.execute(
                text("UPDATE hike_photos SET original_type='image/png' WHERE id=:id"), {"id": photo}
            )
        command.upgrade(config, "056_unified_photo_storage")
        with engine.connect() as connection:
            actual = connection.execute(
                text(
                    "SELECT id, hike_id, digest, thumbnail_sha256, fullscreen_sha256 FROM hike_photos"
                )
            ).one()
        assert tuple(actual) == (
            photo,
            hike,
            digests["original"],
            digests["thumbnail"],
            digests["fullscreen"],
        )
        for kind, digest in digests.items():
            assert media_path(root, file_key(digest)).read_bytes() == files[kind]
    finally:
        engine.dispose()
        with admin.begin() as connection:
            connection.execute(text(f"DROP SCHEMA {schema} CASCADE"))
        admin.dispose()
