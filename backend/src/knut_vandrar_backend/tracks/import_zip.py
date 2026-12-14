"""Read bounded GPX archives without trusting their filenames or extracting paths."""

import stat
from contextlib import suppress
from io import BytesIO
from pathlib import PurePosixPath, PureWindowsPath
from unicodedata import normalize
from zipfile import BadZipFile, ZipFile, ZipInfo

from knut_vandrar_backend.tracks.gpx import MAX_GPX_BYTES

MAX_ARCHIVE_BYTES = 35_000_000
MAX_EXPANDED_BYTES = 150_000_000
MAX_ARCHIVE_FILES = 500
MAX_BUNDLE_FILES = 1001
MAX_MANIFEST_BYTES = 10_000_000


def filename_key(value: str) -> str:
    return normalize("NFC", value)


def member_path(entry: ZipInfo) -> PurePosixPath:
    name = entry.filename
    if not entry.flag_bits & 0x800:
        # Some ZIP writers store UTF-8 bytes without setting the UTF-8 filename flag.
        with suppress(UnicodeError):
            name = name.encode("cp437").decode("utf-8")

    path = PurePosixPath(filename_key(name))
    if (
        entry.orig_filename != entry.filename
        or not path.name
        or path.is_absolute()
        or ".." in path.parts
        or "\\" in name
        or PureWindowsPath(name).drive
    ):
        raise ValueError(f"Unsafe ZIP file path: {name!r}")

    return path


def read_gpx_archive(
    data: bytes, *, allow_manifest: bool = False, max_bytes: int = MAX_EXPANDED_BYTES
) -> dict[str, bytes]:
    if len(data) > MAX_ARCHIVE_BYTES:
        raise ValueError("GPX ZIP exceeds 35 MB")

    try:
        with ZipFile(BytesIO(data)) as archive:
            members = []
            for entry in archive.infolist():
                path = member_path(entry)
                if entry.is_dir() or "__MACOSX" in path.parts or path.name.startswith("."):
                    continue

                members.append((path, entry))

            has_manifest = allow_manifest and any(
                path.suffix.lower() == ".json" for path, _ in members
            )

            if has_manifest:
                max_files = MAX_BUNDLE_FILES
            else:
                max_files = MAX_ARCHIVE_FILES

            entries: dict[str, ZipInfo] = {}
            total = 0
            for path, entry in members:
                extension = path.suffix.lower()
                if has_manifest and extension not in {".gpx", ".json"}:
                    continue
                if not has_manifest and extension != ".gpx":
                    raise ValueError(f"Expected a GPX file: {path.name}")
                if stat.S_IFMT(entry.external_attr >> 16) not in {0, stat.S_IFREG}:
                    raise ValueError(f"ZIP member is not a regular file: {path.name}")
                if entry.flag_bits & 1:
                    raise ValueError(f"Encrypted ZIP member is unsupported: {path.name}")
                if path.name in entries:
                    raise ValueError(
                        f"Ambiguous ZIP filename after Unicode normalisation: {path.name}"
                    )

                if extension == ".json":
                    limit = MAX_MANIFEST_BYTES
                else:
                    limit = MAX_GPX_BYTES
                if entry.file_size > limit:
                    raise ValueError(f"File exceeds the size limit: {path.name}")

                total += entry.file_size
                if total > max_bytes or len(entries) >= max_files:
                    raise ValueError("GPX ZIP exceeds the expanded file or size limit")

                entries[path.name] = entry
            if not entries:
                raise ValueError("GPX ZIP contains no GPX files")

            return {name: archive.read(entry) for name, entry in entries.items()}
    except UnicodeDecodeError as error:
        raise ValueError("Invalid Unicode filename encoding in the GPX ZIP") from error
    except (BadZipFile, RuntimeError, NotImplementedError) as error:
        raise ValueError("Invalid or unsupported GPX ZIP") from error
