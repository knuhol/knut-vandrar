"""Portable ZIP and internal, prefiltered tar streams over Docker and SSH."""

import stat
from collections.abc import Callable, Iterable, Iterator
from contextlib import AbstractContextManager, contextmanager
from io import BytesIO
from pathlib import Path
from tarfile import TarFile, TarInfo
from typing import IO
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile, ZipInfo

from knut_vandrar_backend.media.manifest import (
    MANIFEST_NAME,
    MAX_MANIFEST_BYTES,
    Manifest,
    MediaFile,
)
from knut_vandrar_backend.media.progress import Meter, ProgressSink
from knut_vandrar_backend.media.storage import hash_stream

OpenMedia = Callable[[MediaFile], AbstractContextManager[IO[bytes]]]


def zip_members(archive: ZipFile) -> dict[str, ZipInfo]:
    entries = archive.infolist()
    by_name = {entry.filename: entry for entry in entries}
    if len(entries) != len(by_name):
        raise ValueError("Duplicate ZIP members")
    for entry in entries:
        mode = stat.S_IFMT(entry.external_attr >> 16)
        if (
            entry.orig_filename != entry.filename
            or entry.is_dir()
            or mode not in {0, stat.S_IFREG}
            or entry.compress_type not in {ZIP_STORED, ZIP_DEFLATED}
            or entry.flag_bits & 1
        ):
            raise ValueError("Unsupported ZIP member")

    return by_name


def write_zip(
    output: IO[bytes], manifest: Manifest, open_media: OpenMedia, send: ProgressSink = None
) -> None:
    meter = Meter(
        "Writing media ZIP",
        send,
        files=len(manifest.files),
        data=sum(item.size for item in manifest.files),
    )
    with ZipFile(output, "w", compression=ZIP_STORED) as archive:
        archive.writestr(MANIFEST_NAME, manifest.encode())
        for item in manifest.files:
            with (
                open_media(item) as source,
                archive.open(item.path, "w", force_zip64=True) as entry,
            ):
                if hash_stream(source, entry, meter.advance) != (item.sha256, item.size):
                    raise ValueError(f"File changed during export: {item.path}")
            meter.advance(files=1)
    meter.finish()


@contextmanager
def read_zip(
    path: Path, send: ProgressSink = None, label: str = "Validating media ZIP"
) -> Iterator[tuple[Manifest, ZipFile]]:
    opening = Meter("Reading media ZIP manifest", send)
    with ZipFile(path) as archive:
        entries = zip_members(archive)
        metadata = entries.pop(MANIFEST_NAME, None)
        if metadata is None or metadata.file_size > MAX_MANIFEST_BYTES:
            raise ValueError("Missing or oversized media manifest")
        manifest = Manifest.decode(archive.read(metadata))
        expected = {item.path: item.size for item in manifest.files}
        if {key: entry.file_size for key, entry in entries.items()} != expected:
            raise ValueError("ZIP members do not match the manifest")
        opening.finish()
        meter = Meter(label, send, files=len(expected), data=sum(expected.values()))
        for item in manifest.files:
            with archive.open(item.path) as source:
                if hash_stream(source, on_bytes=meter.advance) != (item.sha256, item.size):
                    raise ValueError(f"ZIP checksum mismatch: {item.path}")
            meter.advance(files=1)
        meter.finish()
        yield manifest, archive


def write_tar(
    output: IO[bytes],
    manifest: Manifest,
    files: Iterable[MediaFile],
    open_media: OpenMedia,
) -> None:
    raw = manifest.encode()
    with TarFile.open(fileobj=output, mode="w|") as archive:
        metadata = TarInfo(MANIFEST_NAME)
        metadata.size = len(raw)
        archive.addfile(metadata, BytesIO(raw))
        for item in files:
            entry = TarInfo(item.path)
            entry.size = item.size
            entry.mode = 0o600
            with open_media(item) as source:
                archive.addfile(entry, source)
