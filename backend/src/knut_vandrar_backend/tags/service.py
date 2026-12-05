"""Canonical ordering, assignment validation and descriptive tag projections."""

import hashlib
import json
import re
from collections import defaultdict
from difflib import SequenceMatcher
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import Select, String, and_, case, delete, func, literal, select, union_all
from sqlalchemy.orm import Session, aliased

from knut_vandrar_backend.api.schemas.tag import (
    MembershipAvailability,
    MembershipPreview,
    PublishedTag,
    RegistryItem,
    TagDefinition,
    TagGroupDefinition,
    TagGroupSummary,
    TagSummary,
    TagUsage,
    TagUsageSummary,
)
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
from knut_vandrar_backend.translations.public import policies, project_row


def lock_registry(db: Session, *, shared: bool = False) -> None:
    # Serializes assignment and definition validation across stores and workers.
    if db.get_bind().dialect.name == "postgresql":
        lock = func.pg_advisory_xact_lock_shared if shared else func.pg_advisory_xact_lock
        db.execute(select(lock(492604900)))


def location_type(kind: LocationKind) -> TagEntity:
    return TagEntity.TRAIL if kind == LocationKind.TRAIL else TagEntity.HIKING_AREA


def problem(message: str, field: str, **context: Any) -> HTTPException:
    return HTTPException(422, [{"loc": [field], "msg": message, **context}])


def assignments(db: Session, owner: Hike | HikingLocation) -> list[UUID]:
    model, key = assignment_store(owner)
    return list(db.scalars(select(model.tag_id).where(key == owner.id).order_by(model.tag_id)))


def assignment_store(owner: Hike | HikingLocation) -> tuple[Any, Any]:
    if isinstance(owner, Hike):
        return HikeTag, HikeTag.hike_id
    return LocationTag, LocationTag.location_id


