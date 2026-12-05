"""Deployment-side operations. Standard output carries only data or JSON results."""

import json
import os
import re
import sys
from collections.abc import Iterator
from contextlib import contextmanager, nullcontext
from dataclasses import asdict
from pathlib import Path
from tarfile import TarError, TarFile
from typing import IO, BinaryIO

from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import text
from sqlalchemy.engine import Connection
from sqlalchemy.exc import SQLAlchemyError

from knut_vandrar_backend.database.session import create_database_engine, engine
from knut_vandrar_backend.media.archives import write_tar, write_zip
from knut_vandrar_backend.media.inventory import (
    PINS,
    check_references,
    cleanup_plan,
    inspect_manifest,
    media_references,
    pin_inventory,
)
from knut_vandrar_backend.media.manifest import (
    MANIFEST_NAME,
    MAX_MANIFEST_BYTES,
    Manifest,
    MediaFile,
)
from knut_vandrar_backend.media.progress import EVENT_PREFIX, Meter, Progress
from knut_vandrar_backend.media.storage import (
    media_path,
    publish_file,
    sync_directory,
    volume_lock,
)
from knut_vandrar_backend.settings import settings


def event(**payload: object) -> None:
    print(EVENT_PREFIX + json.dumps(payload), file=sys.stderr, flush=True)


def progress(state: Progress) -> None:
    event(progress=asdict(state))


def incoming() -> BinaryIO:
    return sys.stdin.buffer


def outgoing() -> BinaryIO:
    return sys.stdout.buffer


def reply(value: object) -> None:
    print(json.dumps(value), flush=True)


@contextmanager
def snapshot(database: str | None = None) -> Iterator[Connection]:
    source = engine
    if database:
        source = create_database_engine(settings.database_url.set(database=database))
    try:
        with (
            source.connect().execution_options(isolation_level="REPEATABLE READ") as db,
            db.begin(),
        ):
            db.exec_driver_sql("SET TRANSACTION READ ONLY")
            yield db
    finally:
        if database:
            source.dispose()


def manifest_for(db: Connection, root: Path, application: str) -> Manifest:
    inventory = Meter("Reading source media references", progress)
    schema, keys = media_references(db)
    inventory.finish()
    valid, missing, corrupt = check_references(root, keys, send=progress)
    if missing or corrupt:
        for path in missing[:10]:
            event(detail=f"Missing media: {path}")
        for path in corrupt[:10]:
            event(detail=f"Corrupted media: {path}")
        raise ValueError(
            f"{len(missing)} missing and {len(corrupt)} corrupted source files. Repair the source and retry."
        )
    return Manifest.create(valid, application, schema)


def read_manifest() -> Manifest:
    return Manifest.decode(incoming().read(MAX_MANIFEST_BYTES + 1))


def unpack(root: Path, count: int, total: int) -> None:
    with TarFile.open(fileobj=incoming(), mode="r|") as archive:
        header = archive.next()
        if (
            header is None
            or header.name != MANIFEST_NAME
            or not header.isreg()
            or header.size > MAX_MANIFEST_BYTES
        ):
            raise ValueError("Invalid media stream manifest")
        metadata = archive.extractfile(header)
        if metadata is None:
            raise ValueError("Missing media stream manifest")
        manifest = Manifest.decode(metadata.read())
        files = {item.path: item for item in manifest.files}
        with volume_lock(root):
            if not 0 < count <= len(files) or not 0 < total <= sum(
                item.size for item in files.values()
            ):
                raise ValueError("Invalid media transfer totals")
            protection = pin_inventory(root, "incoming", manifest)
            event(detail=f"Incoming media protection: {protection}")
            meter = Meter("Transferring media", progress, files=count, data=total)
            seen = set()
            for member in iter(archive.next, None):
                item = files.get(member.name)
                if (
                    member.name in seen
                    or item is None
                    or not member.isreg()
                    or member.size != item.size
                    or meter.files >= count
                    or meter.data + item.size > total
                ):
                    raise ValueError("Unexpected media stream member")
                source = archive.extractfile(member)
                if source is None:
                    raise ValueError("Missing media file data")
                with source:
                    publish_file(root, item.path, source, item.size, on_bytes=meter.advance)
                seen.add(item.path)
                meter.advance(files=1)
            if (meter.files, meter.data) != (count, total):
                raise ValueError("Media transfer ended early. Retry using the same snapshot.")
            meter.finish()
            verify_incoming(root, manifest)
            reply({"files": meter.files, "bytes": meter.data, "protection": protection})


