"""One-way media transfers and matched PostgreSQL backups from the operator's machine."""

import argparse
import json
import os
import re
import shlex
import signal
import subprocess
import sys
import tempfile
from collections.abc import Iterator, Mapping
from contextlib import contextmanager, suppress
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from threading import Thread
from types import FrameType
from typing import IO, Any
from uuid import uuid4
from zipfile import BadZipFile, ZipFile

from knut_vandrar_backend.media.archives import read_zip, write_tar
from knut_vandrar_backend.media.database_backup import (
    read_database_zip,
    snapshot_manifest,
    verify_dump,
    write_database_zip,
)
from knut_vandrar_backend.media.manifest import Manifest, MediaFile
from knut_vandrar_backend.media.presentation import Cancelled, Reporter
from knut_vandrar_backend.media.progress import EVENT_PREFIX, Progress
from knut_vandrar_backend.media.storage import sync_directory

ENVIRONMENTS = ("local", "dev", "prod")
OPERATIONS = {
    "media-sync": ("Media synchronization", "Synchronize individual verified media files", True),
    "media-export": ("Media export", "Export a verified media ZIP", False),
    "media-import": ("Media import", "Import verified media from a ZIP", False),
    "media-cleanup": ("Media cleanup", "Verify media and reclaim unused files", True),
    "db-dump": ("Database backup", "Create a verified PostgreSQL backup ZIP", False),
    "db-restore": ("Database restore", "Verify a matched backup and replace a database", True),
}


@dataclass
class Result:
    details: dict[str, str]
    code: int = 0


def signal_process_group(process: subprocess.Popen[bytes], signum: int) -> None:
    with suppress(ProcessLookupError):
        os.killpg(process.pid, signum)


class Endpoint:
    def __init__(
        self, root: Path, environment: str, host: str | None, report: Reporter | None = None
    ):
        self.root = root
        self.environment = environment
        self.host = host if environment != "local" else None
        self.label = f"{environment}@{self.host}" if self.host else environment
        self.report = report

    def command(self, service: str, *args: str) -> list[str]:
        arguments = [self.environment, service, *args]
        if self.host is None:
            return [str(self.root / "scripts/operation-endpoint.sh"), *arguments]
        checkout_root = Path(os.environ.get("MEDIA_REMOTE_CHECKOUTS_DIR") or "/srv/knut-vandrar")
        if not checkout_root.is_absolute():
            raise ValueError("The remote checkouts directory must be absolute")
        checkout = checkout_root / self.environment
        command = f"cd {shlex.quote(str(checkout))} && exec " + shlex.join(
            ["./scripts/operation-endpoint.sh", *arguments],
        )
        return [
            "ssh",
            "-T",
            "-o",
            "BatchMode=yes",
            "-o",
            "StrictHostKeyChecking=yes",
            "-o",
            "ConnectTimeout=10",
            "-o",
            "ServerAliveInterval=15",
            "-o",
            "ServerAliveCountMax=3",
            "--",
            self.host,
            command,
        ]

    def _diagnostics(self, stream: IO[bytes]) -> None:
        report = self.report
        if report is None:
            return
        for line in stream:
            value = line.decode(errors="replace").strip()
            if value.startswith(EVENT_PREFIX):
                try:
                    event = json.loads(value.removeprefix(EVENT_PREFIX))
                    if "progress" in event:
                        report.update(Progress(**event["progress"]))
                    elif "error" in event:
                        report.diagnostic(str(event["error"]), error=True)
                    elif "detail" in event and report.verbose:
                        report.diagnostic(str(event["detail"]))
                except (TypeError, ValueError):
                    report.diagnostic("Invalid progress message from the selected environment.")
            elif value:
                report.diagnostic(value, error=True)

    @contextmanager
    def process(
        self,
        service: str,
        *args: str,
        source: IO[bytes] | int = subprocess.PIPE,
        output: IO[bytes] | int = subprocess.PIPE,
    ) -> Iterator[subprocess.Popen[bytes]]:
        with subprocess.Popen(
            self.command(service, *args),
            stdin=source,
            stdout=output,
            stderr=subprocess.PIPE if self.report else None,
            start_new_session=True,
        ) as process:
            reader = (
                Thread(target=self._diagnostics, args=(process.stderr,), daemon=True)
                if process.stderr
                else None
            )
            if reader is not None:
                reader.start()
            stopped = True
            try:
                yield process
                stopped = False
            finally:
                if stopped or process.poll() is None:
                    signal_process_group(process, signal.SIGTERM)
                    try:
                        process.wait(timeout=3)
                    except subprocess.TimeoutExpired:
                        signal_process_group(process, signal.SIGKILL)
                        process.wait()
                if reader is not None:
                    reader.join()

    def run(
        self,
        service: str,
        *args: str,
        data: bytes = b"",
        source: IO[bytes] | None = None,
        output: IO[bytes] | int = subprocess.PIPE,
    ) -> bytes:
        with self.process(
            service, *args, source=source if source is not None else subprocess.PIPE, output=output
        ) as child:
            if child.stdin is not None:
                with child.stdin:
                    child.stdin.write(data)
            result = child.stdout.read() if child.stdout is not None else b""
            code = child.wait()
        if code:
            detail = self.report.last_detail if self.report else None
            raise ValueError(detail or f"{self.label} reported an error (exit {code}).")
        return result

    def backend(self, action: str, data: bytes = b"", *args: str) -> bytes:
        return self.run("backend", action, *args, data=data)

    def pg(
        self,
        *args: str,
        source: IO[bytes] | None = None,
        output: IO[bytes] | int = subprocess.DEVNULL,
    ) -> None:
        self.run("postgres", *args, source=source, output=output)

    def identity(self) -> str:
        value = json.loads(self.backend("identity"))
        if value["environment"] != self.environment:
            raise ValueError(f"{self.label} reported a different deployment environment")
        if not isinstance(value["database"], str) or not value["database"]:
            raise ValueError("The target database is not configured")
        return value["database"]


