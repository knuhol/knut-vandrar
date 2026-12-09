"""Verify and move imported observations off PostgreSQL in an offline cutover."""

import argparse
import hashlib
import json
import unicodedata
from datetime import UTC, datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any, cast
from uuid import UUID

from alembic.config import Config
from sqlalchemy import delete, func, select, text
from sqlalchemy.engine import CursorResult, make_url
from sqlalchemy.orm import Session, attributes

from alembic import command
from knut_vandrar_backend.hikes.lifecycle import TERMINAL, hike_zone
from knut_vandrar_backend.hikes.reconcile import HikeEvidence, selected_route
from knut_vandrar_backend.media.storage import MediaKind, file_key, media_path, publish_bytes
from knut_vandrar_backend.media.transactions import protect_transaction
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tracking import (
    GarminPoint,
    HikeLegacyEvidence,
    HikeMapShareFile,
    HikeRecordedFile,
    ImportedSource,
)
from knut_vandrar_backend.tracking.discovery import lock_tracking
from knut_vandrar_backend.tracking.garmin import Fix, parse_kml_import, utc
from knut_vandrar_backend.tracking.imported_evidence import ImportedInputs, mapshare_fixes
from knut_vandrar_backend.tracking.legacy_evidence import (
    read_legacy_evidence,
    store_legacy_evidence,
)
from knut_vandrar_backend.tracking.recordings import (
    recorded_files,
    recorded_fixes,
    stored_recordings,
)

PREPARED = "062_file_tracking_evidence"
HEAD = "063_live_tracking_only"
PUBLISHED_FILES: tuple[tuple[str, MediaKind], ...] = (
    ("recovered_digest", "mapshare"),
    ("legacy_digest", "legacy-evidence"),
)
RECOVERED_KML = {
    UUID("ccdc51f5-89d8-4eec-bb91-a97cb7813cb6"): (
        "bergslagsleden.kml",
        "c3962fb88023976e045a67379f4ce3ac3d903cb6e9ab5236d9f9c93bb80db155",
    ),
    UUID("8275df26-f78b-45bb-8638-afee0da03c7e"): (
        "bruksleden.kml",
        "a835f77deaab0f2ea26f1fb40411cf1780f8b94de1244b7e4dd7f0a3a0d62f26",
    ),
    UUID("7dc423ea-ea1b-4423-b4d3-afc3cf15eff7"): (
        "sörmlandsleden.kml",
        "c1b223fdb17798610fa4459c97f1739e86b4f28083c44a2cd9ac1a3ed3770389",
    ),
}


def old_fixes(db: Session, hike: Hike, role: ImportedSource) -> list[Fix]:
    return [
        Fix(row.source_id, utc(row.recorded_at), utc(row.retrieved_at), row.data)
        for row in db.scalars(
            select(GarminPoint)
            .where(GarminPoint.hike_id == hike.id, GarminPoint.source == role)
            .order_by(GarminPoint.recorded_at, GarminPoint.source_id)
        )
    ]


def verified_file(path: Path, expected: str) -> bytes:
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != expected:
        raise ValueError(f"Evidence checksum mismatch: {path.name}")
    return raw


def preserve_legacy(
    db: Session, hike: Hike, root: Path, role: ImportedSource, fixes: list[Fix]
) -> str:
    digest = store_legacy_evidence(root, role, fixes)
    if read_legacy_evidence(root, role, digest) != fixes:
        raise ValueError(f"Legacy evidence readback mismatch for {hike.id}, {role}")
    db.merge(HikeLegacyEvidence(hike_id=hike.id, source=role, digest=digest))
    return digest


def verify_recorded(
    db: Session, hike: Hike, root: Path, staging: Path, inputs: ImportedInputs, fixes: list[Fix]
) -> dict[str, object]:
    files = recorded_files(db, hike.id)
    parts = stored_recordings(db, hike.id, root, files)
    for row, part in zip(files, parts, strict=True):
        if row.digest != part.digest:
            raise ValueError(f"Recording checksum mismatch for {hike.id}, {row.filename}")
        row.first_at = part.first_at
        row.point_count = part.point_count
    inputs.recorded = parts
    regenerated = recorded_fixes(parts)
    if not fixes and regenerated:
        raise ValueError(f"Timed recordings without historical recorded evidence for {hike.id}")
    inputs.timed["recorded"] = fixes
    report: dict[str, object] = {
        "hike_id": str(hike.id),
        "source": "recorded",
        "observations": len(fixes),
        "files": len(parts),
        "segments": sum(len(part.segments) for part in parts),
    }
    if fixes != regenerated:
        report["legacy_digest"] = preserve_legacy(db, hike, staging, "recorded", fixes)
    return report


def verify_mapshare(
    db: Session,
    hike: Hike,
    root: Path,
    staging: Path,
    recovered: dict[str, Path],
    inputs: ImportedInputs,
    fixes: list[Fix],
) -> dict[str, object]:
    saved = db.get(HikeMapShareFile, hike.id)
    recovery = RECOVERED_KML.get(hike.id) if fixes and saved is None else None
    raw = None
    inputs.timed["mapshare"] = fixes
    report: dict[str, object] = {
        "hike_id": str(hike.id),
        "source": "mapshare",
        "observations": len(fixes),
    }
    if saved is not None:
        raw = verified_file(media_path(root, file_key(saved.digest, kind="mapshare")), saved.digest)
    elif recovery:
        filename, digest = recovery
        if filename not in recovered:
            raise ValueError(f"Recovered KML is required: {filename}")
        raw = verified_file(recovered[filename], digest)
    else:
        report["legacy_digest"] = preserve_legacy(db, hike, staging, "mapshare", fixes)
        return report

    retrieved = fixes[0].retrieved_at if fixes else None
    parsed, duplicates = parse_kml_import(raw, retrieved)
    regenerated = mapshare_fixes(parsed)
    if not fixes and regenerated:
        raise ValueError(f"Original KML without historical MapShare evidence for {hike.id}")
    if regenerated != fixes:
        if recovery:
            raise ValueError(f"Recovered KML differs from historical evidence: {recovery[0]}")
        report["legacy_digest"] = preserve_legacy(db, hike, staging, "mapshare", fixes)
    if recovery:
        filename, digest = recovery
        if publish_bytes(staging, raw, kind="mapshare") != digest:
            raise ValueError(f"Staged KML digest differs: {filename}")
        saved = HikeMapShareFile(hike_id=hike.id, filename=filename, digest=digest)
        db.add(saved)
        report["recovered_digest"] = digest
    if saved is not None:
        saved.retrieved_at = retrieved
        saved.duplicates = duplicates
    return report


