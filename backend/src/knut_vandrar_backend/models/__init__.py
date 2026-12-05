"""Register all ORM models for API, migration, and standalone command entry points."""

from knut_vandrar_backend.models import (
    hike,
    location,
    media,
    overnight,
    page,
    photo,
    reference,
    stage,
    tag,
    track,
    tracking,
    translation,
)

__all__ = [
    "hike",
    "reference",
    "location",
    "translation",
    "photo",
    "media",
    "overnight",
    "page",
    "stage",
    "tag",
    "track",
    "tracking",
]