def arguments(operation: str, argv: list[str]) -> argparse.Namespace:
    _, description, dry_run = OPERATIONS[operation]
    parser = argparse.ArgumentParser(
        prog=f"./scripts/{operation}.sh", description=description, allow_abbrev=False
    )
    if operation in {"db-restore", "media-import"}:
        parser.add_argument("--from", dest="source", required=True, metavar="ARCHIVE", type=Path)
    elif operation != "media-cleanup":
        parser.add_argument("--from", dest="source", choices=ENVIRONMENTS, required=True)
    if operation == "media-cleanup":
        parser.add_argument("--target", choices=ENVIRONMENTS, required=True)
        parser.add_argument(
            "--release",
            action="append",
            default=[],
            metavar="PROTECTION",
            help="release a named backup, incoming, or rollback protection during cleanup",
        )
        parser.add_argument(
            "--retire-legacy",
            action="store_true",
            help="include pre-migration file copies after the rollback decision",
        )
    elif operation in {"media-export", "db-dump"}:
        parser.add_argument("--to", dest="target", metavar="PATH", type=Path)
    else:
        parser.add_argument("--to", dest="target", choices=ENVIRONMENTS, required=True)
    if operation in {"media-sync", "media-export"}:
        parser.add_argument(
            "--snapshot",
            type=Path,
            metavar="DATABASE.zip",
            help="use the inventory from a specific database snapshot",
        )
    parser.add_argument(
        "--ssh", metavar="HOST", help="SSH host or configured alias for remote environments"
    )
    if dry_run:
        parser.add_argument(
            "--dry-run", action="store_true", help="show the operation without applying it"
        )
    parser.add_argument(
        "--verbose",
        action="store_true",
        help="include exact byte counts, file diagnostics and protection identifiers",
    )
    ns = parser.parse_args(argv)
    ns.dry_run = getattr(ns, "dry_run", False)
    environment_args = [getattr(ns, field, None) for field in ("source", "target")]
    remote = any(isinstance(value, str) and value in {"dev", "prod"} for value in environment_args)
    if remote != bool(ns.ssh):
        parser.error(
            "--ssh is required for remote operations and omitted for local-only operations"
        )
    if ns.ssh and (ns.ssh.startswith("-") or not re.fullmatch(r"[a-zA-Z0-9_.@:\[\]-]+", ns.ssh)):
        parser.error("--ssh must be a host or configured alias")
    if operation == "media-sync" and ns.source == ns.target:
        parser.error("Choose different source and destination environments")
    return ns


def default_output(root: Path, endpoint: Endpoint, *, media: bool = False) -> Path:
    now = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    prefix = "media" if media else "knut-vandrar"
    return root / "backups" / f"{prefix}-{endpoint.environment}-{now}.zip"


