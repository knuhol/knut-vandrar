"""Localized hike slug generation and alias collision checks."""

import hashlib
import unicodedata
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.models.hike import HikeSlugAlias, HikeTranslation
from knut_vandrar_backend.translations.fields import SOURCE as SOURCE_LOCALE
from knut_vandrar_backend.translations.fields import TARGETS as TARGET_LOCALES
from knut_vandrar_backend.translations.fields import WHITESPACE

__all__ = ["SOURCE_LOCALE", "TARGET_LOCALES", "make_slug", "unique_slug"]

INVALID_SLUG_CHARACTERS = (
    WHITESPACE + "/\\?#%" + "".join(chr(code) for code in range(1, 32)) + "\x7f"
)


def usable_slug(slug: str | None) -> bool:
    return bool(
        slug
        and slug not in (".", "..")
        and not any(char in INVALID_SLUG_CHARACTERS for char in slug)
    )


def make_slug(title: str) -> str:
    normalized = unicodedata.normalize("NFKD", title).lower()
    characters: list[str] = []
    separator_pending = False
    for character in normalized:
        category = unicodedata.category(character)
        if category.startswith("M"):
            continue
        if character.isalnum():
            if separator_pending and characters:
                characters.append("-")
            characters.append(character)
            separator_pending = False
        else:
            separator_pending = True

    return "".join(characters) or "hike"


def unique_slug(db: Session, locale: str, title: str, hike_id: UUID) -> str:
    if db.get_bind().dialect.name == "postgresql":
        # Serialize current-slug and alias allocation within the requested locale.
        key = int.from_bytes(hashlib.sha256(locale.encode()).digest()[:4], "big", signed=True)
        db.execute(select(func.pg_advisory_xact_lock(12871, key)))
    base = make_slug(title)
    candidate = base
    suffix = 2
    while True:
        existing = db.scalar(
            select(HikeTranslation.id).where(
                HikeTranslation.locale_code == locale,
                HikeTranslation.slug == candidate,
                HikeTranslation.hike_id != hike_id,
            )
        )
        alias = db.scalar(
            select(HikeSlugAlias.id).where(
                HikeSlugAlias.locale_code == locale,
                HikeSlugAlias.slug == candidate,
                HikeSlugAlias.hike_id != hike_id,
            )
        )
        if existing is None and alias is None:
            return candidate
        candidate = f"{base}-{suffix}"
        suffix += 1
