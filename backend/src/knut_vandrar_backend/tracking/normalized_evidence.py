"""Lossless file representation of imported observations without equivalent originals."""

import hashlib
import json
from datetime import datetime
from pathlib import Path

from knut_vandrar_backend.media.storage import file_key, media_path
from knut_vandrar_backend.models.tracking import ImportedSource
from knut_vandrar_backend.tracking.garmin import Fix


def read_normalized_evidence(root: Path, source: ImportedSource, digest: str) -> list[Fix]:
    path = media_path(root, file_key(digest, kind="legacy-evidence"))
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError("Normalized tracking evidence checksum mismatch")

    lines = iter(raw.splitlines())
    if json.loads(next(lines, b"{}")) != {"version": 1, "source": source}:
        raise ValueError("Invalid normalized tracking evidence format")

    fixes = []
    for line in lines:
        row = json.loads(line)
        source_id = row["source_id"]
        recorded_at = datetime.fromisoformat(row["recorded_at"])
        retrieved_at = None
        if row["retrieved_at"]:
            retrieved_at = datetime.fromisoformat(row["retrieved_at"])

        fixes.append(Fix(source_id, recorded_at, retrieved_at, row["data"]))

    return fixes
