"""Read-only evidence inventory for a frozen, matched source or restore."""

import hashlib
import os
import stat
from collections.abc import Callable, Iterable, Iterator
from contextlib import ExitStack, contextmanager
from dataclasses import dataclass, replace
from pathlib import Path, PurePosixPath
from typing import IO

from knut_vandrar_backend.media.inventory import LEGACY_KEY, PINS
from knut_vandrar_backend.media.manifest import MAX_MANIFEST_BYTES, Manifest
from knut_vandrar_backend.media.storage import DIGEST, STAGING, hash_stream, key_digest

EVIDENCE_CLASSES = frozenset(
    {
        "profile-archive",
        "translation-history",
        "original-photo",
        "image-variant",
        "route-gpx",
        "recorded-gpx",
        "original-kml",
        "recovered-kml",
        "normalized-evidence",
        "database-logo",
        "media-protection",
        "staged-or-legacy-files",
        "live-and-replay",
        "editorial-provenance",
        "db-recovery-set",
        "secret-custody",
        "session-preview",
        "external-archives",
    }
)


@dataclass(frozen=True, kw_only=True, repr=False)
class Evidence:
    """One logical edge. Shared bytes may have multiple owners, roles and positions."""

    evidence_class: str
    namespace: str
    owner: str
    role: str
    relative_name: str
    lineage: str
    ordinal: int | None = None
    sha256: str | None = None
    size: int | None = None
    custody_ref: str | None = None
    width: int | None = None
    mtime_ns: int | None = None


def _validate(record: Evidence) -> None:
    if record.evidence_class not in EVIDENCE_CLASSES:
        raise ValueError("Unmapped evidence class")
    if not all((record.namespace, record.owner, record.role, record.lineage, record.relative_name)):
        raise ValueError("Incomplete evidence identity or lineage")

    name = PurePosixPath(record.relative_name)
    if (
        name.is_absolute()
        or not name.parts
        or ".." in name.parts
        or str(name) != record.relative_name
    ):
        raise ValueError("Invalid relative evidence name")
    if record.ordinal is not None and type(record.ordinal) is not int:
        raise ValueError("Invalid evidence ordinal")
    if record.sha256 is not None and not DIGEST.fullmatch(record.sha256):
        raise ValueError("Invalid evidence checksum")
    if record.size is not None and (type(record.size) is not int or record.size < 0):
        raise ValueError("Invalid evidence size")
    if record.mtime_ns is not None and (
        record.namespace != "replay" or type(record.mtime_ns) is not int
    ):
        raise ValueError("Invalid replay modification time")
    if record.width is not None and (
        type(record.width) is not int
        or record.width <= 0
        or record.evidence_class not in {"original-photo", "image-variant"}
    ):
        raise ValueError("Invalid image width in evidence")
    if record.evidence_class == "secret-custody":
        if not record.custody_ref or record.sha256 is not None or record.size is not None:
            raise ValueError("Secret custody requires an opaque reference only")
    elif record.custody_ref is not None:
        raise ValueError("Unexpected secret custody reference")


type Edge = tuple[str, str, str, str, str, bool, int, str]


def _records(records: Iterable[Evidence]) -> dict[Edge, Evidence]:
    result = {}
    for record in records:
        _validate(record)
        if record.evidence_class != "secret-custody" and (
            record.sha256 is None or record.size is None
        ):
            raise ValueError("Completed evidence requires a checksum and measured byte size")
        if record.namespace == "replay" and record.mtime_ns is None:
            raise ValueError("Completed replay evidence requires a modification time")

        edge = (
            record.namespace,
            record.relative_name,
            record.evidence_class,
            record.owner,
            record.role,
            record.ordinal is not None,
            record.ordinal or 0,
            record.lineage,
        )
        if edge in result:
            raise ValueError("Duplicate evidence edge")

        result[edge] = record

    return result


def compare_evidence(expected: Iterable[Evidence], actual: Iterable[Evidence]) -> None:
    """Compare every edge field without including private identities or contents in diagnostics."""
    source = _records(expected)
    target = _records(actual)
    if source != target:
        differences = set(source.values()) ^ set(target.values())
        affected = ", ".join(sorted({entry.evidence_class for entry in differences}))
        raise ValueError(
            f"Evidence mismatch ({affected}): {len(differences)} differing observations"
        )


