"""One-time, offline transfer. No swap, cleanup, worker dispatch or application startup."""

import hashlib
import json
import os
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from tempfile import NamedTemporaryFile
from uuid import UUID

from sqlalchemy import Connection, text

from knut_vandrar_backend.media.inventory import media_references
from knut_vandrar_backend.media.restore import RESTORE_LOCK, maintenance
from knut_vandrar_backend.media.storage import sync_directory, volume_lock

from .capture import (
    Inputs,
    Plan,
    archived_profiles,
    capture,
    check_owners,
    database_digest,
    encoded,
    row_inventory,
)
from .catalogue import BETA, TABLES, check_beta
from .evidence import Evidence, directory_chain
from .media import media_references as alpha_references
from .replay import check_replays
from .rows import Row, source_snapshot
from .staging import stage_files, verify_files
from .transfer_rows import copy_rows, verify_rows

SCHEMA = Path(__file__).resolve().parents[2] / "alembic/beta/schema.sql"


def _private(path: Path) -> None:
    info = path.stat()
    if info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise ValueError("Require owner-only generation storage")


def _layout(plan: Plan) -> None:
    inputs = plan.inputs
    if inputs.source == inputs.target or {inputs.target, inputs.source} & {
        "postgres",
        "template0",
        "template1",
    }:
        raise ValueError("Expected distinct non-maintenance databases")
    roots = [inputs.generation, *inputs.stores.values()]
    for i, root in enumerate(roots):
        if not root.is_absolute() or root.resolve() != root or root.is_symlink():
            raise ValueError("Expected absolute, link-free paths")
        if any(root.is_relative_to(r) or r.is_relative_to(root) for r in roots[:i]):
            raise ValueError("Overlapping store paths")
    if any((parent / ".git").exists() for parent in inputs.generation.parents):
        raise ValueError("Keep the generation outside source control")
    _private(inputs.generation.parent)
    _disjoint_directories(inputs.generation, tuple(inputs.stores.values()))


def _disjoint_directories(generation: Path, stores: tuple[Path, ...]) -> None:
    # A case alias or bind mount can hide a source subtree under the destination parent.
    # Check actual directory identities before taking either exclusive lock or creating files.
    seen: set[tuple[int, int]] = set()
    for root in (*stores, generation):
        if root == generation and not root.exists():
            continue
        with directory_chain(root) as chain:
            for _, _, _, fd in os.fwalk(".", dir_fd=chain[-1], follow_symlinks=False):
                info = os.fstat(fd)
                key = info.st_dev, info.st_ino
                if key in seen:
                    raise ValueError("Overlapping store identities")
                seen.add(key)
    with directory_chain(generation.parent) as parents:
        for fd in parents:
            info = os.fstat(fd)
            if (info.st_dev, info.st_ino) in seen:
                raise ValueError("Overlapping store identities")


@contextmanager
def _barrier(plan: Plan) -> Iterator[None]:
    """The owner must first stop all writers. Hold the existing media and restore locks."""
    _layout(plan)
    inputs = plan.inputs
    with (
        volume_lock(inputs.generation.parent, exclusive=True),
        volume_lock(inputs.media, exclusive=True),
        maintenance(plan.target.url) as admin,
        admin.begin(),
    ):
        for name in sorted((inputs.source, inputs.target)):
            if not admin.scalar(
                text("SELECT pg_try_advisory_xact_lock(:namespace, hashtext(:name))"),
                {"namespace": RESTORE_LOCK, "name": name},
            ):
                raise ValueError("A database restore is in progress")
        yield


def _empty(db: Connection) -> None:
    if db.scalar(
        text("""
        SELECT EXISTS (
            SELECT FROM pg_class WHERE relnamespace='public'::regnamespace
            UNION ALL SELECT FROM pg_type WHERE typnamespace='public'::regnamespace
            UNION ALL SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace
        )
    """)
    ):
        raise ValueError("Require a fresh, empty destination database")


def _write(directory: Path, name: str, data: bytes) -> None:
    # Private, immutable review record. Update only the run's own small phase receipt.
    with NamedTemporaryFile(dir=directory, delete=False) as stream:
        stream.write(data)
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(stream.name, directory / name)
    sync_directory(directory)


def _phase(plan: Plan, phase: str, reason: str | None = None) -> None:
    _write(
        plan.inputs.generation,
        "state.json",
        encoded({"record": plan.approved, "phase": phase, "failure": reason}),
    )


def prepare(plan: Plan) -> str:
    """Capture a private inventory for independent review before any target writes."""
    root = plan.inputs.generation
    with _barrier(plan), source_snapshot(plan.source) as db, plan.target.begin() as target:
        target.exec_driver_sql("SET TRANSACTION READ ONLY")
        _empty(target)
        record, _ = capture(db, target, plan.inputs)
        root.mkdir(mode=0o700)
        sync_directory(root.parent)
        _write(root, "review.json", record)

        return hashlib.sha256(record).hexdigest()