def zip_output(path: Path) -> Path:
    return path if path.suffix.lower() == ".zip" else path.with_name(path.name + ".zip")


@contextmanager
def local_temporary(path: Path) -> Iterator[tuple[Path, IO[bytes]]]:
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists() or path.is_symlink():
        raise ValueError(f"Destination already exists: {path}")
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".backup-", delete=False) as file:
        temporary = Path(file.name)
        try:
            yield temporary, file.file
            file.flush()
            os.fsync(file.fileno())
            os.link(temporary, path)
            sync_directory(path.parent)
        finally:
            temporary.unlink(missing_ok=True)


def integrity_warning(result: Mapping[str, Any], report: Reporter) -> bool:
    missing, corrupt = result["missing"], result["corrupt"]
    if not (missing or corrupt):
        return False
    report.message(
        f"Media integrity warning — {len(missing):,} missing, {len(corrupt):,} corrupted.",
        "warning",
    )
    report.message(
        "Images may be broken and routes may be unavailable. Synchronize media, import the matching ZIP, or repair the files manually.",
        "warning",
    )
    if report.verbose:
        for state, paths in (("Missing", missing), ("Corrupted", corrupt)):
            for path in paths:
                report.diagnostic(f"{state}: {path}")
    return True


def encode(value: object) -> bytes:
    return json.dumps(value).encode()


def comparison(
    endpoint: Endpoint,
    manifest: Manifest,
    report: Reporter,
) -> tuple[list[MediaFile], int]:
    result = json.loads(endpoint.backend("probe", manifest.encode()))
    valid = set(result["valid"])
    if report.verbose:
        for state in ("missing", "corrupt"):
            for path in result[state]:
                report.diagnostic(f"Destination {state}: {path}")
    need = [item for item in manifest.files if item.path not in valid]
    transfer_bytes = sum(item.size for item in need)
    reused = sum(item.size for item in manifest.files) - transfer_bytes
    report.details(
        {
            "Total files": f"{len(manifest.files):,}",
            "Already present": f"{len(valid):,}",
            "Require transfer": f"{len(need):,}",
            "Transfer size": report.bytes(transfer_bytes),
        }
    )
    return need, reused


def receive(
    endpoint: Endpoint,
    manifest: Manifest,
    need: list[MediaFile],
    *,
    source: Endpoint | None = None,
    archive: ZipFile | None = None,
) -> dict[str, Any]:
    if not need:
        result: dict[str, Any] = json.loads(endpoint.backend("retain", manifest.encode()))
        return result
    args = ("receive", str(len(need)), str(sum(item.size for item in need)))
    if source:
        with source.process("backend", "pack") as sender:
            assert sender.stdin is not None and sender.stdout is not None
            with sender.stdin:
                sender.stdin.write(
                    encode(
                        {
                            "manifest": json.loads(manifest.encode()),
                            "need": [item.path for item in need],
                        }
                    )
                )
            data = endpoint.run("backend", *args, source=sender.stdout)
            if sender.wait():
                raise ValueError("Source transfer was interrupted. Retry using the same snapshot.")
    else:
        if archive is None:
            raise ValueError("Missing import media source")

        def open_entry(item: MediaFile) -> IO[bytes]:
            return archive.open(item.path)

        with endpoint.process("backend", *args) as receiver:
            assert receiver.stdin is not None and receiver.stdout is not None
            with receiver.stdin:
                write_tar(receiver.stdin, manifest, need, open_entry)
            data = receiver.stdout.read()
            if receiver.wait():
                raise ValueError(
                    "Destination could not verify the transferred media. Retry to resume."
                )
    result = json.loads(data)
    return result


def perform_transfer(
    target: Endpoint,
    manifest: Manifest,
    report: Reporter,
    *,
    dry_run: bool = False,
    source: Endpoint | None = None,
    archive: ZipFile | None = None,
) -> Result:
    need, reused = comparison(target, manifest, report)
    count = len(manifest.files)
    planned = {
        "Files compared": f"{count:,}",
        "Files reused": f"{count - len(need):,}",
        "Data reused": report.bytes(reused),
    }
    if dry_run:
        return Result(
            {
                **planned,
                "Files to transfer": f"{len(need):,}",
                "Data to transfer": report.bytes(sum(item.size for item in need)),
            }
        )
    if not need:
        report.message(
            "All required files are already available. Verifying the destination.", "success"
        )
    report.remaining = "Verify any remaining files at the destination"
    result = receive(target, manifest, need, source=source, archive=archive)
    if report.verbose:
        report.diagnostic(f"Media protection: {result['protection']}")
    return Result(
        {
            "Files verified": f"{count:,} / {count:,}",
            **planned,
            "Files transferred": f"{result['files']:,}",
            "Data transferred": report.bytes(result["bytes"]),
            "Verification": "Passed",
        }
    )