@dataclass(frozen=True)
class _File:
    digest: str
    size: int
    mtime_ns: int | None


_DIRECTORY = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW


def _stamp(info: os.stat_result) -> tuple[int, int, int, int, int]:
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns


@contextmanager
def directory_at(parent: int | None, name: str) -> Iterator[int]:
    """Pin one path component and reject replacement of the directory while in use."""
    fd = os.open(name, _DIRECTORY, dir_fd=parent)
    try:
        yield fd
        if not os.path.samestat(os.fstat(fd), os.stat(name, dir_fd=parent, follow_symlinks=False)):
            raise ValueError("Evidence directory changed during use")
    finally:
        os.close(fd)


@contextmanager
def directory_chain(root: Path) -> Iterator[list[int]]:
    """Open each component relative to its verified parent, never through a link."""
    absolute = root.absolute()
    if ".." in absolute.parts:
        raise ValueError("Invalid evidence root")

    with ExitStack() as opened:
        chain = [opened.enter_context(directory_at(None, absolute.anchor))]
        for part in absolute.parts[1:]:
            chain.append(opened.enter_context(directory_at(chain[-1], part)))

        yield chain


@contextmanager
def regular_file_at(directory: int, name: str, info: os.stat_result) -> Iterator[IO[bytes]]:
    if not stat.S_ISREG(info.st_mode):
        raise ValueError("Evidence store contains a symbolic link or special file")
    if info.st_nlink != 1:
        raise ValueError("Evidence store contains a hard link")

    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
    with os.fdopen(os.open(name, flags, dir_fd=directory), "rb") as stream:
        opened = os.fstat(stream.fileno())
        if not stat.S_ISREG(opened.st_mode) or _stamp(opened) != _stamp(info):
            raise ValueError("Evidence file changed during inventory")

        yield stream
        current = os.stat(name, dir_fd=directory, follow_symlinks=False)
        if current.st_nlink != 1 or _stamp(current) != _stamp(opened):
            raise ValueError("Evidence file changed during inventory")


def _inventory(
    root: Path, namespace: str, inspect_file: Callable[[str, IO[bytes]], None] | None
) -> tuple[dict[str, _File], dict[str, Manifest]]:
    files: dict[str, _File] = {}
    pins: dict[str, Manifest] = {}

    def walk(directory: int, relative: PurePosixPath) -> None:
        start = _stamp(os.fstat(directory))
        for name in sorted(os.listdir(directory)):
            path = relative / name
            info = os.stat(name, dir_fd=directory, follow_symlinks=False)
            is_pin = (
                namespace == "media" and relative == PurePosixPath(PINS) and path.suffix == ".json"
            )
            if (
                namespace == "media"
                and path == PurePosixPath(PINS)
                and not stat.S_ISDIR(info.st_mode)
            ):
                raise ValueError("Invalid media protection directory")
            if is_pin and not stat.S_ISREG(info.st_mode):
                raise ValueError("Invalid media protection file")
            if stat.S_ISDIR(info.st_mode):
                with directory_at(directory, name) as child:
                    if _stamp(os.fstat(child)) != _stamp(info):
                        raise ValueError("Evidence directory changed during inventory")

                    walk(child, path)

                continue

            with regular_file_at(directory, name, info) as stream:
                if is_pin:
                    raw = stream.read(MAX_MANIFEST_BYTES + 1)
                    try:
                        pin = Manifest.decode(raw)
                    except (ValueError, TypeError):
                        raise ValueError("Invalid media protection manifest") from None

                    kind, _, inventory_id = path.stem.partition("-")
                    if (
                        kind not in {"backup", "incoming", "rollback"}
                        or inventory_id != pin.inventory_id
                    ):
                        raise ValueError("Invalid media protection name or inventory ID")

                    pins[path.stem] = pin
                    digest, size = hashlib.sha256(raw).hexdigest(), len(raw)
                else:
                    digest, size = hash_stream(stream)
                    if inspect_file is not None:
                        stream.seek(0)
                        inspect_file(str(path), stream)
                if size != info.st_size:
                    raise ValueError("Evidence file changed during inventory")
                if namespace == "media":
                    try:
                        named_digest = key_digest(str(path))
                    except ValueError:
                        named_digest = None
                    if named_digest is not None and digest != named_digest:
                        raise ValueError("Media bytes disagree with the content-addressed name")
                # The runtime replay revision includes each file's exact modification time.
                if namespace == "replay":
                    mtime_ns = info.st_mtime_ns
                else:
                    mtime_ns = None

                files[str(path)] = _File(digest, size, mtime_ns)
        if _stamp(os.fstat(directory)) != start:
            raise ValueError("Evidence directory changed during inventory")

    try:
        with directory_chain(root) as chain:
            walk(chain[-1], PurePosixPath())
    except OSError:
        raise ValueError("Cannot safely open evidence store") from None

    return files, pins


