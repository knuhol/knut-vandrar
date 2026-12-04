"""Stream archives without loading a gallery or archive index into memory."""

import hashlib
import re
import sqlite3
import tarfile
from collections.abc import Iterator
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryFile
from typing import BinaryIO, Literal
from uuid import UUID

from sqlalchemy import false, select, text
from sqlalchemy.orm import Session

from knut_vandrar_backend.media.progress import Progress
from knut_vandrar_backend.media.schema import (
    CHUNK_BYTES,
    MAX_FILE_BYTES,
    MAX_RECORD_BYTES,
    Asset,
    ImageFile,
    Manifest,
    PhotoFieldState,
    PhotoText,
)
from knut_vandrar_backend.media.storage import PHOTO_FILES, photo_files_directory
from knut_vandrar_backend.models.hike import COVER_ASSET_NAMES, Hike, HikeCoverAsset, HikeCoverImage
from knut_vandrar_backend.models.location import HikingLocation, LocationLogo
from knut_vandrar_backend.models.photo import Photo, PhotoTranslation
from knut_vandrar_backend.models.translation import FieldSourceRevision, FieldTranslation
from knut_vandrar_backend.translations.fields import FIELDS_BY_OWNER, present

FILE_PATH = re.compile(
    rf"(?:photo/[0-9a-f-]{{36}}/(?:{'|'.join(PHOTO_FILES)})"
    rf"|cover/[0-9a-f-]{{36}}/(?:image|{'|'.join(sorted(COVER_ASSET_NAMES))})"
    r"|map/[0-9a-f-]{36}/[a-z][a-z0-9_-]{0,39}|logo/[0-9a-f-]{36}/image|gpx/[0-9a-f-]{36}/track)\Z"
)


class MediaError(ValueError):
    """An archive or destination could not be safely transferred."""


def schema_revision(db: Session) -> str:
    revisions = list(db.scalars(text("SELECT version_num FROM alembic_version")))
    if len(revisions) != 1:
        raise MediaError("Media transfers require a database with one Alembic revision")
    return str(revisions[0])


def file_info(path: Path) -> ImageFile:
    if path.is_symlink() or not path.is_file():
        raise MediaError(f"Missing or unsafe media file: {path}")
    digest = hashlib.sha256()
    size = 0
    with path.open("rb") as source:
        while chunk := source.read(CHUNK_BYTES):
            size += len(chunk)
            if size > MAX_FILE_BYTES:
                raise MediaError(f"Image exceeds {MAX_FILE_BYTES} bytes")
            digest.update(chunk)
    return ImageFile(sha256=digest.hexdigest(), size=size)


def _add_bytes(archive: tarfile.TarFile, name: str, value: bytes) -> None:
    info = tarfile.TarInfo(name)
    info.mode = 0o600
    info.size = len(value)
    archive.addfile(info, BytesIO(value))


def _add_path(archive: tarfile.TarFile, name: str, path: Path, size: int) -> None:
    info = tarfile.TarInfo(name)
    info.mode = 0o600
    info.size = size
    with path.open("rb") as source:
        archive.addfile(info, source)


def photo_texts(db: Session, photo_id: UUID) -> list[PhotoText]:
    timestamps = {
        row.field_type: row.changed_at
        for row in db.scalars(
            select(FieldSourceRevision).where(
                FieldSourceRevision.owner_id == photo_id,
                FieldSourceRevision.field_type.in_(("photo.alt", "photo.caption")),
            )
        )
    }
    states = {
        (state.target_locale, state.field_type): state
        for state in db.scalars(
            select(FieldTranslation).where(
                FieldTranslation.owner_id == photo_id,
                FieldTranslation.field_type.in_([field.key for field in FIELDS_BY_OWNER["photo"]]),
            )
        )
    }
    result = []
    for row in db.scalars(
        select(PhotoTranslation)
        .where(PhotoTranslation.photo_id == photo_id)
        .order_by(PhotoTranslation.locale_code)
    ):
        fields = {}
        for field in FIELDS_BY_OWNER["photo"]:
            if row.locale_code == "en":
                continue
            state = states.get((row.locale_code, field.key))
            if present(getattr(row, field.name)):
                fields[field.name] = (
                    PhotoFieldState.model_validate(state) if state else PhotoFieldState()
                )
            elif state is not None and state.text_changed_at is not None:
                fields[field.name] = PhotoFieldState(text_changed_at=state.text_changed_at)
        result.append(
            PhotoText(
                locale_code=row.locale_code,
                alt=row.alt,
                caption=row.caption,
                fields=fields,
                source_changed_at={
                    "alt": timestamps.get("photo.alt"),
                    "caption": timestamps.get("photo.caption"),
                }
                if row.locale_code == "en"
                else {},
            )
        )
    return result


