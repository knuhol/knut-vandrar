#!/usr/bin/env python3
"""Reject operational backups in the Git index or in newly reachable commits."""

import argparse
import gzip
import json
import re
import subprocess
import sys
import tarfile
import tempfile
import zipfile
from pathlib import PurePosixPath
from typing import IO
from zlib import error as ZlibError

BLOCK = 1024 * 1024
MAX_MANIFEST = 64 * BLOCK
DUMP_HEADER = b"-- PostgreSQL database dump"


def git(*args: str) -> bytes:
    return subprocess.check_output(["git", *args])


def temporary_path(path: str) -> bool:
    parts = PurePosixPath(path).parts
    return parts[-1].startswith(".backup-") or bool({".media-pins", ".media-staging"} & set(parts))


def tracked_blobs(base: str | None) -> tuple[dict[bytes, str], set[str]]:
    blobs = {}
    temporary_files = set()
    for entry in git("ls-files", "--full-name", "--stage", "-z", "--", ":/").split(b"\0"):
        if entry:
            metadata, path = entry.split(b"\t", 1)
            mode, oid, _ = metadata.split()
            if mode.startswith(b"100"):
                name = path.decode(errors="backslashreplace")
                blobs[oid] = name
                if temporary_path(name):
                    temporary_files.add(name)
    if base:
        revision = (
            git("rev-parse", "--verify", "--end-of-options", base + "^{commit}").strip().decode()
        )
        for entry in git("rev-list", "--objects", "HEAD", "^" + revision).splitlines():
            oid, _, path = entry.partition(b" ")
            if path:
                name = path.decode(errors="backslashreplace")
                blobs.setdefault(oid, name)
                if temporary_path(name):
                    temporary_files.add(name)
    return blobs, temporary_files


def metadata_kind(raw: bytes) -> str | None:
    try:
        data = json.loads(raw)
    except (ValueError, RecursionError):
        return None
    if not isinstance(data, dict):
        return None
    if data.get("format") in ("knut-vandrar-database", "knut-vandrar-media"):
        return "operational backup metadata"
    if (
        {"dump_sha256", "media"} <= data.keys()
        and isinstance(data["dump_sha256"], str)
        and re.fullmatch(r"[a-f0-9]{64}", data["dump_sha256"])
        and isinstance(data["media"], dict)
        and media_manifest(data["media"])
    ):
        return "database companion manifest"
    if media_manifest(data):
        return "operational media manifest"
    return None


def media_manifest(data: dict[str, object]) -> bool:
    return (
        {"application", "created_at", "files", "schema", "version"} <= data.keys()
        and isinstance(data["schema"], str)
        and isinstance(data["application"], str)
        and isinstance(data["files"], list)
    )


def dump_header(prefix: bytes) -> bool:
    return prefix.startswith(b"PGDMP") or DUMP_HEADER in prefix.splitlines()


def archive_kind(source: tempfile.SpooledTemporaryFile[bytes], prefix: bytes) -> str | None:
    try:
        if prefix.startswith(b"PK\x03\x04"):
            with zipfile.ZipFile(source) as archive:
                names = set(archive.namelist())
                if {"database.dump", "backup.json", "manifest.json"} <= names:
                    return "database backup ZIP"
                if "manifest.json" in names:
                    entry = archive.getinfo("manifest.json")
                    if entry.file_size <= MAX_MANIFEST and metadata_kind(archive.read(entry)):
                        return "operational media ZIP"
        else:
            if prefix.startswith(b"\x1f\x8b"):
                with gzip.GzipFile(fileobj=source, mode="rb") as wrapped:
                    if dump_header(wrapped.read(512)):
                        return "compressed PostgreSQL dump"
                source.seek(0)
            with tarfile.open(fileobj=source, mode="r|*") as archive:
                first = archive.next()
                if first is None or not first.isfile():
                    return None
                if first.name in ("toc.dat", "manifest.json") and first.size <= MAX_MANIFEST:
                    member = archive.extractfile(first)
                    if member:
                        with member:
                            if first.name == "toc.dat" and dump_header(member.read(512)):
                                return "PostgreSQL dump TAR"
                            if first.name == "manifest.json" and metadata_kind(member.read()):
                                return "operational media TAR"
    except (OSError, EOFError, RuntimeError, tarfile.TarError, zipfile.BadZipFile, ZlibError):
        # Ordinary or malformed archives without a recognized backup signature are outside this check.
        return None
    return None


def scan_blob(source: IO[bytes], size: int) -> str | None:
    prefix = source.read(min(512, size))
    remaining = size - len(prefix)
    kind = None
    if dump_header(prefix):
        kind = "PostgreSQL dump"
    elif prefix.lstrip().startswith(b"{") and size <= MAX_MANIFEST:
        kind = metadata_kind(prefix + source.read(remaining))
        remaining = 0
    elif prefix.startswith((b"PK\x03\x04", b"\x1f\x8b")) or prefix[257:262] == b"ustar":
        with tempfile.SpooledTemporaryFile(max_size=BLOCK) as archive:
            archive.write(prefix)
            while remaining:
                chunk = source.read(min(remaining, BLOCK))
                if not chunk:
                    raise EOFError("Incomplete Git object stream")
                archive.write(chunk)
                remaining -= len(chunk)
            archive.seek(0)
            kind = archive_kind(archive, prefix)
    while remaining:
        chunk = source.read(min(remaining, BLOCK))
        if not chunk:
            raise EOFError("Incomplete Git object stream")
        remaining -= len(chunk)
    return kind


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", help="Also scan Git objects introduced since this commit")
    options = parser.parse_args()
    blobs, temporary_files = tracked_blobs(options.base)
    for path in sorted(temporary_files):
        print(f"operational backup temporary file or protection: {path!r}", file=sys.stderr)
    found = bool(temporary_files)
    with subprocess.Popen(
        ["git", "cat-file", "--batch"], stdin=subprocess.PIPE, stdout=subprocess.PIPE
    ) as reader:
        assert reader.stdin is not None and reader.stdout is not None
        for oid, path in blobs.items():
            reader.stdin.write(oid + b"\n")
            reader.stdin.flush()
            _, object_type, length = reader.stdout.readline().split()
            kind = scan_blob(reader.stdout, int(length)) if object_type == b"blob" else None
            if object_type != b"blob":
                reader.stdout.read(int(length))
            if reader.stdout.read(1) != b"\n":
                raise EOFError("Incomplete Git object stream")
            if kind:
                print(f"{kind}: {path!r}", file=sys.stderr)
                found = True
        reader.stdin.close()
        if reader.wait():
            return 1
    if found:
        print("Keep operational backups outside version control.", file=sys.stderr)
    return int(found)


if __name__ == "__main__":
    sys.exit(main())
