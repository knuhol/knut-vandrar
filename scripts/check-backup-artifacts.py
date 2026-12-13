"""Reject operational backups and private local data in candidate Git content."""

import argparse
import base64
import binascii
import gzip
import hashlib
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
# Owner-approved local replay fixtures. The exception applies to these exact blobs and paths.
APPROVED_REPLAY_BLOBS = {
    "backend/dev-data/7dc423ea-ea1b-4423-b4d3-afc3cf15eff7/replay.kml": b"77a6a08e6c32e2acba30dbfab031f71a66a78972",
    "backend/dev-data/80a02d64-eecf-4285-8c54-a6e53d3b561f/replay.kml": b"14c1fcaaccf8764e0b62acdd27a2cad284b8aae0",
    "backend/dev-data/8275df26-f78b-45bb-8638-afee0da03c7e/replay.kml": b"3fda7ee5a4f7230dbc46a48aa2ca2065e646d917",
    "backend/dev-data/ccdc51f5-89d8-4eec-bb91-a97cb7813cb6/replay.kml": b"00ea5355535c07aa9a7d348d31dadd5e401c6e01",
}


def git(*args: str) -> bytes:
    return subprocess.check_output(["git", *args])


DEPLOYMENT_FILES = {
    ".env.development": "DOTENV_PUBLIC_KEY_DEVELOPMENT",
    ".env.production": "DOTENV_PUBLIC_KEY_PRODUCTION",
}

# The owner reviews both the public names and the exact visible text in each file.
# See docs/configuration.md before changing this disclosure policy.
PUBLIC_SETTINGS = {
    "POSTGRES_DATABASE",
    "POSTGRES_USER",
    "POSTGRES_PORT",
    "BACKEND_PORT",
    "FRONTEND_PORT",
    "SITE_URL",
    "NEXT_PUBLIC_API_URL",
    "CORS_ORIGINS",
    "INTERNAL_API_URL",
    "ADMIN_ORIGIN",
    "OPENAI_REQUEST_TIMEOUT_SECONDS",
    "MEDIA_REMOTE_CHECKOUTS_DIR",
    "UMAMI_SCRIPT_URL",
    "UMAMI_WEBSITE_ID",
    "GARMIN_MAPSHARE_USERNAME",
    "GARMIN_POLL_SECONDS",
}
APPROVED_PUBLIC_SHA256 = {
    ".env.development": "5c2ea4e13f327318690695e1fc2aa15f4227867b10805fb0fec4f1a47fc4a459",
    ".env.production": "e2811c0320d0427d1838bc56b5686129bda2dcc08a3cb46cba690958aec45fb3",
}


def valid_deployment_blob(path: str, oid: bytes) -> bool:
    """Only these exact files can contain a dotenvx deployment payload."""
    if int(git("cat-file", "-s", oid.decode())) > BLOCK:
        return False
    if git("cat-file", "-t", oid.decode()).strip() != b"blob":
        return False
    content = git("cat-file", "blob", oid.decode())
    if content == b"# Awaiting owner provisioning\n":
        return True
    try:
        lines = content.decode("utf-8").split("\n")
    except UnicodeDecodeError:
        return False

    return fully_encrypted(path, lines) or approved_selective_encryption(path, lines)


def valid_ciphertext(encoded: str, *, allow_empty: bool) -> bool:
    """Check the pinned dotenvx envelope without using a decryption key."""
    try:
        payload = base64.b64decode(encoded, validate=True)
    except (ValueError, binascii.Error):
        return False

    # Uncompressed ephemeral key, nonce and authentication tag precede the ciphertext.
    overhead = 65 + 16 + 16
    if len(payload) < overhead or payload[0] != 4:
        return False
    if len(payload) == overhead and not allow_empty:
        return False

    return base64.b64encode(payload).decode("ascii") == encoded


