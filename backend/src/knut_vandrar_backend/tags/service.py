"""Rules for tag assignment, registry mutations and their shared lock."""

import hashlib
import json
import re
from collections import defaultdict
from difflib import SequenceMatcher
from typing import Any
from uuid import UUID

from sqlalchemy import String, and_, case, cast, delete, func, literal, select, union_all
from sqlalchemy.orm import Session

from knut_vandrar_backend.database.search_text import search_text
from knut_vandrar_backend.models.enums import LocationKind
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.location import HikingLocation, LocationTranslation
from knut_vandrar_backend.models.tag import (
    HikeTag,
    LocationTag,
    Tag,
    TagEntity,
    TagGroup,
    TagTranslation,
)
from knut_vandrar_backend.translations.fields import FIELDS, SOURCE
from knut_vandrar_backend.translations.lifecycle import normalize_text


class TagViolation(ValueError):
    def __init__(self, message: str, field: str, **context: Any) -> None:
        super().__init__(message)
        self.field = field
        self.context = context


class ConflictingTagName(ValueError):
    def __init__(self, message: str, matches: list[UUID], signature: str | None = None) -> None:
        super().__init__(message)
        self.matches = matches
        self.signature = signature


def lock_registry(db: Session, *, shared: bool = False) -> None:
    # Serializes assignment and definition validation across stores and workers.
    if db.get_bind().dialect.name == "postgresql":
        if shared:
            lock = func.pg_advisory_xact_lock_shared
        else:
            lock = func.pg_advisory_xact_lock

        db.execute(select(lock(492604900)))


def location_type(kind: LocationKind) -> TagEntity:
    if kind == LocationKind.TRAIL:
        return TagEntity.TRAIL

    return TagEntity.HIKING_AREA


def assignments(db: Session, owner: Hike | HikingLocation) -> list[UUID]:
    model, key = assignment_store(owner)

    return list(db.scalars(select(model.tag_id).where(key == owner.id).order_by(model.tag_id)))


def assignment_store(owner: Hike | HikingLocation) -> tuple[Any, Any]:
    if isinstance(owner, Hike):
        return HikeTag, HikeTag.hike_id

    return LocationTag, LocationTag.location_id


def write_assignments(db: Session, owner: Hike | HikingLocation, ids: list[UUID]) -> None:
    lock_registry(db)

    if isinstance(owner, Hike):
        entity = TagEntity.HIKE
    else:
        entity = location_type(owner.kind)
    if len(set(ids)) != len(ids):
        raise TagViolation("Choose each tag only once.", "tag_ids")

    rows = db.execute(
        select(Tag, TagGroup, TagTranslation.name)
        .outerjoin(TagGroup, Tag.group_id == TagGroup.id)
        .outerjoin(
            TagTranslation,
            and_(TagTranslation.tag_id == Tag.id, TagTranslation.locale_code == SOURCE),
        )
        .where(Tag.id.in_(ids))
    ).all()
    if len(rows) != len(ids):
        raise TagViolation(
            "A selected tag was deleted. Remove it and choose a saved tag.", "tag_ids"
        )

    selected: dict[UUID, str] = {}
    for tag, group, localized_name in rows:
        name = localized_name or str(tag.id)
        if group:
            applicable = group.applies_to
        else:
            applicable = tag.applies_to
        if applicable is not None and entity not in applicable:
            raise TagViolation(
                f"“{name}” is unavailable for this type. Remove it to save.", "tag_ids"
            )
        if group:
            if other := selected.get(group.id):
                raise TagViolation(
                    f"“{name}” and “{other}” belong to {group.name}. Remove one to save.",
                    "tag_ids",
                )

            selected[group.id] = name

    model, key = assignment_store(owner)
    current = set(assignments(db, owner))
    if removed := current.difference(ids):
        db.execute(delete(model).where(key == owner.id, model.tag_id.in_(removed)))

    db.add_all(
        model(**{key.key: owner.id, "tag_id": tag_id}) for tag_id in ids if tag_id not in current
    )
    db.flush()


def usage_query() -> Any:
    return union_all(
        select(
            HikeTag.tag_id,
            HikeTag.hike_id.label("id"),
            literal(TagEntity.HIKE.value, String).label("entity"),
            func.coalesce(HikeTranslation.title, "").label("name"),
        ).outerjoin(
            HikeTranslation,
            and_(HikeTranslation.hike_id == HikeTag.hike_id, HikeTranslation.locale_code == SOURCE),
        ),
        select(
            LocationTag.tag_id,
            LocationTag.location_id,
            case((HikingLocation.kind == LocationKind.TRAIL, "trail"), else_="hiking_area"),
            func.coalesce(LocationTranslation.name, ""),
        )
        .join(HikingLocation, HikingLocation.id == LocationTag.location_id)
        .outerjoin(
            LocationTranslation,
            and_(
                LocationTranslation.location_id == LocationTag.location_id,
                LocationTranslation.locale_code == SOURCE,
            ),
        ),
    ).subquery()


