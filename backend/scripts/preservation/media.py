"""Owner-aware file references for the read-only, revision-065 source snapshot."""

from collections.abc import Iterator, Mapping
from dataclasses import dataclass, replace
from pathlib import Path
from typing import IO, Literal
from uuid import UUID

from PIL import Image
from sqlalchemy import Connection, text

from knut_vandrar_backend.media.storage import MediaKind, file_key
from scripts.preservation.catalogue import REVISION, TABLES, require_snapshot
from scripts.preservation.evidence import Evidence, capture_files


@dataclass(frozen=True, repr=False)
class KmlOrigin:
    """An owner-matched upload or recovery record, keyed separately by hike UUID and digest."""

    kind: Literal["original-kml", "recovered-kml"]
    lineage: str


def _reference(
    evidence_class: str,
    owner: str,
    role: str,
    digest: str,
    *,
    lineage: str,
    kind: MediaKind = "images",
    ordinal: int | None = None,
    width: int | None = None,
) -> Evidence:
    return Evidence(
        evidence_class=evidence_class,
        namespace="media",
        relative_name=file_key(digest, kind=kind),
        owner=owner,
        role=role,
        lineage=lineage,
        ordinal=ordinal,
        sha256=digest,
        width=width,
    )


def _photos(db: Connection) -> Iterator[Evidence]:
    standard = TABLES["hike_photos"].derivatives
    for photo in db.execute(
        text("""
        SELECT hike_id, id, sort_order, digest, thumbnail_sha256, fullscreen_sha256 FROM hike_photos
    """)
    ).mappings():
        owner = f"hike/{photo['hike_id']}/photo/{photo['id']}"
        yield _reference(
            "original-photo",
            owner,
            "original",
            photo["digest"],
            ordinal=photo["sort_order"],
            lineage="stored-gallery",
        )
        for column, kind in standard.items():
            yield _reference(
                "image-variant",
                owner,
                f"photo/{kind}",
                photo[column],
                ordinal=photo["sort_order"],
                lineage="stored-gallery",
            )

    for row in db.execute(
        text("""
        SELECT p.hike_id, d.photo_id, p.sort_order, d.kind, d.sha256, d.width
        FROM hike_photo_derivatives d JOIN hike_photos p ON p.id = d.photo_id
    """)
    ):
        if row.kind in standard.values():
            raise ValueError("Named photo derivative collides with a reserved gallery kind")

        owner = f"hike/{row.hike_id}/photo/{row.photo_id}"
        yield _reference(
            "image-variant",
            owner,
            f"photo/{row.kind}",
            row.sha256,
            ordinal=row.sort_order,
            width=row.width,
            lineage="stored-gallery",
        )

    for row in db.execute(
        text("""
        SELECT hike_id, photo_id, 'full' AS kind, sha256 FROM hike_covers
        UNION ALL
        SELECT c.hike_id, c.photo_id, 'thumbnail', p.thumbnail_sha256 FROM hike_covers c
        JOIN hike_photos p ON (p.hike_id, p.id) = (c.hike_id, c.photo_id)
        UNION ALL
        SELECT c.hike_id, c.photo_id, d.kind, d.sha256 FROM hike_cover_derivatives d
        JOIN hike_covers c ON c.hike_id = d.hike_id
    """)
    ):
        lineage = "stored-cover"
        if row.kind == "thumbnail":
            lineage = "selected-gallery-thumbnail"

        yield _reference(
            "image-variant",
            f"hike/{row.hike_id}/cover/photo/{row.photo_id}",
            f"cover/{row.kind}",
            row.sha256,
            lineage=lineage,
        )


def _tracking(
    db: Connection, kml_origins: Mapping[tuple[UUID, str], KmlOrigin]
) -> Iterator[Evidence]:
    for row in db.execute(
        text("""
        SELECT c.hike_id, c.location_id, c.id AS collection_id, r.id AS route_id, r.position, r.digest
        FROM track_routes r JOIN track_collections c ON c.id = r.collection_id
    """)
    ):
        if row.hike_id:
            parent = f"hike/{row.hike_id}"
        else:
            parent = f"location/{row.location_id}"

        owner = f"{parent}/collection/{row.collection_id}/route/{row.route_id}"
        yield _reference(
            "route-gpx",
            owner,
            "route",
            row.digest,
            kind="tracks",
            ordinal=row.position,
            lineage="stored-route",
        )

    for row in db.execute(text("SELECT hike_id, position, digest FROM hike_recorded_files")):
        yield _reference(
            "recorded-gpx",
            f"hike/{row.hike_id}",
            "recorded",
            row.digest,
            kind="tracks",
            ordinal=row.position,
            lineage="stored-recording",
        )

    matched = set()
    for row in db.execute(text("SELECT hike_id, digest FROM hike_mapshare_files")):
        key = (row.hike_id, row.digest)
        origin = kml_origins.get(key)
        if (
            origin is None
            or origin.kind not in {"original-kml", "recovered-kml"}
            or not origin.lineage.strip()
        ):
            raise ValueError("Missing or invalid matched KML provenance")

        matched.add(key)
        yield _reference(
            origin.kind,
            f"hike/{row.hike_id}",
            "mapshare",
            row.digest,
            kind="mapshare",
            lineage=origin.lineage,
        )
    if matched != kml_origins.keys():
        raise ValueError("KML provenance does not match the stored source set")

    for row in db.execute(text("SELECT hike_id, source, digest FROM hike_legacy_evidence")):
        yield _reference(
            "normalized-evidence",
            f"hike/{row.hike_id}",
            row.source,
            row.digest,
            kind="legacy-evidence",
            lineage="stored-normalization",
        )


