"""Deployment-side operations. Standard output carries only data or JSON results."""

import json
import os
import sys
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import asdict, replace
from pathlib import Path
from tarfile import TarError, TarFile
from typing import IO, BinaryIO

from sqlalchemy import select, text
from sqlalchemy.engine import Connection
from sqlalchemy.exc import DBAPIError, SQLAlchemyError

from knut_vandrar_backend.database.revision import require_current_schema, supported_schema
from knut_vandrar_backend.database.session import create_database_engine, engine
from knut_vandrar_backend.media.archives import write_tar, write_zip
from knut_vandrar_backend.media.backfill_gallery import backfill_gallery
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
from knut_vandrar_backend.media.restore import (
    RestoreEvidence,
    databases,
    lock_cutover,
    maintenance,
    reconcile,
)
from knut_vandrar_backend.media.restore_identity import (
    RESTORE_PROTOCOL,
    RestoreOperation,
    require_restore_schema,
)
from knut_vandrar_backend.media.restore_retention import (
    manage,
    next_position,
    require_releasable_pins,
)
from knut_vandrar_backend.media.storage import (
    DIGEST,
    media_path,
    publish_file,
    sync_directory,
    volume_lock,
)
from knut_vandrar_backend.media.transactions import publication_barrier
from knut_vandrar_backend.models.tracking import GarminSettings
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking.credentials import GarminCredentialError, decrypt_password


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
    with volume_lock(root, exclusive=True), publication_barrier(engine), snapshot() as db:
        rollback_pins = {name for name in release if name.startswith("rollback-")}
        if rollback_pins and settings.deployment_environment in {"dev", "prod"}:
            with maintenance(settings.database_url) as control:
                require_releasable_pins(
                    control, settings.database_url.database or "", root, rollback_pins
                )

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


def database_cutover(
    root: Path, application: str, operation: RestoreOperation, *, quiesced: bool = False
) -> None:
    options = json.load(incoming())
    manifest = Manifest.decode(json.dumps(options["manifest"]).encode())
    if operation.target != options["database"]:
        raise ValueError("The target database changed after confirmation")

    dump = options["dump_sha256"]
    if not isinstance(dump, str) or not DIGEST.fullmatch(dump):
        raise ValueError("Invalid restore dump identity")

    with volume_lock(root, exclusive=True), maintenance(settings.database_url) as control:
        lock_cutover(control, operation.target)
        with control.begin():
            observed = databases(control, operation)
            active = observed.get(operation.target)
            staged = observed.get(operation.staged)
            if not active or not staged or operation.previous in observed:
                raise ValueError("Restore database names no longer match the proposed operation")
            if RestoreEvidence.read(staged[1]) is not None:
                raise ValueError("This operation already attempted cutover. Reconcile its outcome.")

            evidence = RestoreEvidence(
                operation.id,
                operation.target,
                active[0],
                staged[0],
                dump,
                manifest.inventory_id,
                manifest.schema,
            )
            control.exec_driver_sql("SET LOCAL synchronous_commit = on")
            evidence.write(control, operation.staged)

        if evidence.original_oid != options["original_oid"]:
            raise ValueError("The active database changed after preflight. Review the destination.")

        require_restore_schema(manifest.schema, supported_schema())
        staged_check = Meter("Checking the restored database before cutover", progress)
        with snapshot(operation.staged) as db:
            schema, keys = media_references(db)
            saved_credential = db.scalar(select(GarminSettings.password_ciphertext))
            try:
                decrypt_password(saved_credential)
            except GarminCredentialError:
                raise ValueError(
                    "The staged Garmin credential cannot be opened with the destination key. "
                    "Verify the backup source environment or use the matching recovery key."
                ) from None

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

        # Drain unresolved publishers before identifying the predecessor's media. Release
        # this connection before the rename. The exclusive volume lock still gates writers.
        rollback_check = Meter("Reading media references for rollback", progress)
        with publication_barrier(engine), snapshot() as db:
            previous_schema, previous_keys = media_references(db)

        rollback_check.finish()
        valid, rollback_missing, rollback_corrupt = check_references(
            root, previous_keys, send=progress, label="Checking rollback media"
        )
        rollback = pin_inventory(
            root, "rollback", Manifest.create(valid, application, previous_schema)
        )
        # Close our pooled destination connections before PostgreSQL checks for other clients.
        engine.dispose()
        switch = Meter("Switching the active database", progress)
        quote = control.dialect.identifier_preparer.quote_identifier
        active_name = quote(operation.target)
        evidence = replace(evidence, state="switched", rollback_protection=rollback)
        with control.begin():
            control.exec_driver_sql("SET LOCAL synchronous_commit = on")
            if quiesced:
                # The rename refuses an attached client. Never evict a writer from a VPS cutover.
                busy = control.execute(
                    text(
                        "SELECT EXISTS (SELECT FROM pg_stat_activity WHERE datname = :target AND backend_type = 'client backend')"
                    ),
                    {"target": operation.target},
                ).scalar_one()
                if busy:
                    raise ValueError(
                        "Destination still has connected database clients. Cutover refused."
                    )
            else:
                control.execute(
                    text(
                        "SELECT pg_terminate_backend(pid, 5000) FROM pg_stat_activity WHERE datname=:target"
                    ),
                    {"target": operation.target},
                ).all()
            # Both names and the cutover evidence become visible in the same commit.
            control.exec_driver_sql(
                f"ALTER DATABASE {active_name} RENAME TO {quote(operation.previous)}"
            )
            control.exec_driver_sql(
                f"ALTER DATABASE {quote(operation.staged)} RENAME TO {active_name}"
            )
            if options.get("cross_environment") is True:
                control.exec_driver_sql(f"GRANT CONNECT ON DATABASE {active_name} TO PUBLIC")

            evidence.write(control, operation.target)

        switch.finish()
        event(detail=f"Previous database: {operation.previous}")
        restored = Meter("Verifying the active database", progress)
        with snapshot() as db:
            after_schema, after_keys = media_references(db)
        if (after_schema, after_keys) != (manifest.schema, keys):
            raise ValueError("Post-cutover database verification failed")

        restored.finish()
        integrity = inspect_manifest(root, manifest, progress, "Verifying media after restoration")
        pending = root / PINS / f"incoming-{manifest.inventory_id}.json"
        if pending.exists():
            pending.unlink()
            sync_directory(pending.parent)

        with control.begin():
            control.exec_driver_sql("SET LOCAL synchronous_commit = on")
            evidence = replace(
                evidence, state="verified", media={k: len(v) for k, v in integrity.items()}
            )
            if quiesced and not rollback_missing and not rollback_corrupt:
                position = next_position(control, operation.target)
                replace(evidence, position=position).write(control, operation.previous)
            elif quiesced:
                event(detail="Predecessor media did not verify. Keep it for owner reconciliation.")

            evidence.write(control, operation.target)

        reply({"integrity": integrity, "rollback_protection": rollback})


