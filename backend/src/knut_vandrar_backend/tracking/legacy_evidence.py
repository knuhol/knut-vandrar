"""Lossless file representation of imported observations without equivalent originals."""

import hashlib
import json
from datetime import datetime
from pathlib import Path

from knut_vandrar_backend.media.storage import file_key, media_path, publish_bytes
from knut_vandrar_backend.models.tracking import ImportedSource
from knut_vandrar_backend.tracking.garmin import Fix, utc


def encode_legacy_evidence(source: ImportedSource, fixes: list[Fix]) -> bytes:
    def line(value: object) -> str:
        return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))

    lines = [line({"version": 1, "source": source})]
    for fix in sorted(fixes, key=lambda value: (value.recorded_at, value.source_id)):
        lines.append(
            line(
                {
                    "source_id": fix.source_id,
                    "recorded_at": utc(fix.recorded_at).isoformat(),
                    "retrieved_at": utc(fix.retrieved_at).isoformat() if fix.retrieved_at else None,
                    "data": fix.data,
                }
            )
        )
    return ("\n".join(lines) + "\n").encode()


def store_legacy_evidence(root: Path, source: ImportedSource, fixes: list[Fix]) -> str:
    return publish_bytes(root, encode_legacy_evidence(source, fixes), kind="legacy-evidence")


def read_legacy_evidence(root: Path, source: ImportedSource, digest: str) -> list[Fix]:
    path = media_path(root, file_key(digest, kind="legacy-evidence"))
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError("Legacy tracking evidence checksum mismatch")
    lines = iter(raw.splitlines())
    if json.loads(next(lines, b"{}")) != {"version": 1, "source": source}:
        raise ValueError("Invalid legacy tracking evidence format")
    fixes = []
    for line in lines:
        row = json.loads(line)
        fixes.append(
            Fix(
                row["source_id"],
                datetime.fromisoformat(row["recorded_at"]),
                datetime.fromisoformat(row["retrieved_at"]) if row["retrieved_at"] else None,
                row["data"],
            )
        )
    return fixes
