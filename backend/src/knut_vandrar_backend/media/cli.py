"""One-way media transfers and matched PostgreSQL backups from the operator's machine."""

import argparse
import errno
import json
import os
import pty
import re
import shlex
import signal
import subprocess
import sys
import tempfile
from collections.abc import Iterator, Mapping
from contextlib import ExitStack, contextmanager, suppress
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
    ENVIRONMENTS,
    DatabaseBackup,
    read_database_zip,
    snapshot_manifest,
    verify_dump,
    write_database_zip,
)
from knut_vandrar_backend.media.manifest import Manifest, MediaFile
from knut_vandrar_backend.media.presentation import Cancelled, Reporter
from knut_vandrar_backend.media.progress import EVENT_PREFIX, Progress
from knut_vandrar_backend.media.restore_identity import (
    RESTORE_PROTOCOL,
    RestoreOperation,
    dump_schema,
    require_restore_schema,
)
from knut_vandrar_backend.media.storage import sync_directory

OPERATIONS = {
    "media-sync": ("Media synchronization", "Synchronize individual verified media files", True),
    "media-export": ("Media export", "Export a verified media ZIP", False),
    "media-import": ("Media import", "Import verified media from a ZIP", False),
    "media-cleanup": ("Media cleanup", "Verify media and reclaim unused files", True),
    "media-backfill-gallery": (
        "Gallery derivative backfill",
        "Generate missing responsive gallery image sizes from stored originals",
        True,
    ),
    "db-dump": ("Database backup", "Create a verified PostgreSQL backup ZIP", False),
    "db-restore": ("Database restore", "Verify a matched backup and replace a database", True),
}


@dataclass
class Result:
    details: dict[str, str]
    code: int = 0
    title: str | None = None


class EndpointFailure(ValueError):
    def __init__(self, message: str, code: int) -> None:
        super().__init__(message)
        self.code = code


def signal_process_group(process: subprocess.Popen[bytes], signum: int) -> None:
    with suppress(ProcessLookupError):
        os.killpg(process.pid, signum)


def has_foreground_terminal() -> bool:
    if not any(stream.isatty() for stream in (sys.stdin, sys.stdout, sys.stderr)):
        return False

    try:
        with open("/dev/tty", "rb") as terminal:
            return os.tcgetpgrp(terminal.fileno()) == os.getpgrp()
    except OSError:
        return False


@contextmanager
def operation_ssh_socket(host: str | None) -> Iterator[Path | None]:
    if host is None or not has_foreground_terminal():
        yield None
        return

    # Keep the socket path short enough for macOS and accessible only to this user.
    with tempfile.TemporaryDirectory(prefix="kv-ssh-", dir="/tmp") as directory:
        control_path = Path(directory) / "control"
        try:
            yield control_path
        finally:
            if control_path.exists():
                with suppress(OSError, subprocess.TimeoutExpired):
                    subprocess.run(
                        ["ssh", "-S", str(control_path), "-O", "exit", "--", host],
                        stdin=subprocess.DEVNULL,
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                        timeout=3,
                        check=False,
                    )