def export_archive(
    db: Session,
    media_root: Path,
    output: BinaryIO,
    *,
    hikes: tuple[UUID, ...] = (),
    locations: tuple[UUID, ...] = (),
    unattached_collections: bool = False,
    progress: Progress | None = None,
) -> int:
    if unattached_collections and (hikes or locations):
        raise MediaError(
            "The unattached collection export cannot be combined with hike or location filters"
        )
    progress = progress or Progress()
    progress.report("Exporting images, GPX files, and collection metadata...")
    # Snapshot all SQL data; shared row locks keep API deletes from removing photo files.
    if db.get_bind().dialect.name == "postgresql":
        db.connection(execution_options={"isolation_level": "REPEATABLE READ"})
    manifest = Manifest(schema_revision=schema_revision(db))
    for model, identifiers in ((Hike, hikes), (HikingLocation, locations)):
        for identifier in identifiers:
            if db.get(model, identifier) is None:
                raise MediaError(f"Unknown {model.__tablename__} ID: {identifier}")
    selected = select(Hike)
    if unattached_collections:
        selected = selected.where(false())
    elif hikes or locations:
        selected = selected.where(Hike.id.in_(hikes) | Hike.location_id.in_(locations))
    count = 0
    counts = {"images": 0, "GPX files": 0, "collections": 0, "hike selections": 0}

    def summary() -> str:
        return ", ".join(f"{value} {label}" for label, value in counts.items())

    with (
        TemporaryFile() as records,
        tarfile.open(fileobj=output, mode="w|", format=tarfile.USTAR_FORMAT) as archive,
    ):
        _add_bytes(archive, "manifest.json", manifest.model_dump_json().encode())

        def write_asset(asset: Asset) -> None:
            nonlocal count
            value = asset.model_dump_json().encode() + b"\n"
            if len(value) > MAX_RECORD_BYTES:
                raise MediaError("Image metadata exceeds the archive record limit")
            records.write(value)
            count += 1
            category = {
                "gpx": "GPX files",
                "collection": "collections",
                "track_selection": "hike selections",
            }.get(asset.kind, "images")
            counts[category] += 1
            progress.report(f"Exported {summary()}...", force=False)

        for hike in db.scalars(
            selected.order_by(Hike.id).with_for_update(read=True).execution_options(yield_per=100)
        ):
            cover = db.get(HikeCoverImage, hike.id)
            if cover is not None:
                files = {}
                images_by_name: dict[str, HikeCoverImage | HikeCoverAsset] = {
                    "image": cover,
                    **cover.assets,
                }
                for name, cover_file in images_by_name.items():
                    content = cover_file.content
                    digest = hashlib.sha256(content).hexdigest()
                    if digest != cover_file.sha256:
                        raise MediaError(f"Cover checksum mismatch: {hike.id}/{name}")
                    files[name] = ImageFile(sha256=digest, size=len(content))
                    _add_bytes(archive, f"cover/{hike.id}/{name}", content)
                asset = Asset(
                    kind="cover",
                    id=hike.id,
                    owner_id=hike.id,
                    content_type=cover.content_type,
                    files=files,
                )
                write_asset(asset)
            photos = (
                select(Photo).where(Photo.hike_id == hike.id).order_by(Photo.sort_order, Photo.id)
            )
            for photo in db.scalars(
                photos.with_for_update(read=True).execution_options(yield_per=100)
            ):
                directory = photo_files_directory(media_root, photo.id, photo.digest)
                files = {variant: file_info(directory / variant) for variant in PHOTO_FILES}
                if files["original"].sha256 != photo.digest:
                    raise MediaError(f"Original checksum mismatch: {photo.id}")
                asset = Asset(
                    kind="photo",
                    id=photo.id,
                    owner_id=hike.id,
                    content_type=photo.original_type,
                    files=files,
                    sort_order=photo.sort_order,
                    width=photo.width,
                    height=photo.height,
                    translations=photo_texts(db, photo.id),
                )
                for variant, info in files.items():
                    _add_path(archive, asset.file_path(variant), directory / variant, info.size)
                    if file_info(directory / variant) != info:
                        raise MediaError(f"Photo changed during export: {photo.id}")
                write_asset(asset)

        logos = select(LocationLogo)
        if unattached_collections:
            logos = logos.where(false())
        elif hikes or locations:
            selected_locations = selected.with_only_columns(Hike.location_id)
            logos = logos.where(
                LocationLogo.location_id.in_(locations)
                | LocationLogo.location_id.in_(selected_locations)
            )
        for logo in db.scalars(
            logos.order_by(LocationLogo.location_id).execution_options(yield_per=100)
        ):
            digest = hashlib.sha256(logo.content).hexdigest()
            if digest != logo.sha256:
                raise MediaError(f"Logo checksum mismatch: {logo.location_id}")
            asset = Asset(
                kind="logo",
                id=logo.location_id,
                owner_id=logo.location_id,
                content_type=logo.content_type,
                files={"image": ImageFile(sha256=digest, size=len(logo.content))},
            )
            _add_bytes(archive, asset.file_path("image"), logo.content)
            write_asset(asset)
        from knut_vandrar_backend.models.track import TrackCollection, TrackRoute
        from knut_vandrar_backend.tracks.gpx import track_path
        from knut_vandrar_backend.tracks.transfer import payload

        collections = select(TrackCollection)
        if unattached_collections:
            from knut_vandrar_backend.tracks.selection import collection_attachment

            collections = collections.where(collection_attachment("unattached"))
        elif hikes or locations:
            collections = collections.where(
                TrackCollection.location_id.in_(locations)
                | TrackCollection.location_id.in_(selected.with_only_columns(Hike.location_id))
                | TrackCollection.hike_id.in_(selected.with_only_columns(Hike.id))
                | TrackCollection.id.in_(selected.with_only_columns(Hike.track_collection_id))
            )
        for collection in db.scalars(collections.order_by(TrackCollection.id)):
            owner_id = collection.hike_id or collection.location_id or collection.id
            track_owner: Literal["hike", "trail", "library"] = (
                "hike" if collection.hike_id else "trail" if collection.location_id else "library"
            )
            write_asset(
                Asset(
                    kind="collection",
                    id=collection.id,
                    owner_id=owner_id,
                    track_owner=track_owner,
                    content_type="application/json",
                    files={},
                    track_data=payload(db, "collection", collection.id) or {},
                )
            )
            for route in db.scalars(
                select(TrackRoute)
                .where(TrackRoute.collection_id == collection.id)
                .order_by(TrackRoute.id)
            ):
                path = track_path(media_root, route.digest)
                info = file_info(path)
                if info.sha256 != route.digest:
                    raise MediaError(f"GPX checksum mismatch: {route.id}")
                asset = Asset(
                    kind="gpx",
                    id=route.id,
                    owner_id=owner_id,
                    track_owner=track_owner,
                    content_type="application/gpx+xml",
                    files={"track": info},
                    track_data=payload(db, "gpx", route.id) or {},
                )
                _add_path(archive, asset.file_path("track"), path, info.size)
                write_asset(asset)
        for hike in db.scalars(
            selected.where(Hike.track_collection_id.is_not(None)).order_by(Hike.id)
        ):
            write_asset(
                Asset(
                    kind="track_selection",
                    id=hike.id,
                    owner_id=hike.id,
                    track_owner="hike",
                    content_type="application/json",
                    files={},
                    track_data={"collection_id": str(hike.track_collection_id)},
                )
            )
        record_info = tarfile.TarInfo("assets.jsonl")
        record_info.mode = 0o600
        record_info.size = records.tell()
        records.seek(0)
        archive.addfile(record_info, records)
    progress.report(f"Archive complete: {summary()} ({count} assets total).")
    return count