def verify_incoming(root: Path, manifest: Manifest) -> None:
    verification = inspect_manifest(root, manifest, progress, "Verifying destination media")
    if verification["missing"] or verification["corrupt"]:
        raise ValueError("Destination media is incomplete. Retry using the same snapshot.")


def do_cleanup(root: Path, apply: bool) -> None:
    options = json.load(incoming())
    release = set(options["release"])
    with volume_lock(root, exclusive=True), snapshot() as db:
        inventory = Meter("Reading database references for cleanup", progress)
        _, keys = media_references(db)
        inventory.finish()
        plan = cleanup_plan(
            root, keys, release, retire_legacy=options["retire_legacy"], send=progress
        )
        if apply:
            previous = options["plan"]
            if plan != previous:
                raise ValueError(
                    "Media inventory changed during confirmation. Review a new cleanup plan."
                )
            removals = {**plan["obsolete"], **plan["incomplete"]}
            remove = Meter(
                "Removing approved files",
                progress,
                files=len(removals),
                data=sum(removals.values()),
            )
            affected: set[Path] = set()
            for key, size in removals.items():
                path = root / key
                path.unlink()
                affected.add(path.parent)
                remove.advance(size, files=1)
            for name in release:
                (root / PINS / (name + ".json")).unlink()
                affected.add(root / PINS)
            for directory in affected:
                sync_directory(directory)
            remove.finish()
        reply(plan)


def database_cutover(root: Path, application: str, candidate: str) -> None:
    if re.fullmatch(r"kv_restore_[a-f0-9]{24}", candidate) is None:
        raise ValueError("Invalid staged database identifier")
    options = json.load(incoming())
    manifest = Manifest.decode(json.dumps(options["manifest"]).encode())
    target = settings.database_url.database
    if not target or target in {"postgres", "template0", "template1"}:
        raise ValueError("Refusing to replace a maintenance database")
    if target != options["database"]:
        raise ValueError("The target database changed after confirmation")
    supported = ScriptDirectory.from_config(Config("alembic.ini")).get_current_head()
    if supported != manifest.schema:
        raise ValueError(f"Restore requires an application supporting schema {manifest.schema}")
    old_engine = create_database_engine(settings.database_url.set(database="postgres"))
    predecessor = "kv_rollback_" + candidate.removeprefix("kv_restore_")
    try:
        with volume_lock(root, exclusive=True):
            staged_check = Meter("Checking the restored database before cutover", progress)
            with snapshot(candidate) as db:
                schema, keys = media_references(db)
            if schema != manifest.schema or keys != {item.path for item in manifest.files}:
                raise ValueError(
                    "Restored database revision or media references differ from the dump manifest"
                )

            staged_check.finish()
            integrity = inspect_manifest(
                root, manifest, progress, "Rechecking destination media before cutover"
            )
            for state in ("missing", "corrupt"):
                if not set(integrity[state]) <= set(options["accepted"][state]):
                    raise ValueError(
                        "Additional media integrity problems appeared after confirmation. Review them and retry."
                    )

            # Without this pin, an explicit cleanup after cutover could break rollback.
            rollback_check = Meter("Reading media references for rollback", progress)
            with snapshot() as db:
                previous_schema, previous_keys = media_references(db)
            rollback_check.finish()
            valid, _, _ = check_references(
                root, previous_keys, send=progress, label="Checking rollback media"
            )
            rollback = pin_inventory(
                root, "rollback", Manifest.create(valid, application, previous_schema)
            )
            switch = Meter("Switching the active database", progress)
            quote = old_engine.dialect.identifier_preparer.quote_identifier
            original_name = quote(target)
            with old_engine.connect().execution_options(
                isolation_level="AUTOCOMMIT"
            ) as maintenance:
                maintenance.execute(
                    text(
                        "SELECT pg_terminate_backend(pid, 5000) FROM pg_stat_activity WHERE datname=:target"
                    ),
                    {"target": target},
                ).all()
                # PostgreSQL rejects the rename if a new connection wins the race.
                # Both names are switched in one transaction, including on interruption.
                maintenance.exec_driver_sql("BEGIN")
                try:
                    maintenance.exec_driver_sql(
                        f"ALTER DATABASE {original_name} RENAME TO {quote(predecessor)}"
                    )
                    maintenance.exec_driver_sql(
                        f"ALTER DATABASE {quote(candidate)} RENAME TO {original_name}"
                    )
                    maintenance.exec_driver_sql("COMMIT")
                except BaseException:
                    maintenance.exec_driver_sql("ROLLBACK")
                    raise
            switch.finish()
            event(detail=f"Previous database: {predecessor}")
            restored = Meter("Verifying the active database", progress)
            with snapshot() as db:
                after_schema, after_keys = media_references(db)
            if (after_schema, after_keys) != (manifest.schema, keys):
                raise ValueError(
                    f"Post-cutover database verification failed. Preserved previous database: {predecessor}"
                )
            restored.finish()
            staged = root / PINS / f"incoming-{manifest.inventory_id}.json"
            if staged.exists():
                staged.unlink()
                sync_directory(staged.parent)
            reply(
                {
                    "database": target,
                    "previous": predecessor,
                    "rollback_protection": rollback,
                    "integrity": inspect_manifest(
                        root,
                        manifest,
                        progress,
                        "Verifying media after restoration",
                    ),
                }
            )
    finally:
        old_engine.dispose()


