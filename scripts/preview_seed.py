"""Build the Mac preview seed from the verified production-only backup gateway."""

import ctypes
import hashlib
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from zipfile import BadZipFile

from config import DOCKER_INPUTS, OS_INPUTS, select
from local_storage import local_docker_context

ROOT = Path(__file__).resolve().parents[1]
SEED_SCHEMAS = (
    "beta_001",
    "beta_005_about_copy",
    "beta_006_editorial_access",
    "beta_007_hike_privacy",
    "beta_008_hiking_locality",
    "beta_009_locations",
    "beta_010_polygon",
    "beta_011_location_access",
    "beta_012_gallery_order",
)
MAX_SEED_AGE = 7 * 24 * 60 * 60
POSTGRES_IMAGE = "postgres:19.0-alpine"


def docker(*args, check=True, **kwargs):
    env = select(os.environ, OS_INPUTS | DOCKER_INPUTS)
    local_docker_context(env)

    return subprocess.run(["docker", *args], env=env, check=check, **kwargs)


def clone_media(snapshot, target, pending_dump):
    source = snapshot / "media"
    if sys.platform != "darwin" or source.stat().st_dev != target.parent.stat().st_dev:
        raise ValueError(
            "Preview media requires macOS and a seed and checkout on the same APFS volume."
        )
    # Unlike cp -c, clonefile fails on unsupported storage without copying the bytes.
    clonefile = ctypes.CDLL(None, use_errno=True).clonefile
    clonefile.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_int]
    with tempfile.TemporaryDirectory(dir=target.parent) as directory:
        clone = Path(directory) / "media"
        if clonefile(os.fsencode(source), os.fsencode(clone), 0):
            raise ValueError(f"APFS media clone failed: {os.strerror(ctypes.get_errno())}.")
        # A failed restore can retry with the exact database that accompanied this media.
        shutil.copyfile(snapshot / "database.dump", clone / pending_dump)
        clone.rename(target)


def acquire_archives(directory):
    for script, archive, *options in (
        ("db-dump.sh", "database.zip"),
        ("media-export.sh", "media.zip", "--snapshot", str(directory / "database.zip")),
    ):
        print(
            f"Downloading and verifying the production {archive} via the backup gateway.",
            flush=True,
        )
        result = subprocess.run(
            [
                str(ROOT / "scripts" / script),
                "--from",
                "prod",
                "--ssh",
                "knut-1-vps-codex",
                "--to",
                str(directory / archive),
                *options,
            ],
            stdin=subprocess.DEVNULL,
            # Backup diagnostics can contain production details. Keep them out of terminal logs.
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=False,
        )
        if result.returncode:
            raise ValueError(
                f"Production {archive} acquisition failed. The previous seed was preserved."
            )


def sanitize(raw_dump, seed_dump, schema):
    if schema not in SEED_SCHEMAS:
        raise ValueError(
            "Unsupported production schema for preview sanitization. "
            f"Supported revisions: {', '.join(SEED_SCHEMAS)}."
        )
    container = "kv-preview-sanitize-" + secrets.token_hex(8)
    started = False

    def pg(*args, **kwargs):
        # PostgreSQL errors can contain original row data. This scratch server has no log driver.
        return docker("exec", "-i", container, *args, stderr=subprocess.DEVNULL, **kwargs)

    try:
        docker(
            "run",
            "--detach",
            "--name",
            container,
            "--network",
            "none",
            "--log-driver",
            "none",
            "--tmpfs",
            "/var/lib/postgresql:rw",
            "--env",
            "POSTGRES_HOST_AUTH_METHOD=trust",
            POSTGRES_IMAGE,
            "postgres",
            "-c",
            "listen_addresses=",
            stdout=subprocess.DEVNULL,
        )
        started = True
        # The image's initialization server is socket-only too. Wait for the final postgres PID.
        pg(
            "sh",
            "-ec",
            """
            for attempt in $(seq 1 60); do
                if [ "$(cat /proc/1/comm)" = postgres ] && pg_isready -q -U postgres; then
                    exit 0
                fi
                sleep 1
            done
            exit 1
        """,
            stdout=subprocess.DEVNULL,
        )
        with raw_dump.open("rb") as source:
            pg(
                "pg_restore",
                "--single-transaction",
                "--no-owner",
                "--no-privileges",
                "-U",
                "postgres",
                "-d",
                "postgres",
                stdin=source,
                stdout=subprocess.DEVNULL,
            )
        with (ROOT / "scripts/preview-sanitize.sql").open("rb") as source:
            pg(
                "psql",
                "-X",
                "-U",
                "postgres",
                "-d",
                "postgres",
                "-v",
                "ON_ERROR_STOP=1",
                "-c",
                f"SET kv.preview_schema TO '{schema}'",
                "-f",
                "-",
                stdin=source,
                stdout=subprocess.DEVNULL,
            )
        with seed_dump.open("wb") as target:
            pg(
                "pg_dump",
                "-Fc",
                "--no-owner",
                "--no-privileges",
                "-U",
                "postgres",
                stdout=target,
            )
        with seed_dump.open("rb") as source:
            pg("pg_restore", "--list", stdin=source, stdout=subprocess.DEVNULL)
    except subprocess.CalledProcessError:
        raise ValueError(
            "The isolated PostgreSQL sanitization failed. The previous seed was preserved."
        ) from None
    finally:
        docker(
            "rm",
            "--force",
            container,
            check=started,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )


