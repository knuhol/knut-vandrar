"""Rotate verified predecessors after a completed VPS restore."""

import fcntl
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import URL, Connection, text
from sqlalchemy.exc import SQLAlchemyError

from knut_vandrar_backend.media.restore import MARKER, RestoreEvidence, lock_cutover, maintenance
from knut_vandrar_backend.media.restore_identity import RestoreOperation

RETAIN = 3


@dataclass(frozen=True)
class RestoreDatabase:
    oid: int
    comment: str | None
    connected: bool
    protected: bool


def _catalog(db: Connection, target: str) -> dict[str, RestoreDatabase]:
    rows = db.execute(
        text("""
            SELECT d.datname, d.oid, shobj_description(d.oid, 'pg_database'),
                   EXISTS (SELECT FROM pg_stat_activity WHERE datid = d.oid),
                   d.datistemplate OR NOT d.datallowconn
            FROM pg_database AS d
            WHERE d.datname = :target OR starts_with(d.datname, 'kv_rollback_')
                                     OR starts_with(d.datname, 'kv_restore_')
        """),
        {"target": target},
    )

    return {
        name: RestoreDatabase(oid, comment, connected, protected)
        for name, oid, comment, connected, protected in rows
    }


def _verified_predecessors(
    rows: dict[str, RestoreDatabase], completed: RestoreOperation
) -> list[str]:
    current = rows.get(completed.target)
    if current is None or current.protected:
        raise ValueError("The active restore database is unavailable or protected.")
    if any(name.startswith("kv_restore_") for name in rows):
        raise ValueError("Staging copies need owner reconciliation.")

    predecessors: list[str] = []
    seen_oids = {current.oid}
    # The comment stays on a database when it becomes a predecessor in a later cutover.
    # Starting with the active restore, each marker names and identifies the next older copy.
    while current.comment and current.comment.startswith(MARKER):
        marker = RestoreEvidence.read(current.comment)
        if (
            marker is None
            or marker.target != completed.target
            or marker.incoming_oid != current.oid
            or marker.state != "verified"
            or not isinstance(marker.media, dict)
            or marker.media.get("missing") != 0
            or marker.media.get("corrupt") != 0
            or not isinstance(marker.operation, str)
        ):
            raise ValueError("Restore evidence is incomplete or could not be verified.")

        if not predecessors and marker.operation != completed.id:
            raise ValueError("Restore evidence does not match the completed operation.")

        previous_name = RestoreOperation(marker.operation, completed.target).previous
        previous = rows.get(previous_name)
        if previous is None:
            # After an older predecessor has been retired, the last retained marker still names it.
            break
        if previous.oid != marker.original_oid or previous.oid in seen_oids:
            raise ValueError("Restore evidence does not match the predecessor database identities.")

        predecessors.append(previous_name)
        seen_oids.add(previous.oid)
        current = previous

    if not predecessors:
        raise ValueError("The completed restore has no verified predecessor.")
    if {name for name in rows if name.startswith("kv_rollback_")} != set(predecessors):
        raise ValueError("Unlinked rollback databases need owner reconciliation.")

    return predecessors


def _retire_excess(url: URL, completed: RestoreOperation) -> tuple[list[str], str | None]:
    retired: list[str] = []
    try:
        with maintenance(url) as db:
            lock_cutover(db, completed)
            db.execution_options(isolation_level="AUTOCOMMIT")
            db.exec_driver_sql("SET synchronous_commit = on")
            rows = _catalog(db, completed.target)
            predecessors = _verified_predecessors(rows, completed)
            for name in reversed(predecessors[RETAIN:]):
                row = rows[name]
                if row.connected or row.protected:
                    return retired, f"{name} has live clients or is protected."

                # The engine refuses DROP with clients, including new ones after the catalog read.
                identifier = db.dialect.identifier_preparer.quote_identifier(name)
                try:
                    db.exec_driver_sql(f"DROP DATABASE {identifier}")
                except SQLAlchemyError:
                    return (
                        retired,
                        f"PostgreSQL could not retire {name}. Review the retained copies.",
                    )

                retired.append(name)
    except ValueError as error:
        return retired, str(error)
    except SQLAlchemyError:
        return retired, "Could not verify the predecessor catalog. Review the retained copies."

    return retired, None


def rotate(
    url: URL, completed: RestoreOperation, state_dir: Path, environment: str
) -> tuple[list[str], str | None]:
    try:
        with (state_dir / f"{environment}.lock").open("rb") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            try:
                (state_dir / f"{environment}.restore").lstat()
            except FileNotFoundError:
                return _retire_excess(url, completed)

            return [], "A maintenance hold needs owner reconciliation."
    except BlockingIOError:
        return [], "A deployment or restore acquired the lock before rotation."
    except OSError:
        return [], "Could not verify the deployment lock and hold state."