def serve(action: str, application: str, args: list[str]) -> None:
    root = settings.media_root
    if action in {"receive", "retain", "cleanup", "cleanup-apply", "snapshot", "cutover"}:
        root.mkdir(parents=True, exist_ok=True)
    if action == "receive":
        unpack(root, int(args[0]), int(args[1]))
    elif action == "retain":
        manifest = read_manifest()
        with volume_lock(root):
            verify_incoming(root, manifest)
            reply({"files": 0, "bytes": 0, "protection": pin_inventory(root, "incoming", manifest)})
    elif action in {"cleanup", "cleanup-apply"}:
        do_cleanup(root, action == "cleanup-apply")
    elif action == "cutover":
        database_cutover(root, application, args[0])
    elif action == "identity":
        reply(
            {
                "database": settings.database_url.database,
                "environment": settings.deployment_environment,
            }
        )
    elif action == "probe":
        manifest = read_manifest()
        with volume_lock(root) if root.exists() else nullcontext():
            reply(inspect_manifest(root, manifest, progress, "Comparing required media checksums"))
    elif action in {"inventory", "snapshot", "export"}:
        with volume_lock(root) if root.exists() else nullcontext(), snapshot() as db:
            manifest = manifest_for(db, root, application)
            if action == "snapshot":
                snapshot_meter = Meter("Preparing the PostgreSQL snapshot", progress)
                token = db.execute(text("SELECT pg_export_snapshot()")).scalar_one()
                pin = pin_inventory(root, "backup", manifest)
                snapshot_meter.finish()
                reply(
                    {
                        "snapshot": token,
                        "manifest": json.loads(manifest.encode()),
                        "protection": pin,
                    }
                )
                incoming().read(1)
            elif action == "export":
                write_zip(
                    outgoing(),
                    manifest,
                    lambda item: media_path(root, item.path).open("rb"),
                    progress,
                )
            else:
                outgoing().write(manifest.encode())
    elif action == "export-snapshot":
        manifest = read_manifest()
        with volume_lock(root) if root.exists() else nullcontext():
            write_zip(
                outgoing(), manifest, lambda item: media_path(root, item.path).open("rb"), progress
            )
    elif action == "pack":
        request = json.load(incoming())
        manifest = Manifest.decode(json.dumps(request["manifest"]).encode())
        need = set(request["need"])
        selected = [item for item in manifest.files if item.path in need]
        if len(need) != len(selected):
            raise ValueError("Requested files are outside the source inventory")
        with volume_lock(root) if root.exists() else nullcontext():

            def open_verified(item: MediaFile) -> IO[bytes]:
                path = media_path(root, item.path)
                if path.stat().st_size != item.size:
                    raise ValueError(f"Source file changed: {item.path}")
                return path.open("rb")

            write_tar(outgoing(), manifest, selected, open_verified)
    else:
        raise ValueError("Unknown deployment operation")


def main() -> int:
    try:
        serve(sys.argv[1], sys.argv[2], sys.argv[3:])
    except SQLAlchemyError:
        # Keep connection parameters and SQL diagnostics out of operator logs.
        event(
            error="Database operation failed. Check connectivity, permissions, and the schema revision."
        )
        return 1
    except BrokenPipeError:
        # Keep the failed sender from emitting a second error when Python flushes stdout.
        with open(os.devnull, "wb") as sink:
            os.dup2(sink.fileno(), sys.stdout.fileno())
        event(error="Media stream disconnected. Retry to resume.")
        return 1
    except (OSError, ValueError, TarError, IndexError) as error:
        event(error=str(error))
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
