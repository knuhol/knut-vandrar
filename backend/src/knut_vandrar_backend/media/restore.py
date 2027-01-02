"""PostgreSQL restore identity, schema checks and read-only cutover reconciliation."""

import json
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import asdict, dataclass
from typing import Any, Literal

from sqlalchemy import URL, Connection, text

from knut_vandrar_backend.database.session import create_database_engine
from knut_vandrar_backend.media.restore_identity import RestoreOperation

RESTORE_LOCK = 0x4B565244
MARKER = "knut-vandrar restore v1 "


def databases(db: Connection, operation: RestoreOperation) -> dict[str, tuple[int, str | None]]:
    rows = db.execute(
        text("""
            SELECT datname, oid, shobj_description(oid, 'pg_database')
            FROM pg_database WHERE datname IN (:target, :staged, :previous)
        """),
        {"target": operation.target, "staged": operation.staged, "previous": operation.previous},
    )

    return {name: (oid, comment) for name, oid, comment in rows}


@dataclass(frozen=True)
class RestoreEvidence:
    operation: str
    target: str
    original_oid: int
    incoming_oid: int
    dump_sha256: str
    inventory: str
    schema: str
    state: Literal["started", "switched", "verified"] = "started"
    rollback_protection: str | None = None
    media: dict[str, int] | None = None
    position: int | None = None
    accepted: bool = False

    def write(self, db: Connection, name: str) -> None:
        fields = asdict(self)
        if self.position is None:
            # Keep the existing active/staging marker readable by older restore images.
            del fields["position"], fields["accepted"]

        payload = MARKER + json.dumps(fields, sort_keys=True)
        literal = db.execute(
            text("SELECT quote_literal(:payload)"), {"payload": payload}
        ).scalar_one()
        identifier = db.dialect.identifier_preparer.quote_identifier(name)
        db.exec_driver_sql(f"COMMENT ON DATABASE {identifier} IS {literal}")

    @classmethod
    def read(cls, comment: str | None) -> "RestoreEvidence | None":
        if comment and comment.startswith(MARKER):
            try:
                return cls(**json.loads(comment.removeprefix(MARKER)))
            except (TypeError, ValueError):
                pass

        return None


@contextmanager
def maintenance(url: URL) -> Iterator[Connection]:
    engine = create_database_engine(url.set(database="postgres"))
    try:
        with engine.connect() as db:
            yield db
    finally:
        # The cutover session lock must never be returned to a reusable pool.
        engine.dispose()


def lock_cutover(db: Connection, target: str) -> None:
    with db.begin():
        db.execute(
            text("SELECT pg_advisory_lock(:namespace, hashtext(:target))"),
            {"namespace": RESTORE_LOCK, "target": target},
        )


def _database_oid(database: tuple[int, str | None] | None) -> int | None:
    if database is None:
        return None

    return database[0]


def reconcile(url: URL, operation: RestoreOperation) -> dict[str, Any]:
    """Report only a cutover state that the stored marker and database identities support."""
    with maintenance(url) as db, db.begin():
        db.exec_driver_sql("SET TRANSACTION READ ONLY")
        settled = db.execute(
            text("SELECT pg_try_advisory_xact_lock_shared(:namespace, hashtext(:target))"),
            {"namespace": RESTORE_LOCK, "target": operation.target},
        ).scalar_one()
        observed = databases(db, operation)

    active = observed.get(operation.target)
    staged = observed.get(operation.staged)
    previous = observed.get(operation.previous)
    status = "unknown"
    evidence = None
    for row in (active, staged):
        marker = None
        if row:
            marker = RestoreEvidence.read(row[1])
        if marker and marker.operation == operation.id and marker.target == operation.target:
            evidence = marker
            break
    if evidence:
        if (
            settled
            and evidence.state == "started"
            and active
            and active[0] == evidence.original_oid
            and staged
            and staged[0] == evidence.incoming_oid
            and not previous
        ):
            status = "before-cutover"
        elif (
            evidence.state in {"switched", "verified"}
            and active
            and active[0] == evidence.incoming_oid
            and previous
            and previous[0] == evidence.original_oid
            and not staged
        ):
            status = evidence.state

    details = None
    if evidence:
        details = asdict(evidence)

    return {
        "status": status,
        "active_oid": _database_oid(active),
        "staging_oid": _database_oid(staged),
        "predecessor_oid": _database_oid(previous),
        "cutover_in_progress": not settled,
        "evidence": details,
    }