def read_assets(index: sqlite3.Connection) -> Iterator[Asset]:
    for (value,) in index.execute("SELECT data FROM assets ORDER BY owner, sort_order, id"):
        yield Asset.model_validate_json(value)


def _read_exact(source: BinaryIO, size: int) -> bytes:
    chunks = bytearray()
    while len(chunks) < size:
        chunk = source.read(size - len(chunks))
        if not chunk:
            raise MediaError("Truncated media archive")
        chunks.extend(chunk)
    return bytes(chunks)


def unpack_archive(
    source: BinaryIO, directory: Path, max_bytes: int, progress: Progress | None = None
) -> Manifest:
    """Read bounded USTAR members directly, rejecting extended headers before parsing them.

    Generic tar readers can buffer arbitrarily large PAX/long-name headers. This format
    needs only short, regular paths, so accept exactly those without extractall().
    """
    progress = progress or Progress()
    received = 0
    total = 0
    manifest: Manifest | None = None
    while True:
        header = _read_exact(source, tarfile.BLOCKSIZE)
        if header == bytes(tarfile.BLOCKSIZE):
            if _read_exact(source, tarfile.BLOCKSIZE) != bytes(tarfile.BLOCKSIZE):
                raise MediaError("Invalid archive end marker")
            break
        member = tarfile.TarInfo.frombuf(header, "utf-8", "strict")
        if member.type not in (tarfile.REGTYPE, tarfile.AREGTYPE) or member.size < 0:
            raise MediaError("Archive contains a non-regular or extended member")
        name = member.name
        if name not in {"manifest.json", "assets.jsonl"} and not FILE_PATH.fullmatch(name):
            raise MediaError(f"Unsupported archive path: {name[:100]}")
        if manifest is None and name != "manifest.json":
            raise MediaError("Archive must begin with manifest.json")
        limit = max_bytes if name == "assets.jsonl" else MAX_FILE_BYTES
        if member.size > limit or (name == "manifest.json" and member.size > MAX_RECORD_BYTES):
            raise MediaError("Archive member exceeds its size limit")
        total += member.size + tarfile.BLOCKSIZE
        if total > max_bytes:
            raise MediaError("Archive exceeds --max-bytes")
        target = directory / name
        target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        try:
            with target.open("xb") as destination:
                remaining = member.size
                while remaining:
                    chunk = _read_exact(source, min(remaining, CHUNK_BYTES))
                    destination.write(chunk)
                    received += len(chunk)
                    progress.report(
                        f"Received and extracted {received / 1024**2:.1f} MiB...", force=False
                    )
                    remaining -= len(chunk)
        except FileExistsError as error:
            raise MediaError(f"Duplicate archive member: {name}") from error
        padding = -member.size % tarfile.BLOCKSIZE
        if padding:
            _read_exact(source, padding)
        if name == "manifest.json":
            manifest = Manifest.model_validate_json(target.read_bytes())
    if manifest is None or not (directory / "assets.jsonl").is_file():
        raise MediaError("Archive is missing its manifest or metadata index")
    progress.report(f"Archive received: {received / 1024**2:.1f} MiB.")
    return manifest


