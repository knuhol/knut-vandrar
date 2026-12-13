"""Copy a stationary store into one absent namespace of a locked, private generation."""

import os
from collections import defaultdict
from pathlib import Path, PurePosixPath

from knut_vandrar_backend.media.storage import hash_stream
from scripts.preservation.evidence import (
    Evidence,
    _records,
    capture_files,
    compare_evidence,
    directory_at,
    directory_chain,
    regular_file_at,
)

type Files = dict[tuple[str, ...], Evidence]


def _external(namespace: str, expected: tuple[Evidence, ...]) -> tuple[Evidence, ...]:
    # capture_media also reports logos held inside PostgreSQL, never on disk.
    records = tuple(
        ref
        for ref in expected
        if not (
            namespace == "media"
            and ref.namespace == "database"
            and ref.evidence_class == "database-logo"
        )
    )
    if (
        not namespace
        or namespace == "secret-custody"
        or any(
            ref.namespace != namespace or ref.evidence_class in {"secret-custody", "database-logo"}
            for ref in records
        )
    ):
        raise ValueError("Expected one non-secret file store namespace")
    _records(records)  # Validate complete identities, relative paths and measurements before I/O.

    return records


def _exclude_descendants(root: int, chain: list[int]) -> None:
    origin = os.fstat(root)
    if any(os.path.samestat(origin, os.fstat(fd)) for fd in chain):
        raise ValueError("Evidence stores must be disjoint")


def _copy_file(source: int, target: int, name: str, record: Evidence) -> None:
    info = os.stat(name, dir_fd=source, follow_symlinks=False)
    if info.st_size != record.size:
        raise ValueError("Source evidence file size changed")
    if record.mtime_ns is not None and record.mtime_ns != info.st_mtime_ns:
        raise ValueError("Source replay modification time changed")
    with regular_file_at(source, name, info) as stream:
        flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW
        with os.fdopen(os.open(name, flags, 0o600, dir_fd=target), "wb") as output:
            if hash_stream(stream, output) != (record.sha256, record.size):
                raise ValueError("Source evidence bytes changed")
            output.flush()
            if record.mtime_ns is not None:
                fd = output.fileno()
                os.utime(fd, ns=(os.fstat(fd).st_atime_ns, record.mtime_ns))
            os.fsync(output.fileno())
            written = os.fstat(output.fileno())
            if record.mtime_ns is not None and written.st_mtime_ns != record.mtime_ns:
                raise ValueError("Destination cannot preserve the replay modification time")
            current = os.stat(name, dir_fd=target, follow_symlinks=False)
            if written.st_nlink != 1 or not os.path.samestat(written, current):
                raise ValueError("Staged evidence file changed during copy")


def _copy_tree(source: int, parent: int, name: str, files: Files) -> None:
    """Create each directory once and sync it only after all of its children are durable."""
    os.mkdir(name, 0o700, dir_fd=parent)
    with directory_at(parent, name) as target:
        if os.listdir(target) or os.path.samestat(os.fstat(source), os.fstat(target)):
            raise ValueError("Expected a fresh evidence directory")
        subtrees: dict[str, Files] = defaultdict(dict)
        for parts, record in files.items():
            if len(parts) == 1:
                _copy_file(source, target, parts[0], record)
            else:
                subtrees[parts[0]][parts[1:]] = record
        for child, subtree in subtrees.items():
            with directory_at(source, child) as nested:
                _copy_tree(nested, target, child, subtree)
        os.fsync(target)


def stage_files(
    source: Path, destination: Path, namespace: str, expected: tuple[Evidence, ...]
) -> None:
    """Never resume or overwrite. On interruption the coordinator retains this generation."""
    records = _external(namespace, expected)
    files: Files = {}
    for record in records:
        # Many owners may claim one file. Preserve every edge but stream the file only once.
        path = PurePosixPath(record.relative_name).parts
        other = files.setdefault(path, record)
        if (other.sha256, other.size, other.mtime_ns) != (
            record.sha256,
            record.size,
            record.mtime_ns,
        ):
            raise ValueError("Conflicting measurements for shared evidence")
    try:
        with directory_chain(source) as origin, directory_chain(destination.parent) as parent:
            _exclude_descendants(origin[-1], parent)
            _copy_tree(origin[-1], parent[-1], destination.name, files)
            os.fsync(parent[-1])
    except FileExistsError:
        raise ValueError("Evidence destination must be absent") from None
    except OSError:
        raise ValueError("Cannot safely stage evidence store") from None
    verify_files(source, destination, namespace, expected)


def verify_files(
    source: Path, destination: Path, namespace: str, expected: tuple[Evidence, ...]
) -> None:
    """Re-open both generations and independently check all files against the frozen capture."""
    records = _external(namespace, expected)
    # The inventory discovers pin edges and unclaimed files itself on each pass.
    refs = [
        ref
        for ref in records
        if ref.evidence_class not in {"media-protection", "staged-or-legacy-files"}
    ]
    try:
        with directory_chain(source) as origin, directory_chain(destination) as staged:
            _exclude_descendants(origin[-1], staged)
            _exclude_descendants(staged[-1], origin)
            for root in (source, destination):
                compare_evidence(records, capture_files(root, namespace, refs))
    except OSError:
        raise ValueError("Cannot safely verify evidence store") from None