def validate_usage(db: Session, tags: list[Tag], group: TagGroup | None) -> None:
    usage = usage_query()
    ids = [tag.id for tag in tags]
    if not ids:
        return

    if group:
        applies = group.applies_to
    else:
        applies = tags[0].applies_to

    relevant = select(usage).where(usage.c.tag_id.in_(ids))
    if applies is not None:
        bad_scope = db.execute(relevant.where(usage.c.entity.not_in(applies)).limit(10)).all()
        if bad_scope:
            raise TagViolation(
                "Some linked entities would lose access to their tags. Remove the assignments "
                "on those entities or include their types before saving.",
                "applies_to",
                affected=[
                    {"id": row.id, "name": row.name, "entity": row.entity} for row in bad_scope
                ],
            )
    if group:
        conflict = (
            select(usage.c.id, usage.c.entity)
            .where(usage.c.tag_id.in_(ids))
            .group_by(usage.c.entity, usage.c.id)
            .having(func.count() > 1)
            .subquery()
        )
        bad_group = db.execute(
            relevant.join(
                conflict, and_(conflict.c.id == usage.c.id, conflict.c.entity == usage.c.entity)
            )
            .outerjoin(
                TagTranslation,
                and_(TagTranslation.tag_id == usage.c.tag_id, TagTranslation.locale_code == SOURCE),
            )
            .add_columns(
                func.coalesce(TagTranslation.name, cast(usage.c.tag_id, String)).label("tag_name")
            )
            .order_by(usage.c.entity, usage.c.id, usage.c.tag_id)
            .limit(20)
        ).all()
        if bad_group:
            names: dict[tuple[str, UUID], list[str]] = defaultdict(list)
            for row in bad_group:
                names[row.entity, row.id].append(row.tag_name)

            raise TagViolation(
                f"Some linked entities would have more than one tag from {group.name}. "
                "Remove the extra tag from each entity before saving.",
                "group_id",
                affected=[
                    {
                        "id": row.id,
                        "name": row.name,
                        "entity": row.entity,
                        "conflicting_tags": names.pop((row.entity, row.id)),
                    }
                    for row in bad_group
                    if (row.entity, row.id) in names
                ],
            )


def global_items(db: Session) -> list[Tag | TagGroup]:
    return sorted(
        [*db.scalars(select(Tag).where(Tag.group_id.is_(None))), *db.scalars(select(TagGroup))],
        key=lambda item: (item.position, item.id),
    )


def members(db: Session, group_id: UUID) -> list[Tag]:
    return list(
        db.scalars(select(Tag).where(Tag.group_id == group_id).order_by(Tag.position, Tag.id))
    )


def renumber(items: list[Tag | TagGroup] | list[Tag]) -> None:
    for position, item in enumerate(items):
        item.position = position


def name_key(value: str) -> str:
    return (normalize_text(FIELDS["tag.name"], value) or "").casefold()


def similar_name(left: str, right: str) -> bool:
    def words(value: str) -> list[str]:
        return sorted(re.findall(r"[^\W_]+", search_text(value)))

    first, second = words(left), words(right)
    a, b = " ".join(first), " ".join(second)

    return bool(
        a
        and b
        and (
            a == b
            or (
                min(len(a), len(b)) >= 4
                and SequenceMatcher(None, a, b, autojunk=False).ratio() >= 0.81
            )
            or (
                min(len(first), len(second)) > 1
                and len(set(first) & set(second)) / max(len(set(first)), len(set(second))) >= 0.67
            )
        )
    )


def consequence_signature(value: object) -> str:
    return hashlib.sha256(json.dumps(value, separators=(",", ":")).encode()).hexdigest()


def check_name(db: Session, tag: Tag, name: str, acknowledged: str | None) -> None:
    key = name_key(name)
    if key == tag.name_key:
        return

    others = db.execute(select(Tag.id, Tag.name_key).where(Tag.id != tag.id).order_by(Tag.id)).all()
    exact = [id_ for id_, other in others if key == other]
    if exact:
        raise ConflictingTagName(
            "This tag already exists. Choose a different name or use the existing tag.",
            exact,
        )

    matches = [(str(id_), other) for id_, other in others if similar_name(key, other)]
    signature = consequence_signature([key, matches])
    if matches and signature != acknowledged:
        raise ConflictingTagName(
            "A similar tag already exists. Use an existing tag or confirm that this is a separate tag.",
            [UUID(id_) for id_, _ in matches],
            signature=signature,
        )

    tag.name_key = key