@contextmanager
def _read_volume(root: Path) -> Iterator[None]:
    """Lock existing storage for reading without creating a missing media directory."""
    if not root.exists():
        yield

        return

    with volume_lock(root):
        yield


def serve(action: str, application: str, args: list[str]) -> None:
    root = settings.media_root
    if action in {
        "receive",
        "retain",
        "cleanup",
        "cleanup-apply",
        "snapshot",
        "cutover",
        "cutover-quiesced",
    }:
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
    elif action == "backfill-gallery":
        if args not in ([], ["--dry-run"]):
            raise ValueError("Invalid gallery backfill options")

        reply(
            backfill_gallery(
                root,
                dry_run=bool(args),
                progress=progress,
                diagnostic=lambda message: event(detail=message),
            )
        )
    elif action in {"cutover", "cutover-quiesced"}:
        if action == "cutover" and settings.deployment_environment in {"dev", "prod"}:
            raise ValueError("Use the updated restore client and VPS maintenance launcher")

        database_cutover(
            root,
            application,
            RestoreOperation(args[0], settings.database_url.database or ""),
            quiesced=action == "cutover-quiesced",
        )
    elif action == "restore-reconcile":
        reply(reconcile(settings.database_url, RestoreOperation(args[0], args[1])))
    elif action == "restore-retention":
        if len(args) not in {2, 3} or args[0] not in {"dev", "prod"}:
            raise ValueError("Invalid VPS restore retention command")
        if args[0] != settings.deployment_environment:
            raise ValueError("The selected environment differs from the restore destination")

        operation_id = None
        if len(args) == 3:
            operation_id = args[2]

        reply(manage(settings.database_url, args[1], operation_id))
    elif action == "restore-schema":
        with snapshot() as db:
            schema = require_current_schema(db)
            active = db.exec_driver_sql(
                "SELECT oid FROM pg_database WHERE datname = current_database()"
            ).scalar_one()

        reply(
            {
                "schema": schema,
                "original_oid": active,
                "database": settings.database_url.database,
                "restore_protocol": RESTORE_PROTOCOL,
            }
        )
    elif action == "identity":
        reply(
            {
                "database": settings.database_url.database,
                "environment": settings.deployment_environment,
            }
        )
    elif action == "probe":
        manifest = read_manifest()
        with _read_volume(root):
            reply(inspect_manifest(root, manifest, progress, "Comparing required media checksums"))
    elif action in {"inventory", "snapshot", "export"}:
        with _read_volume(root), snapshot() as db:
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
        with _read_volume(root):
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

        with _read_volume(root):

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
    except SQLAlchemyError as error:
        # Keep connection parameters and SQL diagnostics out of operator logs.
        if isinstance(error, DBAPIError) and getattr(error.orig, "pgcode", None) == "55006":
            event(
                error="Database is still in use. Close remaining database clients before cutover."
            )
        else:
            event(
                error="Database operation failed. Check connectivity, permissions, and the schema revision."
            )

        return 1
    except BrokenPipeError:
        # Keep the failed sender from emitting a second error when Python flushes stdout.
        with open(os.devnull, "wb") as sink:
            os.dup2(sink.fileno(), sys.stdout.fileno())

        event(error="The operation response stream disconnected.")

        return 1
    except (OSError, ValueError, TarError, IndexError) as error:
        event(error=str(error))

        return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
