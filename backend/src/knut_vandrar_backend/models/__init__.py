"""Register all ORM models for API, migration, and standalone command entry points."""

from knut_vandrar_backend.database.base import Base
from knut_vandrar_backend.models import (
    editorial,
    hike,
    location,
    location_photo,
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

# Alembic needs the registry after all model declarations have been imported.
metadata = Base.metadata

__all__ = [
    "metadata",
    "editorial",
    "hike",
    "reference",
    "location",
    "location_photo",
    "translation",
    "photo",
    "overnight",
    "page",
    "stage",
    "tag",
    "track",
    "tracking",
]
