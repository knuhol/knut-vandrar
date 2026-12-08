"""Read ordered GPX files from a bounded archive without extracting to disk."""

import re
from io import BytesIO
from pathlib import PurePosixPath
from zipfile import BadZipFile, ZipFile, ZipInfo

from knut_vandrar_backend.tracks.gpx import MAX_GPX_BYTES

MAX_ARCHIVE_BYTES = 35_000_000
MAX_EXPANDED_BYTES = 150_000_000
MAX_ARCHIVE_FILES = 500


def ordered_gpx(
    data: bytes,
    *,
    max_files: int = MAX_ARCHIVE_FILES,
    max_bytes: int = MAX_EXPANDED_BYTES,
    archive_order: bool = False,
) -> list[tuple[str, bytes]]:
    if len(data) > MAX_ARCHIVE_BYTES:
        raise ValueError("GPX ZIP exceeds 35 MB")
    try:
        with ZipFile(BytesIO(data)) as archive:
            entries: dict[int, ZipInfo] = {}
            total = 0
            names: set[str] = set()
            for entry in archive.infolist():
                path = PurePosixPath(entry.filename)
                if entry.is_dir() or "__MACOSX" in path.parts or path.name.startswith("."):
                    continue
                match = re.fullmatch(r"([0-9]{1,9})_.+\.gpx", path.name, re.IGNORECASE)
                if path.is_absolute() or ".." in path.parts or "\\" in entry.filename:
                    raise ValueError(f"Unsafe GPX path: {path.name}")
                if archive_order:
                    if path.suffix.lower() != ".gpx":
                        raise ValueError(f"Expected a GPX file: {path.name}")
                    if path.name in names:
                        raise ValueError(f"Duplicate GPX filename: {path.name}")
                    names.add(path.name)
                    number = len(entries)
                elif match is None:
                    raise ValueError(
                        f"Expected a numbered GPX filename such as 001_route.gpx: {path.name}"
                    )
                else:
                    number = int(match[1])
                if number in entries:
                    raise ValueError(f"Duplicate GPX prefix: {number}")
                total += entry.file_size
                if (
                    len(entries) >= max_files
                    or total > max_bytes
                    or entry.file_size > MAX_GPX_BYTES
                ):
                    raise ValueError("GPX ZIP exceeds the expanded file or size limit")
                entries[number] = entry
            if not entries:
                raise ValueError("GPX ZIP contains no GPX files")
            ordered = (
                entries.values() if archive_order else [entries[key] for key in sorted(entries)]
            )
            return [(PurePosixPath(entry.filename).name, archive.read(entry)) for entry in ordered]
    except (BadZipFile, RuntimeError, NotImplementedError) as error:
        raise ValueError("Invalid or unsupported GPX ZIP") from error