class Endpoint:
    def __init__(
        self,
        root: Path,
        environment: str,
        host: str | None,
        report: Reporter | None = None,
        *,
        control_path: Path | None = None,
        standalone_restore: bool = False,
    ):
        self.root = root
        self.environment = environment
        self.host = host
        if environment == "local":
            self.host = None

        self.label = environment
        if self.host:
            self.label = f"{environment}@{self.host}"

        self.interactive_ssh = self.host is not None and has_foreground_terminal()
        self.control_path = control_path
        self.standalone_restore = standalone_restore
        self.report = report

    def command(self, service: str, *args: str) -> list[str]:
        arguments = [self.environment, service, *args]
        if self.host is None:
            return [str(self.root / "scripts/operation-endpoint.sh"), *arguments]

        checkout_root = Path(os.environ.get("MEDIA_REMOTE_CHECKOUTS_DIR") or "/srv/knut-vandrar")
        if not checkout_root.is_absolute():
            raise ValueError("The remote checkouts directory must be absolute")

        if self.standalone_restore and service == "backend":
            arguments[1] = "restore-backend"

        launcher = ["./scripts/operation-endpoint.sh", *arguments]
        if arguments[1] in {"restore-backend", "restrict-staging", "sanitize-restore"}:
            # Use the caller's restore launcher with the deployed image and settings.
            script = (self.root / "scripts/operation-endpoint.sh").read_text(encoding="utf-8")
            launcher = ["bash", "-c", script, "operation-endpoint.sh", *arguments]

        checkout = checkout_root / self.environment
        command = f"cd {shlex.quote(str(checkout))} && exec " + shlex.join(launcher)

        ssh_options = [
            "ssh",
            "-T",
            "-o",
            "StrictHostKeyChecking=yes",
            "-o",
            "ConnectTimeout=10",
            "-o",
            "ServerAliveInterval=15",
            "-o",
            "ServerAliveCountMax=3",
        ]
        if not self.interactive_ssh:
            ssh_options.extend(("-o", "BatchMode=yes"))
        elif self.control_path is not None:
            ssh_options.extend(
                ("-S", str(self.control_path), "-oControlMaster=auto", "-oControlPersist=10m")
            )

        return [*ssh_options, "--", self.host, command]

    def _diagnostics(self, stream: IO[bytes], errors: list[str]) -> None:
        report = self.report
        if report is None:
            return

        while True:
            try:
                line = stream.readline()
            except OSError as error:
                if self.interactive_ssh and error.errno == errno.EIO:
                    break  # Some systems report PTY hangup as EIO instead of EOF.

                raise
            if not line:
                break

            value = line.decode(errors="replace").strip()
            if self.interactive_ssh and value.startswith("Confirm user presence for key "):
                report.ssh_presence(stream, pending=True, message=value)
                continue
            if self.interactive_ssh and value == "User presence confirmed":
                report.ssh_presence(stream, pending=False, message=value)
                continue

            if value.startswith(EVENT_PREFIX):
                try:
                    event = json.loads(value.removeprefix(EVENT_PREFIX))
                    if "progress" in event:
                        report.update(Progress(**event["progress"]))
                    elif "error" in event:
                        detail = str(event["error"])
                        errors.append(detail)
                        report.diagnostic(detail, error=True)
                    elif "notice" in event:
                        report.message(str(event["notice"]))
                    elif "detail" in event and report.verbose:
                        report.diagnostic(str(event["detail"]))
                except (TypeError, ValueError):
                    report.diagnostic("Invalid progress message from the selected environment.")
            elif re.fullmatch(
                r"(?:Container|Network|Volume) \S+ (?:Creating|Created|Starting|Started|Stopping|Stopped|Removing|Removed|Waiting|Healthy|Running)",
                value,
            ):
                if report.verbose:
                    report.diagnostic(value)
            elif value:
                errors.append(value)
                report.diagnostic(value, error=True)

        if self.interactive_ssh:
            report.ssh_presence(stream, pending=False)

    @contextmanager
    def process(
        self,
        service: str,
        *args: str,
        source: IO[bytes] | int = subprocess.PIPE,
        output: IO[bytes] | int = subprocess.PIPE,
        errors: list[str] | None = None,
    ) -> Iterator[subprocess.Popen[bytes]]:
        """Stop the child on early exit, then join the diagnostics reader."""
        with ExitStack() as resources:
            diagnostics = None
            if self.report:
                diagnostics = subprocess.PIPE

            pty_reader = None
            pty_writer = None
            if self.report and self.interactive_ssh:
                # OpenSSH emits FIDO presence notices only when stderr is a terminal.
                master, slave = pty.openpty()
                pty_reader = resources.enter_context(os.fdopen(master, "rb"))
                pty_writer = resources.enter_context(os.fdopen(slave, "wb"))
                diagnostics = pty_writer.fileno()

            process = resources.enter_context(
                subprocess.Popen(
                    self.command(service, *args),
                    stdin=source,
                    stdout=output,
                    stderr=diagnostics,
                    # SSH reads the PIN from the local controlling terminal.
                    start_new_session=not self.interactive_ssh,
                )
            )
            if pty_writer is not None:
                pty_writer.close()

            def stop(signum: int) -> None:
                if self.interactive_ssh:
                    process.send_signal(signum)
                else:
                    signal_process_group(process, signum)

            reader = None
            diagnostic_stream = pty_reader or process.stderr
            if diagnostic_stream is not None:
                if errors is None:
                    errors = []

                reader = Thread(
                    target=self._diagnostics, args=(diagnostic_stream, errors), daemon=True
                )
                reader.start()

            stopped = True
            try:
                yield process
                stopped = False
            finally:
                if stopped or process.poll() is None:
                    stop(signal.SIGTERM)
                    try:
                        process.wait(timeout=3)
                    except subprocess.TimeoutExpired:
                        stop(signal.SIGKILL)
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
        input_stream: IO[bytes] | int = subprocess.PIPE
        if source is not None:
            input_stream = source

        errors: list[str] = []
        write_error = None
        with self.process(
            service, *args, source=input_stream, output=output, errors=errors
        ) as child:
            if child.stdin is not None:
                try:
                    with child.stdin:
                        child.stdin.write(data)
                except BrokenPipeError as error:
                    write_error = error

            if child.stdout is not None:
                result = child.stdout.read()
            else:
                result = b""

            code = child.wait()
        if code:
            detail = f"{self.label} reported an error (exit {code})."
            if errors:
                detail = errors[-1]

            raise EndpointFailure(detail, code)

        if write_error is not None:
            raise write_error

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
    if operation == "db-restore":
        mode = parser.add_mutually_exclusive_group(required=True)
        mode.add_argument("--from", dest="source", metavar="ARCHIVE", type=Path)
        mode.add_argument(
            "--reconcile", metavar="OPERATION", help="read a previous restore outcome"
        )
        parser.add_argument(
            "--database", metavar="NAME", help="original destination for --reconcile"
        )
        parser.add_argument(
            "--source-env", choices=ENVIRONMENTS, help="source environment for an older backup"
        )
    elif operation == "media-import":
        parser.add_argument("--from", dest="source", required=True, metavar="ARCHIVE", type=Path)
    elif operation not in {"media-cleanup", "media-backfill-gallery"}:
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
    elif operation == "media-backfill-gallery":
        parser.add_argument("--target", choices=ENVIRONMENTS, required=True)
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
    if operation == "db-restore" and (
        (ns.reconcile and (ns.dry_run or ns.source_env)) or (ns.database and not ns.reconcile)
    ):
        parser.error(
            "--dry-run and --source-env apply to --from; --database applies to --reconcile"
        )
    if operation == "media-sync" and ns.source == ns.target:
        parser.error("Choose different source and destination environments")

    return ns


