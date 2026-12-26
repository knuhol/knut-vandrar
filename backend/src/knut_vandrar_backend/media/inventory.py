"""The database's required media and the physical volume's integrity state."""

import os
import re
from collections.abc import Iterable
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Any

from sqlalchemy import Connection, text

from knut_vandrar_backend.database.revision import require_current_schema
from knut_vandrar_backend.media.manifest import MAX_MANIFEST_BYTES, Manifest, MediaFile
from knut_vandrar_backend.media.progress import Meter, ProgressSink
from knut_vandrar_backend.media.storage import (
    MEDIA_SUFFIXES,
    STAGING,
    durable_directory,
    file_digest,
    file_key,
    key_digest,
    media_path,
    sync_directory,
)

PINS = ".media-pins"
UUID_DIRECTORY = r"[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}"
LEGACY_KEY = re.compile(
    rf"(?:photos/{UUID_DIRECTORY}/(?:versions/[0-9a-f]{{64}}/)?(?:original|thumbnail|fullscreen)"
    rf"|\.track-drafts/{UUID_DIRECTORY}/tracks/[0-9a-f]{{2}}/[0-9a-f]{{64}}\.gpx)"
)


def media_references(db: Connection) -> tuple[str, set[str]]:
    schema = require_current_schema(db)
    # A missing standard digest makes the protected set unknowable. Never plan cleanup.
    if db.scalar(
        text("""
        SELECT EXISTS (
            SELECT FROM hike_photos AS p
            LEFT JOIN hike_photo_derivatives AS d
                ON d.photo_id = p.id AND d.kind IN ('thumbnail', 'fullscreen')
            GROUP BY p.id HAVING count(d.kind) <> 2
            UNION ALL
            SELECT FROM location_photos AS p
            LEFT JOIN location_photo_derivatives AS d
                ON d.photo_id = p.id AND d.kind IN ('thumbnail','fullscreen')
            WHERE p.source_id IS NULL
            GROUP BY p.id HAVING count(d.kind) <> 2
            UNION ALL
            SELECT FROM location_covers AS c
            LEFT JOIN location_cover_derivatives AS d
                ON d.location_id = c.location_id AND d.kind IN ('card','mobile','desktop','wide')
            GROUP BY c.location_id HAVING count(d.kind) <> 4
        )
    """)
    ):
        raise ValueError("Incomplete standard photo derivative metadata")

    images = db.scalars(
        text("""
        SELECT digest FROM hike_photos
        UNION SELECT sha256 FROM hike_photo_derivatives
        UNION SELECT sha256 FROM hike_covers
        UNION SELECT sha256 FROM hike_cover_derivatives
        UNION SELECT digest FROM location_photos WHERE source_id IS NULL
        UNION SELECT sha256 FROM location_photo_derivatives
        UNION SELECT sha256 FROM location_covers
        UNION SELECT sha256 FROM location_cover_derivatives
    """)
    )
    routes = db.scalars(
        text("""
        SELECT digest FROM track_routes
        UNION SELECT digest FROM hike_recorded_files
    """)
    )
    keys = {file_key(digest) for digest in images}
    keys.update(file_key(digest, kind="tracks") for digest in routes)
    keys.update(
        file_key(digest, kind="mapshare")
        for digest in db.scalars(text("SELECT DISTINCT digest FROM hike_mapshare_files"))
    )
    keys.update(
        file_key(digest, kind="legacy-evidence")
        for digest in db.scalars(text("SELECT DISTINCT digest FROM hike_normalized_evidence"))
    )

    return schema, keys


def check_references(
    root: Path,
    keys: Iterable[str],
    sizes: dict[str, int] | None = None,
    send: ProgressSink = None,
    label: str = "Checking media checksums",
) -> tuple[list[MediaFile], list[str], list[str]]:
    ordered = sorted(keys)
    if not ordered:
        return [], [], []

    meter = Meter(label, send, files=len(ordered))
    valid: list[MediaFile] = []
    missing: list[str] = []
    corrupt: list[str] = []
    readable: list[tuple[str, Path, int]] = []
    for key in ordered:
        try:
            path = media_path(root, key)
            size = path.stat().st_size
            if sizes is not None and size != sizes[key]:
                corrupt.append(key)
            else:
                readable.append((key, path, size))
                continue
        except FileNotFoundError:
            missing.append(key)
        except (OSError, ValueError):
            corrupt.append(key)

        meter.advance(files=1)

    meter.total_data = sum(item[2] for item in readable)
    meter.emit("sample")

    progress = None
    if send:
        progress = meter.advance

    for key, path, size in readable:
        try:
            expected = key_digest(key)
            if file_digest(path, progress) != expected:
                corrupt.append(key)
            else:
                valid.append(MediaFile(key, size, expected))
        except FileNotFoundError:
            missing.append(key)
        except (OSError, ValueError):
            corrupt.append(key)

        meter.advance(files=1)

    meter.finish()

    return valid, sorted(missing), sorted(corrupt)