def index_archive(
    directory: Path, index: sqlite3.Connection, progress: Progress | None = None
) -> None:
    progress = progress or Progress()
    index.execute(
        "CREATE TABLE assets (kind TEXT, id TEXT, owner TEXT, sort_order INTEGER, "
        "data TEXT, action TEXT, target TEXT, PRIMARY KEY(kind, id), UNIQUE(kind, target))"
    )
    expected_files = 0
    with (directory / "assets.jsonl").open("rb") as records:
        while value := records.readline(MAX_RECORD_BYTES + 1):
            if len(value) > MAX_RECORD_BYTES or not value.endswith(b"\n"):
                raise MediaError("Invalid or oversized image metadata record")
            asset = Asset.model_validate_json(value)
            for variant, expected in asset.files.items():
                path = directory / asset.file_path(variant)
                if file_info(path) != expected:
                    raise MediaError(
                        f"Image checksum/size mismatch: {asset.kind}/{asset.id}/{variant}"
                    )
                expected_files += 1
                progress.report(f"Verified {expected_files} file checksums...", force=False)
            # Old archives can contain generated maps. Verify their files, then omit them.
            if asset.kind == "map":
                continue
            try:
                index.execute(
                    "INSERT INTO assets VALUES (?, ?, ?, ?, ?, NULL, NULL)",
                    (
                        asset.kind,
                        str(asset.id),
                        str(asset.owner_id),
                        asset.sort_order,
                        asset.model_dump_json(),
                    ),
                )
            except sqlite3.IntegrityError as error:
                raise MediaError(f"Duplicate image record: {asset.id}") from error
    actual_files = sum(
        1
        for kind in ("photo", "cover", "logo", "gpx", "map")
        for path in (directory / kind).glob("*/*")
        if path.is_file()
    )
    if actual_files != expected_files:
        raise MediaError("Archive contains image files with no metadata record")
    index.commit()
