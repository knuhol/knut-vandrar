"""Preserve existing photographs and migrate independent covers into their galleries."""

import hashlib
from io import BytesIO
from pathlib import Path
from uuid import NAMESPACE_URL, UUID, uuid5

import sqlalchemy as sa
from PIL import Image
from sqlalchemy.engine import Connection

from alembic import op
from knut_vandrar_backend.media.covers import COVER_DERIVATIVE_TYPES
from knut_vandrar_backend.media.encoding import (
    ImageEncodingError,
    encode_legacy_gallery,
    inspect_legacy_raster,
)
from knut_vandrar_backend.media.storage import publish_bytes, volume_lock
from knut_vandrar_backend.media.transactions import lock_publication
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracks.gpx import store, track_path

revision = "056_unified_photo_storage"
down_revision = "055_unified_tags"
branch_labels = None
depends_on = None


def checked_bytes(data: bytes, checksum: str, label: str) -> bytes:
    if hashlib.sha256(data).hexdigest() != checksum:
        raise RuntimeError(f"{label}: checksum mismatch")
    return data


def checked_raster(data: bytes, content_type: str, label: str) -> None:
    try:
        # Legacy presentation files can have any raster MIME supported when they were written.
        detected = inspect_legacy_raster(data)
    except ImageEncodingError as error:
        raise RuntimeError(f"{label}: {error}") from error
    if detected != content_type and {detected, content_type} != {"image/heic", "image/heif"}:
        raise RuntimeError(f"{label}: expected {content_type}, found {detected}")


def migrated_gallery(db: Connection, root: Path) -> None:
    for row in db.execute(sa.text("SELECT id, digest, original_type FROM hike_photos")).mappings():
        label = f"Photo {row['id']}"
        base = root / "photos" / str(row["id"])
        version = base / "versions" / row["digest"]
        directory = version if version.is_dir() else base
        for parent in (
            base.parent,
            base,
            *(() if directory == base else (version.parent, version)),
        ):
            if parent.is_symlink():
                raise RuntimeError(f"{label}: symbolic link in old storage")
        published: dict[str, str] = {}
        for name in ("original", "thumbnail", "fullscreen"):
            path = directory / name
            if path.is_symlink() or not path.is_file():
                raise RuntimeError(f"{label}: missing or unsafe {name} at {path}")
            content = path.read_bytes()
            if name == "original":
                checked_bytes(content, row["digest"], f"{label} original")
            checked_raster(
                content,
                row["original_type"] if name == "original" else "image/webp",
                f"{label} {name}",
            )
            published[name] = publish_bytes(root, content)
        db.execute(
            sa.text(
                "UPDATE hike_photos SET thumbnail_sha256=:thumbnail, "
                "fullscreen_sha256=:fullscreen WHERE id=:id"
            ),
            {"id": row["id"], **published},
        )


def migrate_covers(db: Connection, root: Path) -> None:
    for (hike_id,) in db.execute(sa.text("SELECT hike_id FROM hike_cover_images ORDER BY hike_id")):
        label = f"Cover for hike {hike_id}"
        full = db.execute(
            sa.text(
                "SELECT content, content_type, sha256 FROM hike_cover_images WHERE hike_id=:id"
            ),
            {"id": hike_id},
        ).one()
        assets = {
            row.kind: row
            for row in db.execute(
                sa.text("SELECT kind, content, sha256 FROM hike_cover_assets WHERE hike_id=:id"),
                {"id": hike_id},
            )
        }
        original = assets.pop("original", None)
        if original is None:
            raise RuntimeError(f"{label}: missing original. Restore it from a matching backup.")
        content = checked_bytes(bytes(original.content), original.sha256, f"{label} original")
        try:
            gallery, original_type = encode_legacy_gallery(
                content, {"thumbnail": (640, 82), "fullscreen": (2560, 82)}
            )
            with Image.open(BytesIO(gallery["fullscreen"])) as fullscreen:
                width, height = fullscreen.size
        except ImageEncodingError as error:
            raise RuntimeError(f"{label}: {error}") from error
        hashes = {}
        for kind, asset in assets.items():
            if kind not in COVER_DERIVATIVE_TYPES:
                raise RuntimeError(f"{label}: unexpected derivative {kind}")
            image = checked_bytes(bytes(asset.content), asset.sha256, f"{label} {kind}")
            checked_raster(image, COVER_DERIVATIVE_TYPES[kind], f"{label} {kind}")
            hashes[kind] = publish_bytes(root, image)
        full_image = checked_bytes(bytes(full.content), full.sha256, f"{label} full")
        checked_raster(full_image, full.content_type, f"{label} full")
        full_digest = publish_bytes(root, full_image)
        photo_id = uuid5(
            NAMESPACE_URL, f"knut-vandrar:legacy-cover:{UUID(str(hike_id))}:{original.sha256}"
        )
        db.execute(
            sa.text(
                "INSERT INTO hike_photos (id,hike_id,sort_order,original_type,digest,width,height,"
                "thumbnail_sha256,fullscreen_sha256,created_at,updated_at) VALUES "
                "(:photo,:hike,(SELECT COALESCE(MAX(sort_order)+1,0) FROM hike_photos WHERE hike_id=:hike),"
                ":mime,:digest,:width,:height,:thumb,:full,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)"
            ).bindparams(sa.bindparam("photo", type_=sa.Uuid())),
            dict(
                photo=photo_id,
                hike=hike_id,
                mime=original_type,
                digest=publish_bytes(root, content),
                width=width,
                height=height,
                thumb=publish_bytes(root, gallery["thumbnail"]),
                full=publish_bytes(root, gallery["fullscreen"]),
            ),
        )
        db.execute(
            sa.text(
                "INSERT INTO photo_translations (photo_id,locale_code,alt,caption,updated_at) "
                "VALUES (:photo,'en','',NULL,CURRENT_TIMESTAMP)"
            ).bindparams(sa.bindparam("photo", type_=sa.Uuid())),
            {"photo": photo_id},
        )
        db.execute(
            sa.text(
                "INSERT INTO hike_covers (hike_id,photo_id,content_type,sha256) VALUES (:hike,:photo,:mime,:digest)"
            ).bindparams(sa.bindparam("photo", type_=sa.Uuid())),
            dict(
                hike=hike_id,
                photo=photo_id,
                mime=full.content_type,
                digest=full_digest,
            ),
        )
        for kind, digest in hashes.items():
            db.execute(
                sa.text(
                    "INSERT INTO hike_cover_derivatives (hike_id,kind,sha256) VALUES (:hike,:kind,:digest)"
                ),
                dict(hike=hike_id, kind=kind, digest=digest),
            )