def inspect_manifest(
    root: Path,
    manifest: Manifest,
    send: ProgressSink = None,
    label: str = "Checking media checksums",
) -> dict[str, list[str]]:
    sizes = {item.path: item.size for item in manifest.files}
    valid, missing, corrupt = check_references(root, sizes, sizes, send, label)

    return {"valid": [item.path for item in valid], "missing": missing, "corrupt": corrupt}


def pin_inventory(root: Path, kind: str, manifest: Manifest) -> str:
    name = f"{kind}-{manifest.inventory_id}"
    pins = root / PINS
    durable_directory(root, pins)
    with NamedTemporaryFile(dir=pins, prefix=".pin-", delete=False) as target:
        path = Path(target.name)
        try:
            target.write(manifest.encode())
            target.flush()
            os.fsync(target.fileno())
            os.replace(path, pins / (name + ".json"))
            sync_directory(pins)
        finally:
            path.unlink(missing_ok=True)

    return name


def pins_in(root: Path) -> dict[str, Manifest]:
    directory = root / PINS
    if directory.is_symlink():
        raise ValueError("Unsafe media protection directory")

    pins = {}
    for path in directory.glob("*.json"):
        if path.is_symlink():
            raise ValueError("Unsafe media protection file")

        with path.open("rb") as source:
            manifest = Manifest.decode(source.read(MAX_MANIFEST_BYTES + 1))
        if path.stem not in {
            kind + "-" + manifest.inventory_id for kind in ("incoming", "backup", "rollback")
        }:
            raise ValueError("Invalid media protection file")

        pins[path.stem] = manifest

    return pins


def cleanup_plan(
    root: Path,
    keys: set[str],
    release: set[str],
    *,
    retire_legacy: bool = False,
    send: ProgressSink = None,
) -> dict[str, Any]:
    pins = pins_in(root)
    if release - pins.keys():
        raise ValueError(f"Unknown protection: {', '.join(sorted(release - pins.keys()))}")

    protected = {
        item.path
        for name, manifest in pins.items()
        if name not in release
        for item in manifest.files
    }
    valid, missing, corrupt = check_references(
        root, keys, send=send, label="Checking referenced media"
    )

    unreferenced = protected - keys
    protection_progress = None
    if unreferenced:
        protection_progress = send

    incoming, waiting, damaged = check_references(
        root,
        unreferenced,
        send=protection_progress,
        label="Checking protected media",
    )
    scan = Meter("Scanning for reclaimable files", send)
    obsolete: dict[str, int] = {}
    incomplete: dict[str, int] = {}
    for kind in MEDIA_SUFFIXES:
        directory = root / kind
        if directory.is_symlink():
            raise ValueError(f"Unsafe media directory: {kind}")

        for path in directory.glob("*/*"):
            scan.advance(files=1)
            key = path.relative_to(root).as_posix()
            if path.is_symlink() or path.parent.is_symlink() or not path.is_file():
                continue
            if path.parent.name == STAGING and path.name.startswith("file-"):
                incomplete[key] = path.stat().st_size
                continue
            if key not in keys and key not in protected:
                try:
                    key_digest(key)
                except ValueError:
                    continue

                obsolete[key] = path.stat().st_size

    legacy: dict[str, int] = {}
    for folder in ("photos", ".track-drafts"):
        parent = root / folder
        if parent.is_symlink():
            raise ValueError(f"Unsafe legacy directory: {folder}")

        for current_directory, _, filenames in os.walk(parent, followlinks=False):
            for name in filenames:
                path = Path(current_directory) / name
                scan.advance(files=1)
                key = path.relative_to(root).as_posix()
                if LEGACY_KEY.fullmatch(key) and not path.is_symlink() and path.is_file():
                    legacy[key] = path.stat().st_size
    if retire_legacy:
        obsolete.update(legacy)
        retained = 0
    else:
        retained = len(legacy)

    scan.finish()

    return {
        "valid": len(valid),
        "incoming": len(incoming),
        "pending_missing": len(waiting),
        "pending_corrupt": len(damaged),
        "missing": missing,
        "corrupt": corrupt,
        "obsolete": obsolete,
        "incomplete": incomplete,
        "protections": sorted(pins),
        "legacy_retained": retained,
    }
