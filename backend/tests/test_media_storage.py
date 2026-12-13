"""Physical media integrity, immutable versions and staged cutover protection."""

from dataclasses import replace
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from typing import BinaryIO
from zipfile import ZipFile

import pytest

from knut_vandrar_backend.media.archives import read_zip, write_tar, write_zip
from knut_vandrar_backend.media.inventory import cleanup_plan, inspect_manifest, pin_inventory
from knut_vandrar_backend.media.manifest import Manifest, MediaFile
from knut_vandrar_backend.media.storage import file_key, media_path, publish_bytes, publish_file


def inventory(root: Path, contents: list[bytes]) -> Manifest:
    items = []
    for content in contents:
        digest = publish_bytes(root, content)
        items.append(MediaFile(file_key(digest), len(content), digest))

    return Manifest.create(items, "test-revision", "test_schema")


def test_failed_publication_is_retryable_and_versioned(tmp_path: Path) -> None:
    first = b"first GPX version"
    second = b"second GPX version"
    old = publish_bytes(tmp_path, first, kind="tracks")
    checksum = sha256(second).hexdigest()
    key = file_key(checksum, kind="tracks")
    with pytest.raises(ValueError, match="size or checksum"):
        publish_file(tmp_path, key, BytesIO(second[:-1]), len(second))
    assert not media_path(tmp_path, key).exists()
    assert media_path(tmp_path, file_key(old, kind="tracks")).read_bytes() == first

    publish_file(tmp_path, key, BytesIO(second), len(second))
    assert media_path(tmp_path, key).read_bytes() == second
    media_path(tmp_path, key).write_bytes(b"corrupted")
    publish_file(tmp_path, key, BytesIO(second), len(second))
    assert media_path(tmp_path, key).read_bytes() == second
    assert media_path(tmp_path, file_key(old, kind="tracks")).read_bytes() == first


def test_pins_protect_pending_files_until_confirmed_release(tmp_path: Path) -> None:
    manifest = inventory(tmp_path, [b"current", b"incoming", b"missing", b"damaged"])
    keys = [
        file_key(sha256(value).hexdigest())
        for value in (b"current", b"incoming", b"missing", b"damaged")
    ]
    current, incoming, missing, damaged = keys
    media_path(tmp_path, missing).unlink()
    media_path(tmp_path, damaged).write_bytes(b"damaged checksum")
    pin = pin_inventory(tmp_path, "incoming", manifest)
    plan = cleanup_plan(tmp_path, {current, missing, damaged}, set())
    assert plan["valid"] == 1
    assert plan["incoming"] == 1
    assert not plan["obsolete"]
    assert plan["missing"] == [missing]
    assert plan["corrupt"] == [damaged]
    assert cleanup_plan(tmp_path, {current, missing, damaged}, {pin})["obsolete"] == {
        incoming: len(b"incoming")
    }


def test_zip_round_trip_and_archive_validation(tmp_path: Path) -> None:
    manifest = inventory(tmp_path, [b"original", b"thumbnail", b"fullscreen"])
    backup = tmp_path / "media.zip"

    def open_media(item: MediaFile) -> BinaryIO:
        return media_path(tmp_path, item.path).open("rb")

    with backup.open("wb") as target:
        write_zip(target, manifest, open_media)
    with read_zip(backup) as (decoded, archive):
        assert decoded == manifest
        with BytesIO() as partial:
            item = manifest.files[0]
            write_tar(partial, decoded, (item,), lambda member: archive.open(member.path))
            assert partial.getvalue().count(item.path.encode()) == 2

    extra = tmp_path / "unsafe.zip"
    with ZipFile(extra, "w") as archive:
        archive.writestr("manifest.json", manifest.encode())
        for item in manifest.files:
            archive.write(media_path(tmp_path, item.path), item.path)
        archive.writestr("../outside", b"unexpected")
    with pytest.raises(ValueError, match="do not match"), read_zip(extra):
        pytest.fail("Unsafe archive passed validation")

    corrupt = replace(manifest.files[0], size=manifest.files[0].size + 1)
    result = inspect_manifest(tmp_path, replace(manifest, files=(corrupt, *manifest.files[1:])))
    assert result["corrupt"] == [corrupt.path]


def test_volume_rejects_symbolic_links(tmp_path: Path) -> None:
    unsafe = tmp_path / "images"
    unsafe.symlink_to(tmp_path / "elsewhere")
    with pytest.raises(ValueError, match="Symbolic link"):
        publish_bytes(tmp_path, b"photo")