def _unclaimed_role(name: str, namespace: str) -> str:
    if namespace == "media":
        path = PurePosixPath(name)
        if STAGING in path.parts or (
            path.parent == PurePosixPath(PINS) and path.name.startswith(".pin-")
        ):
            return "interrupted-staging"
        if LEGACY_KEY.fullmatch(name):
            if path.parts[0] == ".track-drafts":
                return "legacy-track-draft"

            return "legacy-photo"

        try:
            key_digest(name)
        except ValueError:
            pass
        else:
            return "unreferenced-content"

    return "unrecognized-file"


def capture_files(
    root: Path,
    namespace: str,
    references: Iterable[Evidence] = (),
    *,
    inspect_file: Callable[[str, IO[bytes]], None] | None = None,
) -> tuple[Evidence, ...]:
    """Inventory a declared non-secret store, its pins and every logical file reference.

    Custody references are supplied separately to compare_evidence. Inputs are
    frozen stores. Capture SQLite and its sidecars from the same stopped or
    consistently backed-up generation. This function never requests an application read.
    """
    refs = tuple(references)
    for ref in refs:
        _validate(ref)
        if ref.namespace != namespace:
            raise ValueError("Evidence reference belongs to a different namespace")
        if ref.evidence_class == "secret-custody":
            raise ValueError("Supply custody references separately from file stores")
    if not namespace or namespace == "secret-custody":
        raise ValueError("Expected a non-secret file store namespace")

    files, pins = _inventory(root, namespace, inspect_file)
    claimed: set[str] = set()
    result: list[Evidence] = []

    def observe(ref: Evidence) -> None:
        physical = files.get(ref.relative_name)
        if physical is None:
            raise ValueError(f"Missing evidence bytes ({ref.evidence_class})")
        if (ref.sha256 is not None and ref.sha256 != physical.digest) or (
            ref.size is not None and ref.size != physical.size
        ):
            raise ValueError(f"Evidence bytes or size disagree ({ref.evidence_class})")
        if ref.mtime_ns is not None and ref.mtime_ns != physical.mtime_ns:
            raise ValueError("Replay modification time changed")

        claimed.add(ref.relative_name)
        result.append(
            replace(ref, sha256=physical.digest, size=physical.size, mtime_ns=physical.mtime_ns)
        )

    for ref in refs:
        observe(ref)

    for owner, manifest in pins.items():
        pin = Evidence(
            evidence_class="media-protection",
            namespace=namespace,
            owner=owner,
            role="manifest",
            relative_name=f"{PINS}/{owner}.json",
            lineage=manifest.inventory_id,
        )
        observe(pin)
        for ordinal, member in enumerate(manifest.files):
            observe(
                replace(
                    pin,
                    role="member",
                    relative_name=member.path,
                    ordinal=ordinal,
                    sha256=member.sha256,
                    size=member.size,
                )
            )

    for name in files.keys() - claimed:
        observe(
            Evidence(
                evidence_class="staged-or-legacy-files",
                namespace=namespace,
                owner=namespace,
                role=_unclaimed_role(name, namespace),
                relative_name=name,
                lineage="retain-pending-disposition",
            )
        )

    indexed = _records(result)

    return tuple(indexed[edge] for edge in sorted(indexed))