def shadow_candidates(
    db: Session, hike: Hike, root: Path, inputs: ImportedInputs, roles: set[ImportedSource]
) -> None:
    db.flush()
    evidence = HikeEvidence(db, hike, datetime.now(UTC), root=root, inputs=inputs, force=True)
    route = selected_route(db, hike, root=root)
    zone = hike_zone(hike) if hike.status in TERMINAL else None
    for role in sorted(roles):
        source = evidence.imported(role)
        _ = source.summary
        if route:
            source.crossings(route)
        if zone:
            source.nights(zone, evidence.now)
    # Candidate metadata is not an edit of the historical record or its publication revision.
    attributes.flag_modified(hike, "updated_at")
    db.flush()


def migrate_sources(
    db: Session, root: Path, staging: Path, recovered: dict[str, Path]
) -> list[dict[str, object]]:
    by_hike: dict[UUID, set[ImportedSource]] = {}
    groups = db.execute(
        select(GarminPoint.hike_id, GarminPoint.source)
        .where(GarminPoint.source != "live")
        .distinct()
    )
    for hike_id, role in groups:
        if role not in ("recorded", "mapshare"):
            raise ValueError(f"Unknown imported observation source: {role}")
        by_hike.setdefault(hike_id, set()).add(role)
    for role, table in (("recorded", HikeRecordedFile), ("mapshare", HikeMapShareFile)):
        for hike_id in db.scalars(select(table.hike_id).distinct()):
            by_hike.setdefault(hike_id, set()).add(cast(ImportedSource, role))

    report = []
    for hike_id, roles in sorted(by_hike.items()):
        hike = db.get_one(Hike, hike_id, with_for_update=True)
        inputs = ImportedInputs()
        if "recorded" in roles:
            report.append(
                verify_recorded(db, hike, root, staging, inputs, old_fixes(db, hike, "recorded"))
            )
        if "mapshare" in roles:
            report.append(
                verify_mapshare(
                    db, hike, root, staging, recovered, inputs, old_fixes(db, hike, "mapshare")
                )
            )
        shadow_candidates(db, hike, root, inputs, roles)
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", required=True, help="Explicit PostgreSQL database URL")
    parser.add_argument("--media", type=Path, required=True, help="Matching media root")
    parser.add_argument("--recovered-dir", type=Path, help="Directory holding the verified exports")
    parser.add_argument("--apply", action="store_true", help="Commit the verified cutover")
    args = parser.parse_args()
    root = args.media.resolve(strict=True)
    recovered = (
        {unicodedata.normalize("NFC", path.name): path for path in args.recovered_dir.iterdir()}
        if args.recovered_dir
        else {}
    )
    from sqlalchemy import create_engine

    engine = create_engine(make_url(args.database))
    config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    config.set_main_option("script_location", str(Path(__file__).resolve().parents[1] / "alembic"))
    with (
        TemporaryDirectory(prefix="tracking-evidence-") as temporary,
        engine.connect() as connection,
        connection.begin() as transaction,
    ):
        staging = Path(temporary)
        revision = connection.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
        if revision == HEAD:
            print(json.dumps({"applied": False, "already_migrated": True}))
            return
        if revision not in ("061_mapshare_import_file", PREPARED):
            raise ValueError("Restore a matching KV-55 revision 061 or 062 database first")
        config.attributes["connection"] = connection
        with Session(bind=connection, autoflush=False) as db:
            lock_tracking(db)
            protect_transaction(db, root)
            command.upgrade(config, PREPARED)
            # Guard old writers through the last verification and the live-only constraint.
            connection.execute(text("LOCK TABLE garmin_points IN ACCESS EXCLUSIVE MODE"))
            live_before = db.scalar(
                select(func.count()).select_from(GarminPoint).where(GarminPoint.source == "live")
            )
            report = migrate_sources(db, root, staging, recovered)
            cleanup = cast(
                CursorResult[Any],
                db.execute(delete(GarminPoint).where(GarminPoint.source != "live")),
            )
            if cleanup.rowcount != sum(int(str(row["observations"])) for row in report):
                raise ValueError(
                    "Verified imported observation count differs from retirement count"
                )
            command.upgrade(config, HEAD)
            live_after = db.scalar(select(func.count()).select_from(GarminPoint))
            if live_after != live_before:
                raise ValueError(
                    "Live observation count changed during imported evidence migration"
                )
            if args.apply:
                for row in report:
                    for column, kind in PUBLISHED_FILES:
                        if isinstance(digest := row.get(column), str):
                            key = file_key(digest, kind=kind)
                            raw = verified_file(media_path(staging, key), digest)
                            publish_bytes(root, raw, kind=kind)
                            verified_file(media_path(root, key), digest)
                transaction.commit()
            else:
                transaction.rollback()
    print(json.dumps({"applied": args.apply, "live_observations": live_after, "sources": report}))


if __name__ == "__main__":
    main()