def read_snapshot(path: Path, report: Reporter) -> Manifest:
    stage = report.start("Reading the media manifest from the database backup")
    manifest = snapshot_manifest(path)
    stage.finish()
    return manifest


def media_sync(
    source: Endpoint, target: Endpoint, ns: argparse.Namespace, report: Reporter
) -> Result:
    source.identity()
    target.identity()
    if ns.snapshot:
        manifest = read_snapshot(ns.snapshot, report)
        if integrity_warning(json.loads(source.backend("probe", manifest.encode())), report):
            raise ValueError("The source cannot supply the specified snapshot")
    else:
        manifest = Manifest.decode(source.backend("inventory"))
    return perform_transfer(target, manifest, report, dry_run=ns.dry_run, source=source)


def media_export(
    source: Endpoint, ns: argparse.Namespace, report: Reporter, output: Path
) -> Result:
    source.identity()
    report.remaining = "Publish a verified media ZIP"
    with local_temporary(output) as (temporary, local):
        manifest = read_snapshot(ns.snapshot, report) if ns.snapshot else None
        source.run(
            "backend",
            "export-snapshot" if manifest else "export",
            data=manifest.encode() if manifest else b"",
            output=local,
        )
        local.flush()
        with read_zip(temporary, report.update, "Verifying the completed media ZIP") as (
            manifest,
            _,
        ):
            count = len(manifest.files)
    return Result(
        {
            "Archive": str(output),
            "Size": report.bytes(output.stat().st_size),
            "Files verified": f"{count:,}",
            "Verification": "Passed",
        }
    )


def media_import(target: Endpoint, ns: argparse.Namespace, report: Reporter) -> Result:
    target.identity()
    with read_zip(ns.source, report.update) as (manifest, archive):
        return perform_transfer(target, manifest, report, archive=archive)


def media_cleanup(target: Endpoint, ns: argparse.Namespace, report: Reporter) -> Result:
    target.identity()
    release = sorted(set(ns.release))
    options = {"release": release, "retire_legacy": ns.retire_legacy}
    plan = json.loads(target.backend("cleanup", encode(options)))
    warnings = integrity_warning(plan, report)
    files, incomplete = plan["obsolete"], plan["incomplete"]
    removals = {**files, **incomplete}
    count = len(removals)
    amount = sum(removals.values())
    assessment = {
        "Referenced files verified": f"{plan['valid']:,}",
        "Protected files verified": f"{plan['incoming']:,}",
        "Protected inventories": f"{len(plan['protections']):,}",
    }
    if plan["legacy_retained"]:
        assessment["Legacy files retained"] = f"{plan['legacy_retained']:,}"
    if incomplete or plan["pending_missing"] or plan["pending_corrupt"]:
        report.message(
            "Pending transfers or incomplete files remain. Resume synchronization or import.",
            "warning",
        )
        assessment["Pending missing / corrupted"] = (
            f"{plan['pending_missing']:,} / {plan['pending_corrupt']:,}"
        )
        assessment["Incomplete temporary files"] = f"{len(incomplete):,}"
    if report.verbose:
        for key in plan["protections"]:
            report.diagnostic(f"Media protection: {key}")
    if ns.retire_legacy:
        report.message(
            "This plan includes pre-migration files. Keep a verified historical backup for rollback.",
            "warning",
        )
    if release:
        assessment["Protections to release"] = f"{len(release):,}"
    if (count or release) and not ns.dry_run:
        report.details({"Files eligible": f"{count:,}", "Reclaimable space": report.bytes(amount)})
        report.remaining = "Remove only the files in the approved cleanup plan"
        report.confirm(f"cleanup {target.label}", "This permanently removes the approved files.")
        target.backend("cleanup-apply", encode({**options, "plan": plan}))
    if warnings:
        assessment["Unresolved media"] = (
            f"{len(plan['missing']):,} missing, {len(plan['corrupt']):,} corrupted"
        )
    return Result(
        {
            **assessment,
            "Files eligible" if ns.dry_run else "Files removed": f"{count:,}",
            "Reclaimable space" if ns.dry_run else "Space reclaimed": report.bytes(amount),
        },
        3 if warnings else 0,
    )


