"""Store English text through the registered owner's content table."""

from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.translations.fields import FIELDS_BY_OWNER, SOURCE, STORES
from knut_vandrar_backend.translations.lifecycle import normalize_text, track_source_changes


def set_source(
    db: Session,
    kind: str,
    entity: Any,
    fields: dict[str, Any],
    confirmed: dict[str, dict[str, UUID]] | None = None,
) -> None:
    store = STORES[kind]
    fields = {
        field.name: normalize_text(field, fields[field.name])
        for field in FIELDS_BY_OWNER[kind]
        if field.name in fields
    }
    db.execute(select(store.owner.id).where(store.owner.id == entity.id).with_for_update()).all()
    source = store.read(db, entity.id, SOURCE)
    track_source_changes(db, kind, entity.id, source, fields, confirmed)
    if source is None:
        source = store.row(**{store.owner_key: entity.id}, locale_code=SOURCE, **fields)
        db.add(source)
    else:
        for key, value in fields.items():
            setattr(source, key, value)
    db.flush()