def approved_selective_encryption(path: str, lines: list[str]) -> bool:
    """Allow secret rotation while pinning every visible byte, including the recipient."""
    recipient = DEPLOYMENT_FILES[path]
    target = path.removeprefix(".env.")
    seen = set()
    public_lines = []

    for line in lines:
        if not line or line.startswith("#"):
            public_lines.append(line)
            continue

        name, separator, value = line.partition("=")
        if not separator or name in seen or name.startswith("DOTENV_PRIVATE_KEY"):
            return False
        seen.add(name)

        if name == recipient:
            public_key = value.removesuffix(f" # -fk {target}.keys")
            if not re.fullmatch(r'"0[23][a-f0-9]{64}"', public_key):
                return False
        elif value.startswith("encrypted:"):
            encoded = value.removeprefix("encrypted:")
            if not valid_ciphertext(encoded, allow_empty=False):
                return False
            public_lines.append(name + "=encrypted:")
            continue
        elif name not in PUBLIC_SETTINGS and line != "DATABASE_URL=":
            return False

        public_lines.append(line)

    if recipient not in seen:
        return False

    visible = "\n".join(public_lines).encode("utf-8")
    return hashlib.sha256(visible).hexdigest() == APPROVED_PUBLIC_SHA256[path]


def fully_encrypted(path: str, lines: list[str]) -> bool:
    """Preserve the original dotenvx format with no readable application settings."""
    keys = set()
    recipient = DEPLOYMENT_FILES[path]
    public_comments = {
        "#/-------------------[DOTENV_PUBLIC_KEY]--------------------/",
        "#/            public-key encryption for .env files          /",
        "#/       [how it works](https://dotenvx.com/encryption)     /",
        "#/----------------------------------------------------------/",
        f"# {path}",
    }
    for line in lines:
        if not line.strip() or line in public_comments:
            continue
        # Admit only the pinned CLI's matching key hint, never a free-form comment.
        if line.startswith(recipient + "="):
            target = path.removeprefix(".env.")
            line = line.removesuffix(f" # -fk {target}.keys")
        item = re.fullmatch(r'([A-Z][A-Z0-9_]*)=("?)([^"\s]+)\2', line)
        if not item:
            return False
        key, _, value = item.groups()
        if key in keys or (key.startswith("DOTENV_") and key != recipient):
            return False
        keys.add(key)
        if key == recipient:
            if not re.fullmatch(r"0[23][a-fA-F0-9]{64}", value):
                return False
        elif value.startswith("encrypted:"):
            if not valid_ciphertext(value.removeprefix("encrypted:"), allow_empty=True):
                return False
        else:
            return False
    return recipient in keys and len(keys) > 1


def private_path_kind(path: str) -> str | None:
    parts = PurePosixPath(path).parts
    name = parts[-1]
    if name.startswith(".backup-") or {".media-pins", ".media-staging"} & set(parts):
        return "operational backup temporary file or protection"
    if parts[:2] in {("backend", ".replay-data"), ("backend", "dev-data")}:
        return "private Garmin replay data"
    if {".media", ".admin", ".preview"} & set(parts):
        return "private local application data"
    if name == ".kv-local-services.json" or name.startswith(".kv-config-"):
        return "private generated service configuration"
    if name == ".env" or name.endswith(".keys") or (
        name.startswith(".env.")
        and path != ".env.example"
    ):
        return "private environment configuration"
    return None


def candidate_files(base: str | None):
    for entry in git("ls-files", "--full-name", "--stage", "-z", "--", ":/").split(b"\0"):
        if entry:
            metadata, path = entry.split(b"\t", 1)
            mode, oid, _ = metadata.split()
            yield mode, oid, path.decode(errors="backslashreplace")
    if not base:
        return
    revision = git("rev-parse", "--verify", "--end-of-options", base + "^{commit}").strip().decode()
    commits = git("rev-list", "HEAD", "^" + revision)
    # Inspect each changed path, even if its blob is also reachable under a different name.
    # Recursive raw diffs have modes and blob IDs for files, and omit directory tree objects.
    raw = subprocess.check_output(
        ["git", "diff-tree", "--stdin", "--root", "-m", "-r", "--raw", "-z",
         "--no-commit-id", "--no-renames", "--diff-filter=ACMT", "--no-abbrev"],
        input=commits,
    )
    if not raw:
        return

    items = iter(raw.rstrip(b"\0").split(b"\0"))
    for metadata, path in zip(items, items, strict=True):
        _, mode, _, oid, _ = metadata.split()
        yield mode, oid, path.decode(errors="backslashreplace")


