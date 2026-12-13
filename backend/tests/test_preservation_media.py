from dataclasses import dataclass, replace
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from uuid import UUID

import pytest
from PIL import Image
from sqlalchemy import Connection, Engine, text

from knut_vandrar_backend.media.storage import publish_bytes
from scripts.preservation import media
from scripts.preservation.catalogue import REVISION
from scripts.preservation.evidence import Evidence, compare_evidence
from scripts.preservation.media import KmlOrigin, capture_media
from scripts.preservation.rows import source_snapshot

HIKE = UUID(int=1)
NEIGHBOR = UUID(int=2)
PHOTO = UUID(int=3)
LOCATION = UUID(int=4)
COLLECTION = UUID(int=5)
ROUTE = UUID(int=6)
OTHER_PHOTO = UUID(int=7)


@dataclass
class Store:
    engine: Engine
    root: Path
    kml: str

    @property
    def origins(self) -> dict[tuple[UUID, str], KmlOrigin]:
        return {
            (HIKE, self.kml): KmlOrigin("recovered-kml", "matched-recovery-report"),
            (NEIGHBOR, self.kml): KmlOrigin("original-kml", "matched-original-upload"),
        }

    def capture(self) -> tuple[Evidence, ...]:
        with source_snapshot(self.engine) as db:
            return capture_media(db, self.root, self.origins)


def raster(width: int, codec: str) -> bytes:
    buffer = BytesIO()
    Image.new("RGB", (width, 4), color="green").save(buffer, format=codec)

    return buffer.getvalue()


@pytest.fixture
def store(alpha_postgres: Engine, tmp_path: Path) -> Store:
    return make_store(alpha_postgres, tmp_path)


def make_store(alpha_postgres: Engine, tmp_path: Path) -> Store:
    engine = alpha_postgres
    root = tmp_path / "matched-media"
    root.mkdir()
    original = publish_bytes(root, raster(34, "PNG"))
    thumb = publish_bytes(root, raster(7, "WEBP"))
    fullscreen = publish_bytes(root, raster(29, "WEBP"))
    responsive = publish_bytes(root, raster(13, "WEBP"))
    gpx = publish_bytes(root, b"<gpx/>", kind="tracks")
    kml = publish_bytes(root, b"<kml/>", kind="mapshare")
    normalized = publish_bytes(root, b'{"id":"test-fix"}\n', kind="legacy-evidence")
    # Historical rows use the frozen column names and never import the Beta ORM.
    logo = b'<svg xmlns="http://www.w3.org/2000/svg"/>'
    with engine.begin() as db:
        for photo_id, hike_id, position in [(PHOTO, HIKE, 2), (OTHER_PHOTO, NEIGHBOR, 8)]:
            db.execute(
                text("""
                INSERT INTO hikes (id, status, initial_status)
                VALUES (:id, 'planned', 'planned')
            """),
                {"id": hike_id},
            )
            db.execute(
                text("""
                INSERT INTO hike_photos (id, hike_id, sort_order, featured_slot, original_type,
                    digest, thumbnail_sha256, fullscreen_sha256, width, height)
                VALUES (:photo, :hike, :position, 1, 'image/png', :original, :thumb, :full, 29, 4)
            """),
                {
                    "photo": photo_id,
                    "hike": hike_id,
                    "position": position,
                    "original": original,
                    "thumb": thumb,
                    "full": fullscreen,
                },
            )
            db.execute(
                text("""
                INSERT INTO hike_mapshare_files (hike_id, filename, digest)
                VALUES (:hike, 'same.kml', :kml)
            """),
                {"hike": hike_id, "kml": kml},
            )

        db.execute(
            text("""
            INSERT INTO hiking_locations (id) VALUES (:location);
            INSERT INTO location_logos (location_id, content_type, content, sha256)
                VALUES (:location, 'image/svg+xml', :logo, :logo_digest);
            INSERT INTO track_collections (id, hike_id, source_id, name, details)
                VALUES (:collection, :hike, 'fixture', 'Ridge', '{}');
            INSERT INTO track_routes (id, collection_id, source_id, details, overrides, digest, position)
                VALUES (:route, :collection, 'part', '{}', '{}', :gpx, 3);
            INSERT INTO hike_recorded_files (hike_id, position, filename, digest)
                VALUES (:hike, 5, 'recording.gpx', :gpx);
            INSERT INTO hike_legacy_evidence (hike_id, source, digest)
                VALUES (:hike, 'recorded', :normalized);
            INSERT INTO hike_covers (hike_id, photo_id, content_type, sha256)
                VALUES (:hike, :photo, 'image/webp', :full);
            INSERT INTO hike_photo_derivatives (photo_id, kind, width, sha256)
                VALUES (:photo, 'gallery-960', 13, :responsive);
            INSERT INTO hike_cover_derivatives (hike_id, kind, sha256)
                VALUES (:hike, 'desktop', :responsive)
        """),
            {
                "location": LOCATION,
                "logo": logo,
                "logo_digest": sha256(logo).hexdigest(),
                "collection": COLLECTION,
                "hike": HIKE,
                "route": ROUTE,
                "gpx": gpx,
                "normalized": normalized,
                "photo": PHOTO,
                "full": fullscreen,
                "responsive": responsive,
            },
        )

    return Store(engine, root, kml)


