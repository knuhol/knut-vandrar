"""Portable inventory shared by local operators and deployment endpoints."""

import hashlib
import json
import re
from collections.abc import Iterable
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from typing import Any

from knut_vandrar_backend.media.storage import key_digest

MANIFEST_NAME = "manifest.json"
FORMAT_VERSION = 1
MAX_MANIFEST_BYTES = 64 * 1024 * 1024
MAX_MEDIA_FILE_BYTES = 1024 * 1024 * 1024


def unique_object(items: list[tuple[str, Any]]) -> dict[str, Any]:
    value = dict(items)
    if len(value) != len(items):
        raise ValueError("Duplicate fields in media manifest")

    return value


@dataclass(frozen=True, order=True)
class MediaFile:
    path: str
    size: int
    sha256: str

    def __post_init__(self) -> None:
        if type(self.size) is not int or self.size <= 0 or self.size > MAX_MEDIA_FILE_BYTES:
            raise ValueError(f"Invalid file size: {self.path}")
        if not isinstance(self.path, str) or key_digest(self.path) != self.sha256:
            raise ValueError("File checksum does not match its path")


@dataclass(frozen=True)
class Manifest:
    files: tuple[MediaFile, ...]
    application: str
    schema: str
    created_at: str

    @classmethod
    def create(cls, files: Iterable[MediaFile], application: str, schema: str) -> "Manifest":
        return cls(tuple(sorted(files)), application, schema, datetime.now(UTC).isoformat())

    @property
    def inventory_id(self) -> str:
        items = [asdict(item) for item in self.files]
        return hashlib.sha256(
            json.dumps(items, separators=(",", ":"), sort_keys=True).encode()
        ).hexdigest()

    def encode(self) -> bytes:
        return json.dumps(
            {"version": FORMAT_VERSION, **asdict(self)},
            separators=(",", ":"),
            sort_keys=True,
        ).encode()

    @classmethod
    def decode(cls, raw: bytes) -> "Manifest":
        if len(raw) > MAX_MANIFEST_BYTES:
            raise ValueError("Media manifest exceeds its size limit")
        try:
            values = json.loads(raw, object_pairs_hook=unique_object)
            if set(values) != {"version", "files", "application", "schema", "created_at"}:
                raise ValueError("Unexpected media manifest fields")
            if type(values["version"]) is not int or values["version"] != FORMAT_VERSION:
                raise ValueError("Unsupported media manifest version")
            files = tuple(MediaFile(**item) for item in values["files"])
            if tuple(sorted(files)) != files or len({item.path for item in files}) != len(files):
                raise ValueError("Media manifest paths must be sorted and unique")
            if not re.fullmatch(r"[a-zA-Z0-9._-]{1,128}", values["application"]):
                raise ValueError("Invalid application revision")
            if not re.fullmatch(r"[a-zA-Z0-9_]{1,64}", values["schema"]):
                raise ValueError("Invalid schema revision")
            timestamp = datetime.fromisoformat(values["created_at"])
            if timestamp.utcoffset() is None:
                raise ValueError("Media manifest timestamp requires a time zone")

            return cls(files, values["application"], values["schema"], values["created_at"])
        except (AttributeError, KeyError, TypeError) as error:
            raise ValueError("Invalid media manifest") from error