def default_output(root: Path, endpoint: Endpoint, *, media: bool = False) -> Path:
    now = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")

    if media:
        prefix = "media"
    else:
        prefix = "knut-vandrar"

    return root / "backups" / f"{prefix}-{endpoint.environment}-{now}.zip"


def zip_output(path: Path) -> Path:
    if path.suffix.lower() == ".zip":
        return path

    return path.with_name(path.name + ".zip")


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


def _integrity_exit_code(warnings: bool) -> int:
    """Distinguish a completed operation with integrity warnings from a failure."""
    if warnings:
        return 3

    return 0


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
        action = "export"
        payload = b""
        if ns.snapshot:
            snapshot = read_snapshot(ns.snapshot, report)
            if snapshot:
                action = "export-snapshot"
                payload = snapshot.encode()

        source.run("backend", action, data=payload, output=local)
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

    if ns.dry_run:
        assessment["Files eligible"] = f"{count:,}"
        assessment["Reclaimable space"] = report.bytes(amount)
    else:
        assessment["Files removed"] = f"{count:,}"
        assessment["Space reclaimed"] = report.bytes(amount)

    return Result(assessment, _integrity_exit_code(warnings))


def media_backfill_gallery(target: Endpoint, ns: argparse.Namespace) -> Result:
    target.identity()
    options = []
    label = "Derivatives generated"
    if ns.dry_run:
        options.append("--dry-run")
        label = "Derivatives needed"

    summary = json.loads(target.backend("backfill-gallery", b"", *options))
    failed = summary["failed"]

    return Result(
        {
            "Photos checked": f"{summary['checked']:,}",
            label: f"{summary['derivatives']:,}",
            "Photos requiring attention": f"{failed:,}",
        },
        _integrity_exit_code(bool(failed)),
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
        errors: list[str] = []
        with source.process("backend", "snapshot", errors=errors) as process:
            assert process.stdin is not None and process.stdout is not None
            try:
                line = process.stdout.readline()
                if not line:
                    process.wait()
                    detail = "Could not obtain a matched database snapshot."
                    if errors:
                        detail = errors[-1]

                    raise ValueError(detail)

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
        write_database_zip(
            local, dump, manifest, dump_size, report.update, source_environment=source.environment
        )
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


def restore_identity(operation: RestoreOperation) -> dict[str, str]:
    return {
        "Restore operation": operation.id,
        "Database": operation.target,
        "Staging database": operation.staged,
        "Planned predecessor": operation.previous,
    }


def recovery_command(target: Endpoint, operation: RestoreOperation) -> str:
    command = [
        "./scripts/db-restore.sh",
        "--reconcile",
        operation.id,
        "--to",
        target.environment,
        "--database",
        operation.target,
    ]
    if target.host:
        command.extend(("--ssh", target.host))

    return shlex.join(command)


def reconcile_restore(target: Endpoint, report: Reporter, operation: RestoreOperation) -> Result:
    details = restore_identity(operation)
    check = report.start("Reconciling the recorded database cutover")
    try:
        result = json.loads(
            target.backend("restore-reconcile", b"", operation.id, operation.target)
        )
    except KeyboardInterrupt:
        details["Next action"] = "Keep writes paused and retry reconciliation."

        return Result(details, 130, "Database restoration — reconciliation interrupted")
    except (OSError, ValueError):
        result = {"status": "unknown"}
    else:
        check.finish()
        for field, label in (
            ("active_oid", "Active database OID"),
            ("staging_oid", "Staging database OID"),
            ("predecessor_oid", "Predecessor database OID"),
        ):
            oid = result[field]

            if oid:
                details[label] = str(oid)
            else:
                details[label] = "Absent"
        if evidence := result["evidence"]:
            details["Dump SHA-256"] = evidence["dump_sha256"]
            details["Media inventory"] = evidence["inventory"]
            details["Backup schema"] = evidence["schema"]
            if evidence["rollback_protection"]:
                details["Rollback media protection"] = evidence["rollback_protection"]

        if result["cutover_in_progress"]:
            details["Cutover session"] = "Still running"
            if result["status"] == "verified":
                details["Prior verification"] = "Passed"

            details["Next action"] = (
                "Keep writes paused and retry reconciliation after the cutover exits."
            )

            return Result(details, 1, "Database restoration — destination cutover still running")

        if result.get("maintenance_hold"):
            details["Maintenance hold"] = "Owner release required before reopening services"

    match result["status"]:
        case "verified":
            media = result["evidence"]["media"]
            warnings = bool(media["missing"] or media["corrupt"])
            if warnings:
                report.message(
                    "Restored media requires attention. Run media cleanup in dry-run mode to inspect the active references.",
                    "warning",
                )

            details.update(
                {
                    "Database verification": "Passed (reconciled)",
                    "Media files verified": f"{media['valid']:,}",
                    "Media missing": f"{media['missing']:,}",
                    "Media corrupted": f"{media['corrupt']:,}",
                    "Rollback": "Previous database retained",
                }
            )
            if result.get("maintenance_hold"):
                details["Next action"] = (
                    "Keep writes paused. Follow the runbook to reconcile and release the destination hold."
                )

                return Result(
                    details, 1, "Database verified — destination maintenance hold remains"
                )

            return Result(details, _integrity_exit_code(warnings))
        case "switched":
            details["Active database"] = "Incoming database"
            details["Next action"] = (
                "Keep editorial writes paused. Check application health and active media, "
                "and retain the predecessor for rollback. Reconcile again if the cutover session is still running."
            )

            return Result(
                details, 1, "Database restoration — cutover succeeded, verification incomplete"
            )
        case "before-cutover":
            details["Active database"] = "Original database"
            details["Next action"] = (
                "Inspect the reported failure and retained staging database before a new restore."
            )

            return Result(details, 1, "Database restoration — failed before cutover")
        case _:
            details["Recovery"] = (
                "The active database may already have changed. Reconcile before repeating the restore."
            )
            if result.get("staging_oid") and not result.get("evidence"):
                details["Staging verification"] = "Cutover attempt has not been recorded"

            details["Next action"] = recovery_command(target, operation)

            return Result(details, 1, "Database restoration — outcome unknown")


def restore_source_environment(backup: DatabaseBackup, declared: str | None) -> str:
    if backup.source_environment is not None:
        if declared is not None and declared != backup.source_environment:
            raise ValueError("The supplied source environment differs from the backup metadata")

        return backup.source_environment

    if declared is None:
        raise ValueError(
            "This backup has no source environment. Supply --source-env local, dev or prod."
        )

    return declared


def database_restore(
    target: Endpoint,
    ns: argparse.Namespace,
    report: Reporter,
    database: str,
) -> Result:
    report.remaining = "Verify the backup and destination media before replacing the database"
    automatic_maintenance = target.standalone_restore and target.environment == "dev"
    if target.standalone_restore and not automatic_maintenance and not ns.dry_run:
        readiness = report.start("Checking the destination maintenance window")
        target.backend("check-maintenance")
        readiness.finish()

    with tempfile.TemporaryFile() as source, tempfile.TemporaryFile() as revision:
        opening = report.start("Reading the database ZIP metadata")
        with read_database_zip(ns.source) as (backup, archive):
            source_environment = restore_source_environment(backup, getattr(ns, "source_env", None))
            opening.finish()
            verify_dump(archive, backup, report.update, output=source)
            manifest = backup.manifest

        check = report.start("Checking the PostgreSQL dump and schema compatibility")
        contract = json.loads(target.backend("restore-schema"))
        supported = contract["schema"]
        if contract["database"] != database:
            raise ValueError("The selected database changed during preflight")
        if not ns.dry_run and contract.get("restore_protocol") != RESTORE_PROTOCOL:
            raise ValueError("Update the destination backend image before running a live restore")
        if not ns.dry_run and target.standalone_restore:
            target.backend("check-restore-hold")

        source.seek(0)
        target.pg(
            "pg_restore",
            "--data-only",
            "--schema=public",
            "--table=alembic_version",
            "--file=-",
            source=source,
            output=revision,
        )
        if revision.seek(0, os.SEEK_END) > 65536:
            raise ValueError("The PostgreSQL dump schema metadata exceeds its size limit")

        revision.seek(0)
        actual = dump_schema(revision.read())
        if actual != manifest.schema:
            raise ValueError(
                f"Backup manifest schema {manifest.schema} differs from PostgreSQL dump schema "
                f"{actual}. Destination supports {supported}. Create a new matched backup."
            )

        require_restore_schema(actual, supported)
        check.finish()
        preflight = json.loads(target.backend("probe", manifest.encode()))
        warnings = integrity_warning(preflight, report)
        preflight_details = {"Backup schema": actual, **restore_details(preflight, manifest)}
        preflight_details["Backup environment"] = source_environment
        sanitize = source_environment != target.environment
        if sanitize:
            preflight_details["Cross-environment cleanup"] = (
                "Reset credentials, operation logs, pending work and source automation in staging"
            )
            preflight_details["Destination map enrichment"] = (
                "Eligible overnight stays can be checked against the destination's public map provider"
            )

        if ns.dry_run:
            if contract.get("restore_protocol") != RESTORE_PROTOCOL:
                preflight_details["Live restore"] = "Requires an updated destination backend image"

            return Result(preflight_details, _integrity_exit_code(warnings))

        operation = RestoreOperation(uuid4().hex[:24], database)
        identity = {
            **restore_identity(operation),
            "Original database OID": str(contract["original_oid"]),
            "Dump SHA-256": backup.dump_sha256,
            "Media inventory": manifest.inventory_id,
        }
        if automatic_maintenance:
            preflight_details["DEV maintenance"] = (
                "Stop the backend and translation worker for cutover"
            )
            if sanitize:
                preflight_details["DEV restart"] = (
                    "Restart the prior services after verified cleanup and cutover"
                )
            else:
                preflight_details["DEV restart"] = (
                    "Keep services stopped after recovery until the owner reconciles archived state"
                )

        report.details(
            {**identity, **preflight_details, "Reconcile with": recovery_command(target, operation)}
        )
        report.confirm(
            f"restore {target.label} {database}",
            "This replaces the active database after the staged copy passes verification.",
        )
        try:
            report.remaining = "Load and verify the replacement database"
            prepare = report.start("Creating a staging database")
            target.pg(
                "createdb",
                "--maintenance-db=postgres",
                "--template=template0",
                "--",
                operation.staged,
            )
            prepare.finish()
            if sanitize:
                target.run("restrict-staging", operation.staged)

            restore = report.start("Restoring the PostgreSQL dump")
            source.seek(0)
            target.pg(
                "pg_restore",
                "--exit-on-error",
                "--no-owner",
                "--no-privileges",
                f"--dbname={operation.staged}",
                source=source,
            )
            restore.finish()
            if sanitize:
                cleanup = report.start(
                    "Removing source-environment credentials and operational state"
                )
                with (target.root / "scripts/preview-sanitize.sql").open("rb") as policy:
                    target.run("sanitize-restore", operation.staged, actual, source=policy)

                cleanup.finish()
        except (ValueError, OSError, KeyboardInterrupt) as error:
            code = 1
            if isinstance(error, KeyboardInterrupt):
                code = 130

            details = {
                **identity,
                "Cause": str(error) or "Interrupted by the operator.",
                "Next action": "Check the staging database before starting another restoration.",
            }
            if sanitize:
                details["Staging custody"] = (
                    "May contain private source data. Keep it isolated until owner cleanup."
                )

            return Result(
                details,
                code,
                "Database restoration — failed before cutover",
            )

    args = [operation.id]
    if target.standalone_restore:
        reopen = "recovery"
        if sanitize:
            reopen = "sanitized"

        args.extend((database, reopen, str(RESTORE_PROTOCOL)))

    report.remaining = "Verify the database cutover and its media"
    try:
        summary = json.loads(
            target.backend(
                "cutover",
                encode(
                    {
                        "manifest": json.loads(manifest.encode()),
                        "accepted": preflight,
                        "database": database,
                        "dump_sha256": backup.dump_sha256,
                        "original_oid": contract["original_oid"],
                        "cross_environment": sanitize,
                    }
                ),
                *args,
            )
        )
        integrity = summary["integrity"]
        rollback = summary["rollback_protection"]
        if not all(isinstance(integrity[key], list) for key in ("valid", "missing", "corrupt")):
            raise ValueError("Invalid verification response from the destination")
    except (ValueError, OSError, TypeError, KeyError, KeyboardInterrupt) as error:
        report.message(str(error) or "Interrupted by the operator.", "warning")
        result = reconcile_restore(target, report, operation)
        if automatic_maintenance:
            result.details["DEV service readiness"] = (
                "Unverified after loss of the cutover response"
            )
            if result.code in (0, 3):
                result.details["Next action"] = (
                    "Check the recorded DEV containers and maintenance hold before resuming writes."
                )
                result.title = "Database verified — DEV service readiness could not be verified"
                result.code = 1

        if isinstance(error, KeyboardInterrupt) or (
            isinstance(error, EndpointFailure) and error.code == 130
        ):
            result.code = 130

        return result

    if report.verbose:
        report.diagnostic(f"Rollback media protection: {rollback}")

    warnings = integrity_warning(integrity, report)
    details = {
        **identity,
        **restore_details(integrity, manifest),
        "Database verification": "Passed",
        "Rollback": "Previous database retained",
    }
    if summary.get("maintenance_hold"):
        details["Maintenance hold"] = "Owner release required before reopening services"

    match summary.get("services"):
        case "restart-failed":
            details["Next action"] = "Check DEV service health before resuming editorial writes."

            return Result(details, 1, "DEV service restart could not be verified")
        case "stopped":
            details["DEV services"] = "Kept offline for recovery review"
            details["Next action"] = (
                "Reconcile restored credentials, receipts, pending work and tracking before restarting DEV."
            )
        case "restarted":
            details["DEV services"] = "Previously running containers restarted and checked"

    return Result(details, _integrity_exit_code(warnings))


def restore_details(result: Mapping[str, Any], manifest: Manifest) -> dict[str, str]:
    return {
        "Media files verified": f"{len(result['valid']):,} / {len(manifest.files):,}",
        "Media missing": f"{len(result['missing']):,}",
        "Media corrupted": f"{len(result['corrupt']):,}",
    }


def interrupt(_signal: int, _frame: FrameType | None) -> None:
    raise KeyboardInterrupt


def main() -> int:
    parser = argparse.ArgumentParser(
        prog="./scripts/operations.sh",
        description=__doc__,
        epilog="Pass --help after an operation to see its source, destination and options.",
        formatter_class=argparse.RawTextHelpFormatter,
        allow_abbrev=False,
    )
    choices = "\n".join(
        f"  {key:22} {description}" for key, (_, description, _) in OPERATIONS.items()
    )
    parser.add_argument("operation", choices=OPERATIONS, metavar="OPERATION", help="\n" + choices)
    # Each operation owns its parser, including --help after the operation name.
    operation = parser.parse_args(sys.argv[1:2]).operation
    ns = arguments(operation, sys.argv[2:])
    name, _, _ = OPERATIONS[operation]
    root = Path(os.environ["KV_OPERATION_ROOT"])
    source_value = getattr(ns, "source", None)
    if not isinstance(source_value, (str, Path, type(None))):
        raise ValueError("Invalid source")

    for signal_ in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(signal_, interrupt)

    # OpenSSH can write prompts directly to the terminal between progress updates.
    with (
        Reporter(verbose=ns.verbose, ssh_prompts=bool(ns.ssh)) as report,
        operation_ssh_socket(ns.ssh) as control_path,
    ):
        if isinstance(source_value, str):
            source = Endpoint(root, source_value, ns.ssh, report, control_path=control_path)
        else:
            source = None

        if isinstance(ns.target, str):
            target = Endpoint(
                root,
                ns.target,
                ns.ssh,
                report,
                control_path=control_path,
                standalone_restore=operation == "db-restore" and ns.ssh is not None,
            )
        else:
            target = None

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
        elif operation == "db-restore" and ns.reconcile:
            fields["Mode"] = "Read-only reconciliation"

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
            if (
                operation == "db-restore"
                and isinstance(source_value, Path)
                and not source_value.is_file()
            ):
                raise ValueError(f"Database backup file not found: {source_value.absolute()}")

            database = ""
            if operation in {"db-dump", "db-restore"} and (endpoint := source or target):
                connection = report.start("Checking the selected database")
                if operation == "db-restore" and ns.database:
                    database = ns.database
                else:
                    database = endpoint.identity()

                connection.finish()
                fields["Database"] = database
                report.details({"Database": database})

            result = _dispatch(operation, ns, report, source, target, database, output)
        except Cancelled as error:
            report.summary(f"{name} cancelled", {"Reason": str(error)}, tone="warning")

            return 1
        except (OSError, ValueError, BadZipFile, EOFError) as error:
            if not shown:
                report.header(name, fields)

            reason = str(error)

            advice = (
                "Correct the reported problem and retry. Existing verified files can be reused."
            )
            if operation == "db-restore":
                advice = "Review the reported prerequisite and verify the backup and destination."

            report.failure(f"{name} did not complete", reason, advice)

            return 1
        except KeyboardInterrupt:
            if not shown:
                report.header(name, fields)

            advice = "Retry after checking the last completed stage."
            if operation == "db-restore":
                advice = "Review the last completed stage before proceeding."

            report.failure(f"{name} interrupted", "Interrupted by the operator.", advice)

            return 130

        status = _completion_status(result.code, dry_run=ns.dry_run)
        if "Archive" in result.details:
            fields.pop("Destination", None)

        report.summary(
            result.title or f"{name} {status}",
            {**fields, **result.details},
            tone={0: "success", 3: "warning"}.get(result.code, "error"),
        )

        return result.code


def _dispatch(
    operation: str,
    ns: argparse.Namespace,
    report: Reporter,
    source: Endpoint | None,
    target: Endpoint | None,
    database: str,
    output: Path | None,
) -> Result:
    if operation == "media-sync" and source and target:
        return media_sync(source, target, ns, report)
    if operation == "media-export" and source and output:
        return media_export(source, ns, report, output)
    if operation == "media-import" and target:
        return media_import(target, ns, report)
    if operation == "media-cleanup" and target:
        return media_cleanup(target, ns, report)
    if operation == "media-backfill-gallery" and target:
        return media_backfill_gallery(target, ns)
    if operation == "db-dump" and source and output:
        return database_dump(source, report, database, output)
    if operation == "db-restore" and target:
        if ns.reconcile:
            return reconcile_restore(target, report, RestoreOperation(ns.reconcile, database))

        return database_restore(target, ns, report, database)

    raise ValueError("Unsupported operation")


def _completion_status(code: int, *, dry_run: bool) -> str:
    if dry_run:
        if code:
            return "dry run completed with integrity warnings"

        return "dry run completed"

    if code:
        return "completed with integrity warnings"

    return "completed successfully"


if __name__ == "__main__":
    raise SystemExit(main())
