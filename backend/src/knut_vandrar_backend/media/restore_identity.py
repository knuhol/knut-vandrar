"""Restore identities and schema checks shared by the operator and deployment."""

import re
from dataclasses import dataclass

REVISION = rb"[a-zA-Z0-9_]{1,32}"
RESTORE_PROTOCOL = 2


def require_restore_schema(incoming: str, supported: str) -> None:
    if incoming != supported:
        raise ValueError(
            f"Backup schema {incoming} is incompatible with destination schema {supported}. "
            "Use the historical application supporting the backup revision or migrate a "
            "separate restored copy through a supported upgrade path and create a new backup."
        )


def dump_schema(sql: bytes) -> str:
    # pg_dump uses COPY for table data. Extract only alembic_version, never execute dump SQL.
    sections = list(
        re.finditer(
            rb"(?m)^COPY public\.alembic_version \(version_num\) FROM stdin;\n(.*?)^\\\.$",
            sql.replace(b"\r\n", b"\n"),
            re.DOTALL,
        )
    )
    if len(sections) != 1 or re.fullmatch(REVISION + rb"\n", sections[0][1]) is None:
        raise ValueError("The PostgreSQL dump must contain exactly one valid Alembic revision")

    return sections[0][1].strip().decode("ascii")


@dataclass(frozen=True)
class RestoreOperation:
    id: str
    target: str

    def __post_init__(self) -> None:
        if re.fullmatch(r"[a-f0-9]{24}", self.id) is None:
            raise ValueError("Invalid restore operation identifier")
        if not self.target or self.target in {"postgres", "template0", "template1"}:
            raise ValueError("Refusing to replace a maintenance database")

    @property
    def staged(self) -> str:
        return f"kv_restore_{self.id}"

    @property
    def previous(self) -> str:
        return f"kv_rollback_{self.id}"
