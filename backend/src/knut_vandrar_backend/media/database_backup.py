"""Self-contained PostgreSQL backups with a verified, matched media manifest."""

import hashlib
import json
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import IO
from zipfile import ZIP_STORED, ZipFile

from knut_vandrar_backend.media.archives import zip_members
from knut_vandrar_backend.media.manifest import (
    MANIFEST_NAME,
    MAX_MANIFEST_BYTES,
    Manifest,
    unique_object,
)
from knut_vandrar_backend.media.progress import Meter, ProgressSink
from knut_vandrar_backend.media.storage import DIGEST, hash_stream

DUMP_NAME = "database.dump"
BACKUP_NAME = "backup.json"
BACKUP_FORMAT = "knut-vandrar-database"
BACKUP_VERSION = 2
ENVIRONMENTS = ("local", "dev", "prod")
BACKUP_FIELDS = {"format", "version", "dump_size", "dump_sha256", "manifest_sha256"}


@dataclass(frozen=True)
class DatabaseBackup:
    manifest: Manifest
    dump_size: int
    dump_sha256: str
    source_environment: str | None


def write_database_zip(
    target: IO[bytes],
    dump: IO[bytes],
    manifest: Manifest,
    dump_size: int,
    send: ProgressSink = None,
    *,
    source_environment: str,
) -> None:
    if source_environment not in ENVIRONMENTS:
        raise ValueError("Invalid database backup source environment")

    meter = Meter("Writing database ZIP", send, files=1, data=dump_size)
    raw = manifest.encode()
    # PostgreSQL's custom dump already compresses the database payload.
    with ZipFile(target, "w", compression=ZIP_STORED) as archive:
        with archive.open(DUMP_NAME, "w", force_zip64=True) as entry:
            checksum, size = hash_stream(dump, entry, meter.advance)
        if not size or size != dump_size:
            raise ValueError("Database dump is empty or changed during backup")

        archive.writestr(MANIFEST_NAME, raw)
        archive.writestr(
            BACKUP_NAME,
            json.dumps(
                {
                    "format": BACKUP_FORMAT,
                    "version": BACKUP_VERSION,
                    "dump_size": size,
                    "dump_sha256": checksum,
                    "manifest_sha256": hashlib.sha256(raw).hexdigest(),
                    "source_environment": source_environment,
                },
                sort_keys=True,
            ),
        )
        meter.advance(files=1)

    meter.finish()


@contextmanager
def read_database_zip(path: Path) -> Iterator[tuple[DatabaseBackup, ZipFile]]:
    with ZipFile(path) as archive:
        entries = zip_members(archive)
        if entries.keys() != {BACKUP_NAME, DUMP_NAME, MANIFEST_NAME}:
            raise ValueError(
                "Database ZIP must contain a dump, a media manifest and backup metadata"
            )
        if entries[BACKUP_NAME].file_size > 64 * 1024:
            raise ValueError("Database backup metadata exceeds its size limit")
        if entries[MANIFEST_NAME].file_size > MAX_MANIFEST_BYTES:
            raise ValueError("Database media manifest exceeds its size limit")

        metadata = json.loads(archive.read(BACKUP_NAME), object_pairs_hook=unique_object)
        if not isinstance(metadata, dict) or type(metadata.get("version")) is not int:
            raise ValueError("Unsupported database backup format")
        source_environment = None
        version = metadata["version"]
        if version == BACKUP_VERSION and metadata.keys() == BACKUP_FIELDS | {"source_environment"}:
            source_environment = metadata["source_environment"]
            if source_environment not in ENVIRONMENTS:
                raise ValueError("Invalid database backup source environment")
        elif version != 1 or metadata.keys() != BACKUP_FIELDS:
            raise ValueError("Unsupported database backup format")
        if metadata["format"] != BACKUP_FORMAT:
            raise ValueError("Unsupported database backup format")

        size = metadata["dump_size"]
        checksum = metadata["dump_sha256"]
        if type(size) is not int or size <= 0 or entries[DUMP_NAME].file_size != size:
            raise ValueError("Database dump size differs from backup metadata")
        if not isinstance(checksum, str) or not DIGEST.fullmatch(checksum):
            raise ValueError("Invalid database dump checksum")

        raw = archive.read(MANIFEST_NAME)
        if hashlib.sha256(raw).hexdigest() != metadata["manifest_sha256"]:
            raise ValueError("Media manifest checksum mismatch")

        yield DatabaseBackup(Manifest.decode(raw), size, checksum, source_environment), archive


def verify_dump(
    archive: ZipFile,
    backup: DatabaseBackup,
    send: ProgressSink = None,
    *,
    output: IO[bytes] | None = None,
) -> None:
    if output:
        label = "Extracting and verifying database dump"
    else:
        label = "Verifying database ZIP"

    meter = Meter(label, send, files=1, data=backup.dump_size)
    with archive.open(DUMP_NAME) as source:
        if hash_stream(source, output, meter.advance) != (backup.dump_sha256, backup.dump_size):
            raise ValueError("Database dump checksum mismatch")

    meter.advance(files=1)
    meter.finish()


def snapshot_manifest(path: Path) -> Manifest:
    with read_database_zip(path) as (backup, _):
        return backup.manifest