def _logos(db: Connection) -> Iterator[Evidence]:
    # Hash bytea inside PostgreSQL. Only the digest and byte length leave the connection.
    for row in db.execute(
        text("""
        SELECT location_id, sha256, encode(pg_catalog.sha256(content), 'hex') AS actual,
               octet_length(content) AS size, content_type FROM location_logos ORDER BY location_id
    """)
    ):
        if row.actual != row.sha256:
            raise ValueError("Stored location logo disagrees with its declared checksum")

        yield Evidence(
            evidence_class="database-logo",
            namespace="database",
            owner=f"location/{row.location_id}",
            role="logo",
            relative_name=f"location_logos/{row.location_id}/content",
            sha256=row.actual,
            size=row.size,
            lineage=row.content_type,
        )


def media_references(db: Connection) -> tuple[str, set[str]]:
    schema = db.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
    images = db.scalars(
        text("""
        SELECT digest FROM hike_photos
        UNION SELECT thumbnail_sha256 FROM hike_photos
        UNION SELECT fullscreen_sha256 FROM hike_photos
        UNION SELECT sha256 FROM hike_photo_derivatives
        UNION SELECT sha256 FROM hike_covers
        UNION SELECT sha256 FROM hike_cover_derivatives
    """)
    )
    routes = db.scalars(
        text("""
        SELECT digest FROM track_routes
        UNION SELECT digest FROM hike_recorded_files
    """)
    )
    keys = {file_key(digest) for digest in images}
    keys.update(file_key(digest, kind="tracks") for digest in routes)
    keys.update(
        file_key(digest, kind="mapshare")
        for digest in db.scalars(text("SELECT DISTINCT digest FROM hike_mapshare_files"))
    )
    keys.update(
        file_key(digest, kind="legacy-evidence")
        for digest in db.scalars(text("SELECT DISTINCT digest FROM hike_legacy_evidence"))
    )

    return schema, keys


def capture_media(
    db: Connection, root: Path, kml_origins: Mapping[tuple[UUID, str], KmlOrigin]
) -> tuple[Evidence, ...]:
    """Capture the file edges, secure physical inventory and DB-resident logos in the same source generation.

    The native row snapshot also retains filenames, MIME, placement, selected routes, original
    recording times and the independent metadata of each owner. Encoded widths below are observed
    from the matched variant file; the Alpha photo row's dimensions can describe its fullscreen image.
    """
    require_snapshot(db)
    refs = [*_photos(db), *_tracking(db, kml_origins)]
    revision, keys = media_references(db)
    if revision != REVISION or {ref.relative_name for ref in refs} != keys:
        raise ValueError("Logical media references differ from the physical key inventory")
    # Original formats include historical camera codecs. Only derivative widths must be inferred
    # for the conversion; original bytes/metadata are already preserved independently.
    variants = {ref.relative_name for ref in refs if ref.evidence_class == "image-variant"}
    widths: dict[str, int] = {}

    def inspect_width(name: str, source: IO[bytes]) -> None:
        if name in variants:
            try:
                with Image.open(source) as image:
                    widths[name] = image.width
            except (OSError, Image.DecompressionBombError, ValueError):
                raise ValueError("Cannot measure the stored image variant") from None

    observed = capture_files(root, "media", refs, inspect_file=inspect_width)
    result = []
    for item in observed:
        if item.evidence_class == "image-variant":
            actual = widths[item.relative_name]
            if item.width is not None and item.width != actual:
                raise ValueError("Stored photo derivative width disagrees with its encoded file")

            result.append(replace(item, width=actual))
        else:
            result.append(item)

    return (*result, *_logos(db))