def tracked_blobs(base: str | None) -> tuple[dict[bytes, str], dict[str, str]]:
    blobs = {}
    private_files = {}
    for mode, oid, name in candidate_files(base):
        if name in DEPLOYMENT_FILES and mode == b"100644" and valid_deployment_blob(name, oid):
            continue
        if mode == b"100644" and APPROVED_REPLAY_BLOBS.get(name) == oid:
            continue
        if kind := private_path_kind(name):
            private_files[name] = kind
        elif mode.startswith(b"100"):
            blobs.setdefault(oid, name)
    return blobs, private_files


def metadata_kind(raw: bytes) -> str | None:
    try:
        data = json.loads(raw)
    except (ValueError, RecursionError):
        return None
    if not isinstance(data, dict):
        return None
    if data.get("format") == "knut-vandrar-offline-transfer" or {
        "dump_sha256", "alpha_commit", "beta_commit", "garmin_key_ref", "dotenvx_key_ref"
    } <= data.keys():
        return "private transfer record"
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


def archive_kind(
    source: tempfile.SpooledTemporaryFile[bytes], prefix: bytes
) -> str | None:
    try:
        if prefix.startswith(b"PK\x03\x04"):
            with zipfile.ZipFile(source) as archive:
                names = set(archive.namelist())
                if {"database.dump", "backup.json", "manifest.json"} <= names:
                    return "database backup ZIP"
                if "manifest.json" in names:
                    entry = archive.getinfo("manifest.json")
                    if entry.file_size <= MAX_MANIFEST and metadata_kind(
                        archive.read(entry)
                    ):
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
                if (
                    first.name in ("toc.dat", "manifest.json")
                    and first.size <= MAX_MANIFEST
                ):
                    member = archive.extractfile(first)
                    if member:
                        with member:
                            if first.name == "toc.dat" and dump_header(
                                member.read(512)
                            ):
                                return "PostgreSQL dump TAR"
                            if first.name == "manifest.json" and metadata_kind(
                                member.read()
                            ):
                                return "operational media TAR"
    except (
        OSError,
        EOFError,
        RuntimeError,
        tarfile.TarError,
        zipfile.BadZipFile,
        ZlibError,
    ):
        # Ordinary or malformed archives without a recognized backup signature are outside this check.
        return None
    return None


def scan_blob(source: IO[bytes], size: int) -> str | None:
    prefix = source.read(min(512, size))
    remaining = size - len(prefix)
    kind = None
    if prefix.lstrip().startswith(b'{"format":"knut-vandrar-offline-transfer",'):
        kind = "private transfer record"
    elif dump_header(prefix):
        kind = "PostgreSQL dump"
    elif b"<kml" in prefix and size <= MAX_MANIFEST:
        document = prefix + source.read(remaining)
        remaining = 0
        if b"Valid GPS Fix" in document and b"Time UTC" in document:
            kind = "Garmin tracking export"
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
    parser.add_argument(
        "--base", help="Also scan Git objects introduced since this commit"
    )
    options = parser.parse_args()
    blobs, private_files = tracked_blobs(options.base)
    for path, kind in sorted(private_files.items()):
        print(f"{kind}: {path!r}", file=sys.stderr)
    found = bool(private_files)
    with subprocess.Popen(
        ["git", "cat-file", "--batch"], stdin=subprocess.PIPE, stdout=subprocess.PIPE
    ) as reader:
        assert reader.stdin is not None and reader.stdout is not None
        for oid, path in blobs.items():
            reader.stdin.write(oid + b"\n")
            reader.stdin.flush()
            _, object_type, length = reader.stdout.readline().split()
            kind = (
                scan_blob(reader.stdout, int(length))
                if object_type == b"blob"
                else None
            )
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
        print(
            "Keep operational backups and private local data outside version control.",
            file=sys.stderr,
        )
    return int(found)


if __name__ == "__main__":
    sys.exit(main())