def write_assignments(db: Session, owner: Hike | HikingLocation, ids: list[UUID]) -> None:
    lock_registry(db)
    entity = TagEntity.HIKE if isinstance(owner, Hike) else location_type(owner.kind)
    if len(set(ids)) != len(ids):
        raise problem("Choose each tag only once.", "tag_ids")
    rows = db.execute(
        select(Tag, TagGroup, TagTranslation.name)
        .outerjoin(TagGroup, Tag.group_id == TagGroup.id)
        .join(
            TagTranslation,
            and_(TagTranslation.tag_id == Tag.id, TagTranslation.locale_code == SOURCE),
        )
        .where(Tag.id.in_(ids))
    ).all()
    if len(rows) != len(ids):
        raise problem("A selected tag was deleted. Remove it and choose a saved tag.", "tag_ids")
    selected: dict[UUID, str] = {}
    for tag, group, name in rows:
        applicable = group.applies_to if group else tag.applies_to
        if applicable is not None and entity not in applicable:
            raise problem(f"“{name}” is unavailable for this type. Remove it to save.", "tag_ids")
        if group:
            if other := selected.get(group.id):
                raise problem(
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


def tags_for(db: Session, owner: Hike | HikingLocation, locale: str) -> list[PublishedTag]:
    model, owner_key = assignment_store(owner)
    source = aliased(TagTranslation)
    target = aliased(TagTranslation)
    rows = db.execute(
        select(Tag, source, target)
        .join(model, model.tag_id == Tag.id)
        .join(source, and_(source.tag_id == Tag.id, source.locale_code == SOURCE))
        .outerjoin(target, and_(target.tag_id == Tag.id, target.locale_code == locale))
        .outerjoin(TagGroup, TagGroup.id == Tag.group_id)
        .where(owner_key == owner.id)
        .order_by(func.coalesce(TagGroup.position, Tag.position), Tag.position, Tag.id)
    )
    rules = policies(db)
    result = []
    for tag, english, translation in rows:
        localized = project_row("tag", english, translation, locale, rules)
        if localized.name:
            result.append(PublishedTag(id=tag.id, name=localized.name, icon=tag.icon))
    return result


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


def usage_row(row: Any) -> TagUsage:
    return TagUsage(id=row.id, name=row.name, entity=row.entity)


def usage_summaries(
    db: Session, tag_ids: list[UUID], *, group: bool = False
) -> dict[UUID, list[TagUsageSummary]]:
    if not tag_ids:
        return {}
    usage = usage_query()
    key = literal(tag_ids[0], type_=Tag.id.type) if group else usage.c.tag_id
    partition = (key, usage.c.entity)
    ranked = (
        select(
            key.label("owner"),
            usage.c.id,
            usage.c.name,
            usage.c.entity,
            func.count().over(partition_by=partition).label("total"),
            func.row_number()
            .over(partition_by=partition, order_by=(func.lower(usage.c.name), usage.c.id))
            .label("position"),
        )
        .where(usage.c.tag_id.in_(tag_ids))
        .subquery()
    )
    summaries: dict[UUID, list[TagUsageSummary]] = defaultdict(list)
    for row in db.execute(select(ranked).where(ranked.c.position == 1).order_by(ranked.c.entity)):
        summaries[row.owner].append(
            TagUsageSummary(entity=row.entity, count=row.total, first=usage_row(row))
        )
    return summaries


def affected_usage(db: Session, query: Any) -> dict[UUID, list[TagUsage]]:
    relevant = query.distinct().subquery()
    ranked = select(
        relevant,
        func.row_number()
        .over(
            partition_by=relevant.c.tag_id,
            order_by=(relevant.c.entity, relevant.c.name, relevant.c.id),
        )
        .label("position"),
    ).subquery()
    previews: dict[UUID, list[TagUsage]] = defaultdict(list)
    for row in db.execute(
        select(ranked).where(ranked.c.position <= 10).order_by(ranked.c.position)
    ):
        previews[row.tag_id].append(usage_row(row))
    return previews


def validate_usage(db: Session, tags: list[Tag], group: TagGroup | None) -> None:
    usage = usage_query()
    ids = [tag.id for tag in tags]
    if not ids:
        return
    applies = group.applies_to if group else tags[0].applies_to
    relevant = select(usage).where(usage.c.tag_id.in_(ids))
    if applies is not None:
        bad_scope = db.execute(relevant.where(usage.c.entity.not_in(applies)).limit(10)).all()
        if bad_scope:
            raise problem(
                "Some linked entities would lose access to their tags. Remove the assignments "
                "on those entities or include their types before saving.",
                "applies_to",
                affected=[usage_row(row).model_dump(mode="json") for row in bad_scope],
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
            .join(
                TagTranslation,
                and_(TagTranslation.tag_id == usage.c.tag_id, TagTranslation.locale_code == SOURCE),
            )
            .add_columns(TagTranslation.name.label("tag_name"))
            .order_by(usage.c.entity, usage.c.id, usage.c.tag_id)
            .limit(20)
        ).all()
        if bad_group:
            names: dict[tuple[str, UUID], list[str]] = defaultdict(list)
            for row in bad_group:
                names[row.entity, row.id].append(row.tag_name)
            raise problem(
                f"Some linked entities would have more than one tag from {group.name}. "
                "Remove the extra tag from each entity before saving.",
                "group_id",
                affected=[
                    {
                        **usage_row(row).model_dump(mode="json"),
                        "conflicting_tags": names.pop((row.entity, row.id)),
                    }
                    for row in bad_group
                    if (row.entity, row.id) in names
                ],
            )


def membership_options(db: Session, selection: MembershipPreview) -> list[MembershipAvailability]:
    usage = select(usage_query()).cte("tag_usage")
    other = usage.alias()
    candidates = select(usage).where(usage.c.tag_id.not_in(selection.members))
    if selection.candidates is not None:
        candidates = candidates.where(usage.c.tag_id.in_(selection.candidates))
    blocked = {}
    if selection.applies_to is not None:
        outside = candidates.where(usage.c.entity.not_in(selection.applies_to))
        if selection.candidates is None:
            scope: dict[UUID, list[TagUsage]] = {
                tag_id: []
                for tag_id in db.scalars(outside.with_only_columns(usage.c.tag_id).distinct())
            }
        else:
            scope = affected_usage(db, outside)
        blocked.update(
            {
                tag_id: MembershipAvailability(tag_id=tag_id, reason="scope", affected=affected)
                for tag_id, affected in scope.items()
            }
        )
    conflicts = (
        candidates.join(other, and_(other.c.id == usage.c.id, other.c.entity == usage.c.entity))
        .join(
            TagTranslation,
            and_(TagTranslation.tag_id == other.c.tag_id, TagTranslation.locale_code == SOURCE),
        )
        .where(other.c.tag_id.in_(selection.members))
    )
    names = db.execute(
        conflicts.with_only_columns(usage.c.tag_id, TagTranslation.name)
        .distinct()
        .order_by(usage.c.tag_id, TagTranslation.name)
    )
    affected = affected_usage(db, conflicts) if selection.candidates is not None else {}
    for tag_id, name in names:
        blocked.setdefault(
            tag_id,
            MembershipAvailability(
                tag_id=tag_id,
                reason="conflict",
                conflicting_tag=name,
                affected=affected.get(tag_id, []),
            ),
        )
    return list(blocked.values())


def global_items(db: Session) -> list[Tag | TagGroup]:
    return sorted(
        [*db.scalars(select(Tag).where(Tag.group_id.is_(None))), *db.scalars(select(TagGroup))],
        key=lambda item: (item.position, item.id),
    )


def members(db: Session, group_id: UUID) -> list[Tag]:
    return list(
        db.scalars(select(Tag).where(Tag.group_id == group_id).order_by(Tag.position, Tag.id))
    )


def ordered(items: list[Tag | TagGroup]) -> list[RegistryItem]:
    return [
        RegistryItem(kind="tag" if isinstance(item, Tag) else "group", id=item.id) for item in items
    ]


def renumber(items: list[Tag | TagGroup] | list[Tag]) -> None:
    for position, item in enumerate(items):
        item.position = position


def tag_summary_query() -> Select[*tuple[Any, ...]]:
    return (
        select(
            Tag.id,
            Tag.icon,
            Tag.group_id,
            Tag.position,
            TagTranslation.name,
            TagGroup.name.label("group_name"),
            case((Tag.group_id.is_not(None), TagGroup.applies_to), else_=Tag.applies_to).label(
                "applies_to"
            ),
        )
        .join(
            TagTranslation,
            and_(TagTranslation.tag_id == Tag.id, TagTranslation.locale_code == SOURCE),
        )
        .outerjoin(TagGroup, Tag.group_id == TagGroup.id)
        .order_by(func.coalesce(TagGroup.position, Tag.position), Tag.position, Tag.id)
    )


def tag_summaries(db: Session, tag_ids: list[UUID] | None = None) -> list[TagSummary]:
    query = tag_summary_query()
    if tag_ids is not None:
        query = query.where(Tag.id.in_(tag_ids))
    return [TagSummary.model_validate(row) for row in db.execute(query).mappings()]


def usage_counts(db: Session, tag_ids: list[UUID]) -> dict[UUID, int]:
    if not tag_ids:
        return {}
    counts = union_all(
        select(HikeTag.tag_id, func.count().label("total"))
        .where(HikeTag.tag_id.in_(tag_ids))
        .group_by(HikeTag.tag_id),
        select(LocationTag.tag_id, func.count().label("total"))
        .where(LocationTag.tag_id.in_(tag_ids))
        .group_by(LocationTag.tag_id),
    ).subquery()
    return {
        tag_id: total
        for tag_id, total in db.execute(
            select(counts.c.tag_id, func.sum(counts.c.total)).group_by(counts.c.tag_id)
        )
    }


def tag_definitions(db: Session, tag_ids: list[UUID]) -> list[TagDefinition]:
    tags = tag_summaries(db, tag_ids)
    counts = usage_counts(db, tag_ids)
    return [TagDefinition(**tag.model_dump(), usage_count=counts.get(tag.id, 0)) for tag in tags]


def group_summary(group: TagGroup) -> TagGroupSummary:
    return TagGroupSummary.model_validate(group, from_attributes=True)


def group_definition(group: TagGroup, definitions: list[TagDefinition]) -> TagGroupDefinition:
    return TagGroupDefinition(**group_summary(group).model_dump(), members=definitions)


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
        raise problem(
            "This tag already exists. Choose a different name or use the existing tag.",
            "name",
            code="duplicate_tag",
            matches=[x.model_dump(mode="json") for x in tag_definitions(db, exact)],
        )
    matches = [(str(id_), other) for id_, other in others if similar_name(key, other)]
    signature = consequence_signature([key, matches])
    if matches and signature != acknowledged:
        raise problem(
            "A similar tag already exists. Use an existing tag or confirm that this is a separate tag.",
            "name",
            code="similar_tags",
            matches=[
                x.model_dump(mode="json")
                for x in tag_definitions(db, [UUID(id_) for id_, _ in matches])
            ],
            signature=signature,
        )
    tag.name_key = key