def _reviewed(plan: Plan) -> bytes:
    root = plan.inputs.generation
    _private(root)
    review = root / "review.json"
    if not review.is_file() or review.is_symlink():
        raise ValueError("Missing review record")
    _private(review)
    data = review.read_bytes()
    if hashlib.sha256(data).hexdigest() != plan.approved:
        raise ValueError("Missing or changed review approval")
    if json.loads(data)["inputs"] != plan.inputs.model_dump(mode="json"):
        raise ValueError("Changed transfer inputs")

    return data


def lookup_profile(
    db: Connection, dump: Path, review: bytes, approved: str, profile_id: UUID
) -> Row:
    """Recover historical JSONB from a new read-only Alpha restore. No Beta store is needed."""
    if hashlib.sha256(review).hexdigest() != approved:
        raise ValueError("Missing or changed review approval")
    inputs = Inputs.model_validate(json.loads(review)["inputs"])
    if database_digest(db, row_inventory(db)) != inputs.rows_sha256:
        raise ValueError("Historical restore differs from the accepted inventory")
    row = archived_profiles(db, dump, inputs.dump_sha256).get(str(profile_id))
    if row is None:
        raise ValueError("Profile not found in the matched archive")

    return row


def _load(source: Connection, target: Connection, media: tuple[Evidence, ...]) -> None:
    # Reuse the initial DDL, excluding its standalone reference seeds. Every row comes from 065.
    _empty(target)
    target.exec_driver_sql(SCHEMA.read_text())
    target.exec_driver_sql("""
        CREATE TABLE alembic_version (
            version_num varchar(32) NOT NULL,
            CONSTRAINT alembic_version_pkc PRIMARY KEY (version_num)
        )
    """)
    target.execute(text("INSERT INTO alembic_version VALUES (:revision)"), {"revision": BETA})
    check_beta(target)
    copy_rows(source, target, media)
    verify_rows(source, target, media)


def _verify(plan: Plan, reviewed: bytes) -> None:
    """Use new transactions after commit. Never resume a partial target."""
    inputs = plan.inputs
    with source_snapshot(plan.source) as source, plan.target.begin() as target:
        target.exec_driver_sql("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        record, files = capture(source, target, inputs)
        if record != reviewed:
            raise ValueError("Changed source or database identity")
        check_beta(target)
        verify_rows(source, target, files["media"])
        check_owners(target)
        check_replays(target, inputs.generation / "replay", inputs.replay_runtime_root)
        if alpha_references(source)[1] != media_references(target)[1]:
            raise ValueError("Changed physical media references")
        for name, root in inputs.stores.items():
            verify_files(root, inputs.generation / name, name, files[name])


def convert(plan: Plan, *, verify_only: bool = False) -> None:
    """A completed replay only verifies. A failed or interrupted run needs a fresh pair."""
    inputs = plan.inputs
    root = inputs.generation
    with _barrier(plan):
        reviewed = _reviewed(plan)
        state = root / "state.json"
        existing = {p.name for p in root.iterdir()}
        if state.is_symlink():
            raise ValueError("Unsafe transfer receipt")
        if state.exists():
            if json.loads(state.read_bytes()) != {
                "phase": "verified",
                "record": plan.approved,
                "failure": None,
            } or existing != {"review.json", "state.json", *inputs.stores}:
                raise ValueError("Incomplete generation. Retain it and prepare a fresh pair")
        elif verify_only or existing != {"review.json"}:
            raise ValueError("Expected a complete verified pair or untouched preparation")

        phase = "verification"
        try:
            fresh = not state.exists()
            if fresh:
                phase = "preflight"
                with source_snapshot(plan.source) as source, plan.target.begin() as target:
                    _empty(target)
                    record, files = capture(source, target, inputs)
                    if record != reviewed:
                        raise ValueError("Changed source or database identity")
                    phase = "staging"
                    _phase(plan, phase)
                    for name, directory in inputs.stores.items():
                        stage_files(directory, root / name, name, files[name])
                    phase = "loading"
                    _phase(plan, phase)
                    _load(source, target, files["media"])
                phase = "verification"
                _phase(plan, "committed")
            _verify(plan, reviewed)
            if fresh:
                _phase(plan, "verified")
        except Exception as error:
            # Do not record SQL, parameters, private paths or untrusted exception details.
            reason = type(error).__name__
            if isinstance(error, ValueError):
                table, _, field = str(error).partition("/")
                if table in TABLES and (field in TABLES[table].fields or field == "keys"):
                    reason = f"{table}/{field}"
            _phase(plan, "rejected", f"{phase}/{reason}")
            raise
