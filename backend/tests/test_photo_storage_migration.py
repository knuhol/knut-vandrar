"""Preserve original bytes and recorded raster identity across the historical media upgrade."""

import hashlib
from collections.abc import Iterator
from dataclasses import replace
from io import BytesIO
from pathlib import Path
from uuid import NAMESPACE_URL, uuid4, uuid5

import pytest
from alembic.config import Config
from PIL import Image, ImageOps
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.orm import sessionmaker

from alembic import command
from knut_vandrar_backend import settings
from knut_vandrar_backend.media import backfill_gallery
from knut_vandrar_backend.media.encoding import ImageTooLarge
from knut_vandrar_backend.media.photos import process_photo
from knut_vandrar_backend.media.storage import file_key, media_path
from knut_vandrar_backend.models.photo import PhotoDerivative


@pytest.fixture
def legacy_database(
    postgres_url: str, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> Iterator[tuple[Engine, Path, Config]]:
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
        yield engine, root, config
    finally:
        engine.dispose()
        with admin.begin() as connection:
            connection.execute(text(f"DROP SCHEMA {schema} CASCADE"))
        admin.dispose()


def test_revision_056_verifies_and_preserves_a_legacy_gallery(
    legacy_database: tuple[Engine, Path, Config],
) -> None:
    engine, root, config = legacy_database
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
            connection.scalar(text("SELECT version_num FROM alembic_version")) == "055_unified_tags"
        )
        connection.execute(
            text("UPDATE hike_photos SET original_type='image/png' WHERE id=:id"), {"id": photo}
        )
    command.upgrade(config, "056_unified_photo_storage")
    with engine.connect() as connection:
        actual = connection.execute(
            text("SELECT id, hike_id, digest, thumbnail_sha256, fullscreen_sha256 FROM hike_photos")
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


def _historical_webp(content: bytes, bound: int) -> tuple[bytes, tuple[int, int]]:
    """Independent reference from revision 056's original encoder at 35ec735a."""
    with Image.open(BytesIO(content)) as original, ImageOps.exif_transpose(original) as image:
        image.thumbnail((bound, bound), Image.Resampling.LANCZOS)
        with image.convert("RGB") as variant:
            variant.info.clear()
            buffer = BytesIO()
            variant.save(buffer, "WEBP", quality=82, method=6, lossless=False)
            return buffer.getvalue(), variant.size


def test_revision_056_preserves_cover_and_recovers_legacy_gallery_bytes(
    legacy_database: tuple[Engine, Path, Config], monkeypatch: pytest.MonkeyPatch
) -> None:
    engine, root, config = legacy_database
    hike = uuid4()
    assets = {}
    output = BytesIO()
    # A repeating gradient makes the historical one-resize and modern two-resize bytes distinct.
    pixels = bytes(range(256)) * (33_000 * 32 // 256)
    with Image.frombytes("L", (33_000, 32), pixels) as source:
        exif = source.getexif()
        exif[274] = 6
        source.save(output, "PNG", exif=exif)
    assets["original"] = output.getvalue()
    for i, kind in enumerate(("full", "card", "mobile", "desktop", "wide"), start=1):
        output = BytesIO()
        with Image.new("RGB", (i * 10, i), (i, 42, 97)) as image:
            image.save(output, "AVIF" if kind == "wide" else "WEBP")
        assets[kind] = output.getvalue()
    digests = {kind: hashlib.sha256(data).hexdigest() for kind, data in assets.items()}
    with pytest.raises(ImageTooLarge, match="32,768 pixels on each side"):
        process_photo(assets["original"])
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO hikes (id,status) VALUES (:id,'planned')"), {"id": hike})
        conn.execute(
            text(
                "INSERT INTO hike_cover_images (hike_id,content_type,content,sha256) VALUES (:id,'image/webp',:data,:digest)"
            ),
            {"id": hike, "data": assets["full"], "digest": digests["full"]},
        )
        for kind in assets.keys() - {"full"}:
            conn.execute(
                text(
                    "INSERT INTO hike_cover_assets (hike_id,kind,content,sha256) VALUES (:id,:kind,:data,:digest)"
                ),
                {"id": hike, "kind": kind, "data": assets[kind], "digest": digests[kind]},
            )
    command.upgrade(config, "056_unified_photo_storage")
    photo = uuid5(NAMESPACE_URL, f"knut-vandrar:legacy-cover:{hike}:{digests['original']}")
    thumb, _ = _historical_webp(assets["original"], 640)
    full, size = _historical_webp(assets["original"], 2560)
    with engine.connect() as conn:
        assert tuple(
            conn.execute(text("SELECT hike_id,photo_id,content_type,sha256 FROM hike_covers")).one()
        ) == (hike, photo, "image/webp", digests["full"])
        existing = {
            kind: digest
            for kind, digest in conn.execute(text("SELECT kind,sha256 FROM hike_cover_derivatives"))
        }
        assert existing == {kind: digests[kind] for kind in ("card", "mobile", "desktop", "wide")}
        assert tuple(
            conn.execute(
                text(
                    "SELECT id,hike_id,original_type,digest,width,height,thumbnail_sha256,fullscreen_sha256 FROM hike_photos"
                )
            ).one()
        ) == (
            photo,
            hike,
            "image/png",
            digests["original"],
            *size,
            hashlib.sha256(thumb).hexdigest(),
            hashlib.sha256(full).hexdigest(),
        )
    for data in (*assets.values(), thumb, full):
        assert media_path(root, file_key(hashlib.sha256(data).hexdigest())).read_bytes() == data

    # Revision 057 adds the responsive rows. Run the same backfill used by the operations endpoint.
    command.upgrade(config, "057_featured_gallery")
    sessions = sessionmaker(engine, autoflush=False)
    monkeypatch.setattr(backfill_gallery, "SessionLocal", sessions)
    original_path = media_path(root, file_key(digests["original"]))
    original_path.write_bytes(b"damaged stored original")
    with pytest.raises(ValueError, match="Original checksum mismatch"):
        backfill_gallery.backfill_photo(root, hike, photo, dry_run=False)
    original_path.write_bytes(assets["original"])
    assert backfill_gallery.backfill_photo(root, hike, photo, dry_run=False) == 2

    with sessions() as db:
        for kind, bound in (("gallery-960", 960), ("gallery-1600", 1600)):
            data, dimensions = _historical_webp(assets["original"], bound)
            row = db.get_one(PhotoDerivative, (photo, kind))
            assert (row.sha256, row.width) == (hashlib.sha256(data).hexdigest(), dimensions[0])
            assert media_path(root, file_key(row.sha256)).read_bytes() == data

    expected, _ = _historical_webp(assets["original"], 960)
    path = media_path(root, file_key(hashlib.sha256(expected).hexdigest()))
    path.unlink()
    assert backfill_gallery.backfill_photo(root, hike, photo, dry_run=False) == 1
    assert path.read_bytes() == expected

    impossible = hashlib.sha256(b"a different archived derivative").hexdigest()
    with sessions.begin() as db:
        db.get_one(PhotoDerivative, (photo, "gallery-960")).sha256 = impossible
    with pytest.raises(ValueError, match="Restore the exact referenced derivative"):
        backfill_gallery.backfill_photo(root, hike, photo, dry_run=False)
    assert not media_path(root, file_key(impossible)).exists()
    with sessions() as db:
        assert db.get_one(PhotoDerivative, (photo, "gallery-960")).sha256 == impossible
