"""Private record of the frozen Alpha generation. Never log the contents."""

import hashlib
import json
import subprocess
from dataclasses import asdict, dataclass, replace
from pathlib import Path
from typing import IO, Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Connection, Engine, text

from knut_vandrar_backend.media.restore_identity import dump_schema
from knut_vandrar_backend.media.storage import hash_stream
from knut_vandrar_backend.tracking.credentials import decrypt_password
from knut_vandrar_backend.translations.fields import FIELDS, STORES

from .catalogue import BETA, REVISION, TABLES
from .evidence import Evidence, capture_files, directory_chain, regular_file_at
from .media import KmlOrigin, capture_media
from .replay import check_replays
from .rows import Row, sequence_state, source_rows

type Digest = Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]
type Commit = Annotated[str, Field(pattern=r"^[a-f0-9]{40}$")]
type Reference = Annotated[str, Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$")]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, hide_input_in_errors=True)


class Origin(StrictModel):
    hike: UUID
    digest: Digest
    kind: Literal["original-kml", "recovered-kml"]
    lineage: Reference


class Inputs(StrictModel):
    """No connection strings, credentials, raw keys or editor content."""

    source: Reference
    target: Reference
    alpha_commit: Commit
    beta_commit: Commit
    config: Reference
    garmin_key_ref: Reference
    dotenvx_key_ref: Reference
    dump_sha256: Digest
    rows_sha256: Digest
    origins: tuple[Origin, ...]
    media: Path
    sessions: Path
    preview: Path
    replay: Path
    replay_runtime_root: Path
    archives: Path
    generation: Path

    @property
    def stores(self) -> dict[str, Path]:
        stores = {"media": self.media, "sessions": self.sessions}
        if self.sessions != self.preview:
            stores["preview"] = self.preview

        stores["replay"] = self.replay
        stores["archives"] = self.archives

        return stores


@dataclass(frozen=True, repr=False)
class Plan:
    source: Engine
    target: Engine
    inputs: Inputs
    approved: str = ""


def encoded(value: Any) -> bytes:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()


def identity(db: Connection, name: str) -> dict[str, Any]:
    row = (
        db.execute(
            text("""
        SELECT current_database() AS name, oid, current_schema() AS schema,
               (pg_control_system()).system_identifier::text AS cluster
        FROM pg_database WHERE datname=current_database()
    """)
        )
        .mappings()
        .one()
    )
    if row["name"] != name or row["schema"] != "public":
        raise ValueError("Database identity mismatch")
    if db.scalar(
        text("""
        SELECT EXISTS (
            SELECT FROM pg_namespace WHERE nspname NOT IN ('pg_catalog', 'information_schema', 'public')
                AND nspname NOT LIKE 'pg_toast%' AND nspname NOT LIKE 'pg_temp_%'
            UNION ALL SELECT FROM pg_largeobject_metadata
            UNION ALL SELECT FROM pg_event_trigger
        )
    """)
    ):
        raise ValueError("Unexpected database objects outside the application schema")
    if db.scalar(
        text("""
        SELECT EXISTS (
            SELECT FROM pg_stat_activity WHERE datname=current_database()
                AND pid <> pg_backend_pid() AND backend_type='client backend'
            UNION ALL SELECT FROM pg_prepared_xacts WHERE database=current_database()
        )
    """)
    ):
        raise ValueError("Database is not offline")

    return dict(row)


def _dump_data(stream: IO[bytes], table: str) -> bytes:
    # Extract only the two small historical tables. Never execute archive SQL.
    stream.seek(0)

    return subprocess.run(
        ["pg_restore", "--data-only", "--schema=public", "--table=" + table, "--file=-"],
        stdin=stream,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        check=True,
    ).stdout


ARCHIVED = "legacy_translation_configuration_snapshots"


def archived_profiles(db: Connection, dump: Path, digest: str) -> dict[str, Row]:
    """Compare native JSONB text, without parsing through floats or reordering glossary items."""
    with (
        directory_chain(dump.parent) as chain,
        regular_file_at(chain[-1], dump.name, dump.lstat()) as archive,
    ):
        if hash_stream(archive)[0] != digest:
            raise ValueError("Archive digest mismatch")
        if dump_schema(_dump_data(archive, "alembic_version")) != REVISION:
            raise ValueError("Historical archive revision mismatch")

        data = _dump_data(archive, ARCHIVED).replace(b"\r\n", b"\n")

    header = b"COPY public.legacy_translation_configuration_snapshots (profile_id, profile, glossary) FROM stdin;\n"
    if data.count(header) != 1:
        raise ValueError("Missing or repeated historical profile section")

    body, separator, _ = data.split(header)[1].partition(b"\\.\n")
    rows = {r.identity[0]: r for r in source_rows(db, ARCHIVED)}
    # UUID and JSONB text never contain literal control characters. COPY doubles backslashes.
    expected = [
        b"\t".join(str(v).encode().replace(b"\\", b"\\\\") for v in row.values.values())
        for row in rows.values()
    ]
    if not separator or not rows or sorted(body.splitlines()) != sorted(expected):
        raise ValueError("Archived profiles or ordered glossaries differ")

    return rows


def row_inventory(db: Connection) -> dict[str, Any]:
    tables = {}
    for name in TABLES:
        digest = hashlib.sha256()
        count = 0
        for row in source_rows(db, name):
            digest.update(encoded(row.values) + b"\n")
            count += 1

        tables[name] = {"count": count, "sha256": digest.hexdigest()}

    return tables


def database_digest(db: Connection, tables: dict[str, Any]) -> str:
    """Bind all source rows and both sequence fields to an independently retained restore."""

    return hashlib.sha256(encoded([REVISION, sequence_state(db), tables])).hexdigest()


def inventory(db: Connection, inputs: Inputs) -> dict[str, tuple[Evidence, ...]]:
    origins = {(o.hike, o.digest): KmlOrigin(o.kind, o.lineage) for o in inputs.origins}
    if len(origins) != len(inputs.origins):
        raise ValueError("Duplicate KML classification")

    files = {"media": capture_media(db, inputs.media, origins)}
    classes = {
        "sessions": "session-preview",
        "preview": "session-preview",
        "replay": "live-and-replay",
        "archives": "external-archives",
    }
    for name, kind in classes.items():
        if name not in inputs.stores:
            continue
        # Include every observed file, even WAL sidecars and detached predecessor sets.
        captured = []
        for item in capture_files(inputs.stores[name], name, ()):
            evidence_class = kind
            if name == "archives" and item.relative_name == "alpha.dump":
                evidence_class = "db-recovery-set"

            captured.append(
                replace(
                    item,
                    evidence_class=evidence_class,
                    role="frozen-copy",
                    lineage=inputs.alpha_commit,
                )
            )

        files[name] = tuple(captured)

    if not any(
        item.relative_name == "alpha.dump" and item.sha256 == inputs.dump_sha256
        for item in files["archives"]
    ):
        raise ValueError("Archive digest mismatch")

    return files


def check_owners(db: Connection) -> None:
    """Resolve current cross-table identities. Retired jobs and history retain their original IDs."""
    if db.scalar(
        text("""
        SELECT EXISTS (
            SELECT FROM hike_import_operations
            WHERE outcome->>'id' IS DISTINCT FROM hike_id::text
        )
    """)
    ):
        raise ValueError("hike_import_operations/outcome")

    for relation, query in (
        ("field_translations", "SELECT field_type, owner_id FROM field_translations"),
        (
            "translation_source_revisions",
            "SELECT field_type, owner_id FROM translation_source_revisions",
        ),
        (
            "translation_jobs",
            """
            SELECT field_type, entity_id AS owner_id FROM translation_jobs
            WHERE status IN ('queued','running')
        """,
        ),
    ):
        active = set(db.scalars(text(f"SELECT DISTINCT field_type FROM ({query}) current_fields")))
        if active - FIELDS.keys():
            raise ValueError(f"{relation}/field_type")

        for owner, store in STORES.items():
            fields = [key for key in active if FIELDS[key].owner == owner]
            if not fields:
                continue

            table = store.owner.__tablename__
            if table not in TABLES:
                raise ValueError(f"{relation}/field_type")
            if db.scalar(
                text(f"""
                SELECT EXISTS (
                    SELECT FROM ({query}) f LEFT JOIN "{table}" t ON t.id=f.owner_id
                    WHERE f.field_type = ANY(:fields) AND t.id IS NULL
                )
            """),
                {"fields": fields},
            ):
                raise ValueError(f"{relation}/owner_id")
            if relation == "translation_jobs" and db.scalar(
                text("""
                SELECT EXISTS (
                    SELECT FROM translation_jobs WHERE status IN ('queued','running')
                    AND field_type = ANY(:fields) AND entity_type <> :owner
                )
            """),
                {"fields": fields, "owner": owner},
            ):
                raise ValueError("translation_jobs/entity_type")


def capture(
    db: Connection, target: Connection, inputs: Inputs
) -> tuple[bytes, dict[str, tuple[Evidence, ...]]]:
    source_id = identity(db, inputs.source)
    target_id = identity(target, inputs.target)
    if source_id["cluster"] != target_id["cluster"] or source_id["oid"] == target_id["oid"]:
        raise ValueError("Expected distinct databases on one isolated cluster")

    decrypt_password(db.scalar(text("SELECT password_ciphertext FROM garmin_settings WHERE id=1")))
    check_owners(db)
    tables = row_inventory(db)
    if database_digest(db, tables) != inputs.rows_sha256:
        raise ValueError("Restored database does not match the retained source fingerprint")

    files = inventory(db, inputs)
    check_replays(db, inputs.replay, inputs.replay_runtime_root)
    profiles = archived_profiles(db, inputs.archives / "alpha.dump", inputs.dump_sha256)
    manifest = {
        "format": "knut-vandrar-offline-transfer",
        "version": 1,
        "from": REVISION,
        "to": BETA,
        "inputs": inputs.model_dump(mode="json"),
        "source": source_id,
        "target": target_id,
        "sequence": sequence_state(db),
        "tables": tables,
        "profiles": sorted(profiles),
        "files": {name: [asdict(item) for item in records] for name, records in files.items()},
    }
    # Keep the format marker first for the streaming disclosure guard, even for large records.
    return json.dumps(manifest, separators=(",", ":"), ensure_ascii=False).encode(), files