def migrate_routes(db: Connection, root: Path) -> None:
    for (digest,) in db.execute(sa.text("SELECT DISTINCT digest FROM track_routes")):
        path = track_path(root, digest)
        if not path.is_file():
            raise RuntimeError(f"Missing GPX route {digest}: restore {path}")
        checked_bytes(path.read_bytes(), digest, "GPX route")
    for identifier, data in db.execute(sa.text("SELECT id, data FROM track_drafts")):
        # An unpublished review must also remain usable after a matched restore.
        staging = root / ".track-drafts" / str(UUID(str(identifier)))
        for route in data.get("routes", {}).values():
            digest = route["digest"]
            path = track_path(staging, digest)
            if not path.is_file():
                raise RuntimeError(f"Missing GPX route for review {identifier}: restore {path}")
            store(root, checked_bytes(path.read_bytes(), digest, f"GPX review {identifier}"))


def upgrade() -> None:
    db = op.get_bind()
    root = settings.media_root
    root.mkdir(exist_ok=True, parents=True)
    op.get_context().config.attributes["media_locks"].enter_context(
        volume_lock(root, exclusive=True)
    )
    lock_publication(db, exclusive=True)

    op.add_column("hike_photos", sa.Column("thumbnail_sha256", sa.String(64)))
    op.add_column("hike_photos", sa.Column("fullscreen_sha256", sa.String(64)))
    migrated_gallery(db, root)
    op.alter_column("hike_photos", "thumbnail_sha256", nullable=False)
    op.alter_column("hike_photos", "fullscreen_sha256", nullable=False)
    op.create_unique_constraint("uq_hike_photos_owner_id", "hike_photos", ["hike_id", "id"])
    op.create_table(
        "hike_covers",
        sa.Column(
            "hike_id", sa.Uuid(), sa.ForeignKey("hikes.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column("photo_id", sa.Uuid(), nullable=False),
        sa.Column("content_type", sa.String(100), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.ForeignKeyConstraint(
            ("hike_id", "photo_id"),
            ("hike_photos.hike_id", "hike_photos.id"),
            ondelete="CASCADE",
            name="fk_hike_covers_owned_photo",
        ),
    )
    op.create_table(
        "hike_cover_derivatives",
        sa.Column(
            "hike_id",
            sa.Uuid(),
            sa.ForeignKey("hike_covers.hike_id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("kind", sa.String(16), primary_key=True),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.CheckConstraint(
            "kind IN ('card', 'mobile', 'desktop', 'wide')", name="ck_hike_cover_derivative_kind"
        ),
    )
    migrate_covers(db, root)
    migrate_routes(db, root)
    op.drop_table("hike_cover_assets")
    op.drop_table("hike_cover_images")
    op.drop_table("media_import_receipts")


def downgrade() -> None:
    raise RuntimeError("Restore the matched pre-migration database and media backup to roll back.")