def database_dump(
    source: Endpoint,
    report: Reporter,
    database: str,
    output: Path,
) -> Result:
    report.remaining = "Publish a verified database ZIP"
    with (
        local_temporary(output) as (temporary, local),
        tempfile.TemporaryFile(dir=output.parent) as dump,
    ):
        with source.process("backend", "snapshot") as process:
            assert process.stdin is not None and process.stdout is not None
            try:
                line = process.stdout.readline()
                if not line:
                    process.wait()
                    raise ValueError(
                        report.last_detail or "Could not obtain a matched database snapshot."
                    )
                metadata = json.loads(line)
                manifest = Manifest.decode(encode(metadata["manifest"]))
                stage = report.start("Dumping PostgreSQL from the matched snapshot")
                source.pg(
                    "pg_dump",
                    "--format=custom",
                    f"--snapshot={metadata['snapshot']}",
                    f"--dbname={database}",
                    output=dump,
                )
                stage.finish()
            finally:
                process.stdin.close()
            if process.wait():
                raise ValueError("The database snapshot closed unexpectedly.")
        if report.verbose:
            report.diagnostic(f"Backup media protection: {metadata['protection']}")
        dump_size = dump.seek(0, os.SEEK_END)
        dump.seek(0)
        check = report.start("Checking the PostgreSQL dump catalog")
        source.pg("pg_restore", "--list", source=dump)
        check.finish()
        dump.seek(0)
        write_database_zip(local, dump, manifest, dump_size, report.update)
        local.flush()
        with read_database_zip(temporary) as (backup, archive):
            verify_dump(archive, backup, report.update)
    return Result(
        {
            "Archive": str(output),
            "Size": report.bytes(output.stat().st_size),
            "Media files": f"{len(manifest.files):,}",
            "Verification": "Passed",
        }
    )


def database_restore(
    target: Endpoint,
    ns: argparse.Namespace,
    report: Reporter,
    database: str,
) -> Result:
    report.remaining = "Verify the backup and destination media before replacing the database"
    with tempfile.TemporaryFile() as source:
        opening = report.start("Reading the database ZIP metadata")
        with read_database_zip(ns.source) as (backup, archive):
            opening.finish()
            verify_dump(archive, backup, report.update, output=source)
            manifest = backup.manifest
        source.seek(0)
        check = report.start("Checking the PostgreSQL dump catalog")
        target.pg("pg_restore", "--list", source=source)
        check.finish()
        preflight = json.loads(target.backend("probe", manifest.encode()))
        warnings = integrity_warning(preflight, report)
        if ns.dry_run:
            return Result(restore_details(preflight, manifest), 3 if warnings else 0)
        report.details(restore_details(preflight, manifest))
        report.confirm(
            f"restore {target.label} {database}",
            "This replaces the active database after the staged copy passes verification.",
        )
        candidate = "kv_restore_" + uuid4().hex[:24]
        created = False
        switched = False
        try:
            report.remaining = "Load and verify the replacement database"
            prepare = report.start("Creating a staging database")
            target.pg(
                "createdb", "--maintenance-db=postgres", "--template=template0", "--", candidate
            )
            created = True
            prepare.finish()
            restore = report.start("Restoring the PostgreSQL dump")
            source.seek(0)
            target.pg(
                "pg_restore",
                "--exit-on-error",
                "--no-owner",
                "--no-privileges",
                f"--dbname={candidate}",
                source=source,
            )
            restore.finish()
            report.remaining = "Verify the database cutover and its media"
            summary = json.loads(
                target.backend(
                    "cutover",
                    encode(
                        {
                            "manifest": json.loads(manifest.encode()),
                            "accepted": preflight,
                            "database": database,
                        }
                    ),
                    candidate,
                )
            )
            switched = True
        finally:
            if created and not switched:
                try:
                    target.pg("dropdb", "--if-exists", "--maintenance-db=postgres", "--", candidate)
                except (ValueError, OSError):
                    report.message(f"Could not remove staging database {candidate}.", "warning")
    if report.verbose:
        report.diagnostic(f"Previous database: {summary['previous']}")
        report.diagnostic(f"Rollback media protection: {summary['rollback_protection']}")
    result = summary["integrity"]
    warnings = integrity_warning(result, report)
    return Result(
        {
            **restore_details(result, manifest),
            "Database verification": "Passed",
            "Rollback": "Previous database retained",
        },
        3 if warnings else 0,
    )


