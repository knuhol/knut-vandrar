"""Private, immutable media files shared by the application and operations tools."""

import fcntl
import hashlib
import os
import re
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from stat import S_ISREG
from tempfile import NamedTemporaryFile
from typing import IO, Literal

from knut_vandrar_backend.media.progress import BLOCK_SIZE

DIGEST = re.compile(r"[0-9a-f]{64}")
STAGING = ".media-staging"
PHOTO_FILES = ("original", "thumbnail", "fullscreen")


MediaKind = Literal["images", "tracks", "mapshare", "legacy-evidence"]
MEDIA_SUFFIXES: dict[MediaKind, str] = {
    "images": "",
    "tracks": ".gpx",
    "mapshare": ".kml",
    "legacy-evidence": ".jsonl",
}


def file_key(digest: str, *, kind: MediaKind = "images") -> str:
    if DIGEST.fullmatch(digest) is None:
        raise ValueError("Invalid media checksum")

    return f"{kind}/{digest[:2]}/{digest}{MEDIA_SUFFIXES[kind]}"


def key_digest(key: str) -> str:
    parts = key.split("/")
    if len(parts) != 3 or parts[0] not in MEDIA_SUFFIXES:
        raise ValueError("Invalid media path")

    kind = parts[0]
    digest = parts[2].removesuffix(MEDIA_SUFFIXES[kind])
    if key != file_key(digest, kind=kind):
        raise ValueError("Invalid media path")

    return digest


def media_path(root: Path, key: str) -> Path:
    key_digest(key)
    path = root
    for part in key.split("/"):
        path = path / part
        if path.is_symlink():
            raise ValueError(f"Symbolic link in media path: {key}")

    return path


def hash_stream(
    source: IO[bytes],
    target: IO[bytes] | None = None,
    on_bytes: Callable[[int], None] | None = None,
) -> tuple[str, int]:
    checksum = hashlib.sha256()
    size = 0
    while block := source.read(BLOCK_SIZE):
        if target is not None:
            target.write(block)

        checksum.update(block)
        size += len(block)
        if on_bytes is not None:
            on_bytes(len(block))

    return checksum.hexdigest(), size


def file_digest(path: Path, on_bytes: Callable[[int], None] | None = None) -> str:
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as source:
        if not S_ISREG(os.fstat(source.fileno()).st_mode):
            raise ValueError(f"Media path is not a regular file: {path}")
        if on_bytes is None:
            return hashlib.file_digest(source, "sha256").hexdigest()

        return hash_stream(source, on_bytes=on_bytes)[0]


def sync_directory(path: Path) -> None:
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def durable_directory(root: Path, directory: Path) -> None:
    for part in directory.relative_to(root).parts:
        parent = root
        root = root / part
        root.mkdir(exist_ok=True, mode=0o700)
        if root.is_symlink() or not root.is_dir():
            raise ValueError("Unsafe media directory")

        sync_directory(parent)


@contextmanager
def volume_lock(root: Path, *, exclusive: bool = False) -> Iterator[None]:
    fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        mode = fcntl.LOCK_SH
        if exclusive:
            mode = fcntl.LOCK_EX

        fcntl.flock(fd, mode)
        yield
    finally:
        os.close(fd)


def publish_file(
    root: Path,
    key: str,
    source: IO[bytes],
    size: int,
    *,
    on_bytes: Callable[[int], None] | None = None,
) -> None:
    """Verify streamed bytes before a same-volume atomic publication."""
    expected = key_digest(key)
    target = media_path(root, key)
    if target.is_file() and target.stat().st_size == size and file_digest(target) == expected:
        if on_bytes is not None and hash_stream(source, on_bytes=on_bytes) != (expected, size):
            raise ValueError(f"Media size or checksum mismatch: {key}")
        # A concurrent publisher may have linked this object just before syncing its parent.
        sync_directory(target.parent)

        return

    durable_directory(root, target.parent)
    staging = target.parent.parent / STAGING
    durable_directory(root, staging)
    with NamedTemporaryFile(dir=staging, prefix="file-", delete=False) as temporary:
        path = Path(temporary.name)
        try:
            checksum = hashlib.sha256()
            remaining = size
            while remaining and (block := source.read(min(remaining, BLOCK_SIZE))):
                temporary.write(block)
                checksum.update(block)
                remaining -= len(block)
                if on_bytes is not None:
                    on_bytes(len(block))
            if remaining or source.read(1) or checksum.hexdigest() != expected:
                raise ValueError(f"Media size or checksum mismatch: {key}")

            temporary.flush()
            os.fsync(temporary.fileno())
            # Concurrent writers can publish only the exact same content for this key.
            os.replace(path, target)
            sync_directory(target.parent)
        finally:
            path.unlink(missing_ok=True)


def publish_bytes(root: Path, content: bytes, *, kind: MediaKind = "images") -> str:
    from io import BytesIO

    digest = hashlib.sha256(content).hexdigest()
    publish_file(root, file_key(digest, kind=kind), BytesIO(content), len(content))

    return digest
