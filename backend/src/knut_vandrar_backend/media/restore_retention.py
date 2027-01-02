"""Owner-operated retention of verified predecessors in the active VPS cluster."""

from collections import Counter
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any

from sqlalchemy import URL, Connection, text

from knut_vandrar_backend.media.inventory import PINS
from knut_vandrar_backend.media.restore import RestoreEvidence, lock_cutover, maintenance
from knut_vandrar_backend.media.restore_identity import RestoreOperation
from knut_vandrar_backend.media.storage import DIGEST

RETAIN = 3


@dataclass(frozen=True)
class Database:
    name: str
    oid: int
    evidence: RestoreEvidence | None
    connected: bool
    protected: bool

    def predecessor(self, target: str) -> RestoreEvidence | None:
        evidence = self.evidence
        if (
            evidence is None
            or evidence.target != target
            or evidence.original_oid != self.oid
            or evidence.incoming_oid == self.oid
            or evidence.state != "verified"
            or type(evidence.position) is not int
            or evidence.position < 1
            or type(evidence.accepted) is not bool
            or not isinstance(evidence.operation, str)
            or self.name != f"kv_rollback_{evidence.operation}"
            or not isinstance(evidence.rollback_protection, str)
            or not evidence.rollback_protection.startswith("rollback-")
            or not DIGEST.fullmatch(evidence.rollback_protection.removeprefix("rollback-"))
        ):
            return None

        try:
            RestoreOperation(evidence.operation, target)
        except ValueError:
            return None

        return evidence


def catalog(db: Connection, target: str) -> dict[str, Database]:
    rows = db.execute(
        text("""
            SELECT d.datname, d.oid, shobj_description(d.oid, 'pg_database'),
                   EXISTS (SELECT FROM pg_stat_activity WHERE datid = d.oid),
                   d.datistemplate OR NOT d.datallowconn
            FROM pg_database AS d
            WHERE d.datname = :target OR starts_with(d.datname, 'kv_rollback_')
                                     OR starts_with(d.datname, 'kv_restore_')
            ORDER BY d.datname
        """),
        {"target": target},
    )

    return {
        name: Database(name, oid, RestoreEvidence.read(comment), connected, protected)
        for name, oid, comment, connected, protected in rows
    }


def next_position(db: Connection, target: str) -> int:
    positions = [0]
    for row in catalog(db, target).values():
        evidence = row.predecessor(target)
        if evidence and evidence.position is not None:
            positions.append(evidence.position)

    return max(positions) + 1


def active_verification(active: Database, evidence: RestoreEvidence) -> bool:
    return (
        not active.protected
        and active.oid == evidence.incoming_oid
        and active.evidence == replace(evidence, position=None, accepted=False)
        and isinstance(evidence.media, dict)
        and evidence.media.get("missing") == 0
        and evidence.media.get("corrupt") == 0
    )


def inventory(rows: dict[str, Database], target: str) -> dict[str, Any]:
    active = rows.get(target)
    staging = [name for name in rows if name.startswith("kv_restore_") and name != target]
    copies = [
        row for name, row in rows.items() if name.startswith("kv_rollback_") and name != target
    ]
    evidence = {row.name: row.predecessor(target) for row in copies}
    positions = Counter(record.position for record in evidence.values() if record)
    ordered = sorted(
        (
            (record.position or 0, name)
            for name, record in evidence.items()
            if record and positions[record.position] == 1
        ),
        reverse=True,
    )
    current = None
    if active and active.evidence:
        record = evidence.get(f"kv_rollback_{active.evidence.operation}")
        if record and active_verification(active, record):
            current = record

    active_restore = None
    accepted_active = False
    if current:
        active_restore = current.operation
        accepted_active = current.accepted
    ambiguous_order = any(count > 1 for count in positions.values())
    candidate = None
    if accepted_active and not staging and not ambiguous_order:
        for _, name in reversed(ordered[RETAIN:]):
            record = evidence[name]
            if record and record.accepted and not rows[name].connected and not rows[name].protected:
                candidate = name
                break

    predecessors = []
    retained = {name for _, name in ordered[:RETAIN]}
    for row in copies:
        record = evidence[row.name]
        if record is None or positions[record.position] > 1:
            status = "reconcile-provenance"
        elif not record.accepted:
            status = "awaiting-acceptance"
        elif row.name in retained:
            status = "retain"
        elif row.protected:
            status = "protected"
        elif row.connected:
            status = "connected"
        elif row.name == candidate:
            status = "next-to-retire"
        else:
            status = "deferred"

        operation_id = position = protection = None
        if record:
            operation_id = record.operation
            position = record.position
            protection = record.rollback_protection

        predecessors.append(
            {
                "database": row.name,
                "oid": row.oid,
                "operation": operation_id,
                "position": position,
                "rollback_protection": protection,
                "status": status,
            }
        )

    return {
        "database": target,
        "active_restore": active_restore,
        "active_accepted": accepted_active,
        "predecessors": predecessors,
        "staging": staging,
        "next_to_retire": candidate,
        "above_limit": max(0, len(copies) - RETAIN),
    }


def manage(url: URL, action: str, operation_id: str | None) -> dict[str, Any]:
    target = url.database or ""
    with maintenance(url) as db:
        if action == "inventory" and operation_id is None:
            return inventory(catalog(db, target), target)

        if action not in {"accept", "retire"} or operation_id is None:
            raise ValueError("Choose inventory, accept OPERATION, or retire OPERATION")

        operation = RestoreOperation(operation_id, target)
        lock_cutover(db, target)
        with db.begin():
            rows = catalog(db, target)
            row = rows.get(operation.previous)
            if row is None:
                raise ValueError("The named predecessor does not exist")
            record = row.predecessor(target)
            if record is None:
                raise ValueError("The named predecessor lacks verified restore evidence")

            if action == "accept":
                active = rows.get(target)
                if (
                    active is None
                    or not active_verification(active, record)
                    or operation.staged in rows
                ):
                    raise ValueError(
                        "Accept only the currently active restore with clean verification"
                    )

                db.exec_driver_sql("SET LOCAL synchronous_commit = on")
                replace(record, accepted=True).write(db, row.name)

                return {"accepted": operation_id, **inventory(catalog(db, target), target)}

            if inventory(rows, target)["next_to_retire"] != row.name:
                raise ValueError("This predecessor is not next to retire. Review a new inventory.")

        # PostgreSQL itself refuses a DROP with clients, including clients that arrived after
        # the inventory query. Keep the session lock and never use FORCE or IF EXISTS.
        db.execution_options(isolation_level="AUTOCOMMIT")
        db.exec_driver_sql("SET synchronous_commit = on")
        name = db.dialect.identifier_preparer.quote_identifier(row.name)
        db.exec_driver_sql(f"DROP DATABASE {name}")

        return {
            "retired": row.name,
            "rollback_protection_retained": record.rollback_protection,
            **inventory(catalog(db, target), target),
        }


def require_releasable_pins(db: Connection, target: str, root: Path, release: set[str]) -> None:
    for name, row in catalog(db, target).items():
        if name == target:
            continue
        record = row.predecessor(target)
        if record is None:
            raise ValueError(f"Reconcile {name} before releasing rollback media protections")
        if record.rollback_protection in release:
            raise ValueError(f"{name} still needs {record.rollback_protection}")
        if not (root / PINS / f"{record.rollback_protection}.json").is_file():
            raise ValueError(
                f"Restore the missing media protection for {name} before releasing pins"
            )