def restore_details(result: Mapping[str, Any], manifest: Manifest) -> dict[str, str]:
    return {
        "Media files verified": f"{len(result['valid']):,} / {len(manifest.files):,}",
        "Media missing": f"{len(result['missing']):,}",
        "Media corrupted": f"{len(result['corrupt']):,}",
    }


def interrupt(_signal: int, _frame: FrameType | None) -> None:
    raise KeyboardInterrupt


def main() -> int:
    operation = sys.argv[1]
    ns = arguments(operation, sys.argv[2:])
    name, _, _ = OPERATIONS[operation]
    root = Path(os.environ["KV_OPERATION_ROOT"])
    source_value = getattr(ns, "source", None)
    if not isinstance(source_value, (str, Path, type(None))):
        raise ValueError("Invalid source")
    for signal_ in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(signal_, interrupt)
    with Reporter(verbose=ns.verbose) as report:
        source = (
            Endpoint(root, source_value, ns.ssh, report) if isinstance(source_value, str) else None
        )
        target = Endpoint(root, ns.target, ns.ssh, report) if isinstance(ns.target, str) else None
        fields: dict[str, str] = {}
        if source:
            fields["Source"] = source.environment
        elif isinstance(source_value, Path):
            fields["Source"] = source_value.name
        if target:
            fields["Destination"] = target.environment
        if ns.ssh:
            fields["SSH alias"] = ns.ssh
        if ns.dry_run:
            fields["Mode"] = "Dry run"
        shown = False
        try:
            output = None
            if source and operation in {"db-dump", "media-export"}:
                output = ns.target or default_output(
                    root, source, media=operation == "media-export"
                )
                if operation == "db-dump":
                    output = zip_output(output)
                fields["Destination"] = output.name
            report.header(name, fields)
            shown = True
            database = ""
            if operation in {"db-dump", "db-restore"} and (endpoint := source or target):
                connection = report.start("Checking the selected database")
                database = endpoint.identity()
                connection.finish()
                fields["Database"] = database
                report.details({"Database": database})
            if operation == "media-sync" and source and target:
                result = media_sync(source, target, ns, report)
            elif operation == "media-export" and source and output:
                result = media_export(source, ns, report, output)
            elif operation == "media-import" and target:
                result = media_import(target, ns, report)
            elif operation == "media-cleanup" and target:
                result = media_cleanup(target, ns, report)
            elif operation == "db-dump" and source and output:
                result = database_dump(source, report, database, output)
            elif operation == "db-restore" and target:
                result = database_restore(target, ns, report, database)
            else:
                raise ValueError("Unsupported operation")
        except Cancelled as error:
            report.summary(f"{name} cancelled", {"Reason": str(error)}, tone="warning")
            return 1
        except (OSError, ValueError, BadZipFile, EOFError) as error:
            if not shown:
                report.header(name, fields)
            reason = (
                (report.last_detail or str(error))
                if isinstance(error, BrokenPipeError)
                else str(error)
            )
            advice = (
                "Correct the reported problem and retry. Existing verified files can be reused."
            )
            if operation == "db-restore" and "Switching the active database" in report.completed:
                advice = "Database cutover completed. Check the active database and media before retrying."
            report.failure(f"{name} did not complete", reason, advice)
            return 1
        except KeyboardInterrupt:
            if not shown:
                report.header(name, fields)
            report.failure(
                f"{name} interrupted",
                "Interrupted by the operator.",
                "Retry after checking the last completed stage.",
            )
            return 130
        status = "completed with integrity warnings" if result.code else "completed successfully"
        if ns.dry_run:
            status = (
                "dry run completed with integrity warnings" if result.code else "dry run completed"
            )
        if "Archive" in result.details:
            fields.pop("Destination", None)
        report.summary(
            f"{name} {status}",
            {**fields, **result.details},
            tone="warning" if result.code else "success",
        )
        return result.code


if __name__ == "__main__":
    raise SystemExit(main())