def build_seed(archives, destination):
    """Reuse the backup clients' verification and extract only manifest-listed files."""
    sys.path.insert(0, str(ROOT / "backend/src"))
    from knut_vandrar_backend.media.archives import read_zip
    from knut_vandrar_backend.media.database_backup import (
        read_database_zip,
        verify_dump,
    )

    raw = archives / "database.dump"
    try:
        with (
            read_database_zip(archives / "database.zip") as (backup, archive),
            raw.open("wb") as stream,
        ):
            verify_dump(archive, backup, output=stream)
    except (ValueError, BadZipFile):
        raise ValueError("The production database archive failed verification.") from None
    print("Sanitizing the database in disposable local PostgreSQL.", flush=True)
    sanitize(raw, destination / "database.dump", backup.manifest.schema)
    raw.unlink()
    print("Checking the matched media inventory and extracting verified files.", flush=True)
    media = destination / "media"
    (media / "tracks").mkdir(parents=True)
    try:
        with read_zip(archives / "media.zip") as (manifest, archive):
            if manifest != backup.manifest:
                raise ValueError("Mismatched media manifest.")
            for item in manifest.files:
                path = media / item.path
                path.parent.mkdir(parents=True, exist_ok=True)
                with archive.open(item.path) as source, path.open("xb") as target:
                    shutil.copyfileobj(source, target, length=1024 * 1024)
    except (ValueError, BadZipFile):
        raise ValueError(
            "The media archive failed verification against the database backup."
        ) from None


def seed(workspace, *, refresh=False):
    """Publish a complete pair atomically. The caller holds the workspace lock."""
    current = workspace / ".seed-pg19"
    previous = None
    if current.is_symlink():
        previous = current.resolve()
        if previous.parent != workspace or not previous.name.startswith(".seed-"):
            raise ValueError(
                "The preview seed pointer must refer to a seed in the private workspace."
            )
    elif current.exists():
        raise ValueError("The preview seed pointer path is occupied. Existing data was preserved.")
    sanitizer = hashlib.sha256((ROOT / "scripts/preview-sanitize.sql").read_bytes()).hexdigest()
    if (
        previous
        and (previous / "sanitizer.sha256").is_file()
        and (previous / "sanitizer.sha256").read_text() == sanitizer
        and not refresh
        and (previous / "database.dump").is_file()
        and (previous / "media").is_dir()
        and time.time() - previous.stat().st_mtime < MAX_SEED_AGE
    ):
        return previous

    candidate = Path(tempfile.mkdtemp(prefix=".seed-", dir=workspace))
    try:
        with tempfile.TemporaryDirectory(prefix=".archives-", dir=workspace) as directory:
            archives = Path(directory)
            acquire_archives(archives)
            build_seed(archives, candidate)
        (candidate / "sanitizer.sha256").write_text(sanitizer)
        link = candidate / ".publish"
        link.symlink_to(candidate.name)
        os.replace(link, current)
    except BaseException:
        if current.resolve() != candidate:
            shutil.rmtree(candidate)
        raise
    if previous and previous.exists():
        shutil.rmtree(previous)
    print("Verified preview seed refreshed.", flush=True)

    return candidate