def test_native_media_ownership_and_measured_widths(store: Store) -> None:
    result = store.capture()
    compare_evidence(result, store.capture())
    assert len(result) == 16
    assert {e.role: e.width for e in result if e.evidence_class == "image-variant"} == {
        "photo/thumbnail": 7,
        "photo/fullscreen": 29,
        "photo/gallery-960": 13,
        "cover/full": 29,
        "cover/thumbnail": 7,
        "cover/desktop": 13,
    }
    assert {(e.owner, e.ordinal) for e in result if e.evidence_class == "original-photo"} == {
        (f"hike/{HIKE}/photo/{PHOTO}", 2),
        (f"hike/{NEIGHBOR}/photo/{OTHER_PHOTO}", 8),
    }
    assert {e.owner for e in result if e.role == "photo/thumbnail"} == {
        f"hike/{HIKE}/photo/{PHOTO}",
        f"hike/{NEIGHBOR}/photo/{OTHER_PHOTO}",
    }
    assert {e.owner for e in result if e.role.startswith("cover/")} == {
        f"hike/{HIKE}/cover/photo/{PHOTO}"
    }
    planned, recorded = (
        next(e for e in result if e.evidence_class == kind)
        for kind in ("route-gpx", "recorded-gpx")
    )
    assert planned.relative_name == recorded.relative_name
    assert (planned.ordinal, planned.owner) == (
        3,
        f"hike/{HIKE}/collection/{COLLECTION}/route/{ROUTE}",
    )
    assert (recorded.ordinal, recorded.owner) == (5, f"hike/{HIKE}")
    assert {(e.owner, e.evidence_class, e.lineage) for e in result if e.role == "mapshare"} == {
        (f"hike/{HIKE}", "recovered-kml", "matched-recovery-report"),
        (f"hike/{NEIGHBOR}", "original-kml", "matched-original-upload"),
    }
    assert {(e.owner, e.role) for e in result if e.evidence_class == "normalized-evidence"} == {
        (f"hike/{HIKE}", "recorded")
    }
    logo = next(e for e in result if e.evidence_class == "database-logo")
    assert (logo.owner, logo.namespace, logo.size) == (
        f"location/{LOCATION}",
        "database",
        len(b'<svg xmlns="http://www.w3.org/2000/svg"/>'),
    )
    thumb = next(e for e in result if e.role == "photo/thumbnail")
    changed = list(result)
    changed[changed.index(thumb)] = replace(thumb, width=29)

    with pytest.raises(ValueError, match="Evidence mismatch"):
        compare_evidence(result, changed)


def test_native_reserved_kind_and_mismatched_metadata_block_capture(store: Store) -> None:
    with store.engine.begin() as writer:
        writer.execute(text("UPDATE hike_photo_derivatives SET width=12"))

    with pytest.raises(ValueError, match="width disagrees"):
        store.capture()

    with store.engine.begin() as writer:
        writer.execute(text("UPDATE hike_photo_derivatives SET kind='thumbnail', width=13"))

    with pytest.raises(ValueError, match="reserved gallery kind"):
        store.capture()

    with store.engine.begin() as writer:
        writer.execute(text("UPDATE hike_photo_derivatives SET kind='gallery-960'"))
        writer.execute(text("UPDATE location_logos SET content=decode('0001','hex')"))

    with pytest.raises(ValueError, match="location logo"):
        store.capture()


def test_native_reader_requires_exact_classified_source_and_independent_media_coverage(
    store: Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    with store.engine.connect() as writable, pytest.raises(ValueError, match="read-only"):
        capture_media(writable, store.root, store.origins)

    with store.engine.connect() as read_committed, read_committed.begin():
        read_committed.exec_driver_sql("SET TRANSACTION ISOLATION LEVEL READ COMMITTED, READ ONLY")
        with pytest.raises(ValueError, match="repeatable source snapshot"):
            capture_media(read_committed, store.root, store.origins)

    with source_snapshot(store.engine) as db:
        with pytest.raises(ValueError, match="matched KML provenance"):
            capture_media(db, store.root, {(HIKE, store.kml): store.origins[(HIKE, store.kml)]})

        extra = store.origins | {
            (NEIGHBOR, "a" * 64): KmlOrigin("recovered-kml", "unmatched-report")
        }
        with pytest.raises(ValueError, match="stored source set"):
            capture_media(db, store.root, extra)

        def new_reader(connection: Connection) -> tuple[str, set[str]]:
            assert connection is db

            return REVISION, {"an-unmapped-new-source"}

        monkeypatch.setattr(media, "media_references", new_reader)
        with pytest.raises(ValueError, match="physical key inventory"):
            capture_media(db, store.root, store.origins)
