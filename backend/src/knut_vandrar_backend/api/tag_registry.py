"""Tag registry and publication projections used by the HTTP routes."""

from collections import defaultdict
from collections.abc import Collection, Sequence
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import Select, and_, case, func, literal, select, union_all
from sqlalchemy.orm import Session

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
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import HikingLocation
from knut_vandrar_backend.models.tag import HikeTag, LocationTag, Tag, TagGroup, TagTranslation
from knut_vandrar_backend.tags.service import (
    ConflictingTagName,
    assignment_store,
    check_name,
    usage_query,
)
from knut_vandrar_backend.translations.fields import SOURCE
from knut_vandrar_backend.translations.public import project_row


def problem(message: str, field: str, **context: Any) -> HTTPException:
    return HTTPException(422, [{"loc": [field], "msg": message, **context}])


def tags_for_owners(
    db: Session,
    owners: Sequence[Hike] | Sequence[HikingLocation],
    locales: Collection[str],
    *,
    include_unnamed: bool = False,
) -> dict[tuple[UUID, str], list[PublishedTag]]:
    if not owners:
        return {}

    model, owner_key = assignment_store(owners[0])
    links = db.execute(
        select(owner_key, Tag.id, Tag.icon)
        .join_from(model, Tag, model.tag_id == Tag.id)
        .outerjoin(TagGroup, TagGroup.id == Tag.group_id)
        .where(owner_key.in_([owner.id for owner in owners]))
        .order_by(owner_key, func.coalesce(TagGroup.position, Tag.position), Tag.position, Tag.id)
    ).all()
    if not links:
        return {}

    rows = db.scalars(
        select(TagTranslation).where(
            TagTranslation.tag_id.in_({tag_id for _, tag_id, _ in links}),
            TagTranslation.locale_code.in_(locales),
        )
    )
    translations = {(row.tag_id, row.locale_code): row for row in rows}
    result: dict[tuple[UUID, str], list[PublishedTag]] = defaultdict(list)
    for owner_id, tag_id, icon in links:
        for locale in locales:
            target = translations.get((tag_id, locale))
            name = project_row("tag", target).name
            if name or include_unnamed:
                result[owner_id, locale].append(PublishedTag(id=tag_id, name=name or "", icon=icon))

    return result


def tags_for(
    db: Session, owner: Hike, locale: str, *, include_unnamed: bool = False
) -> list[PublishedTag]:
    tags = tags_for_owners(db, [owner], [locale], include_unnamed=include_unnamed)

    return tags.get((owner.id, locale), [])


def usage_row(row: Any) -> TagUsage:
    return TagUsage(id=row.id, name=row.name, entity=row.entity)


def usage_summaries(
    db: Session, tag_ids: list[UUID], *, group: bool = False
) -> dict[UUID, list[TagUsageSummary]]:
    if not tag_ids:
        return {}

    usage = usage_query()

    if group:
        key = literal(tag_ids[0], type_=Tag.id.type)
    else:
        key = usage.c.tag_id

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
        .outerjoin(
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

    if selection.candidates is not None:
        affected = affected_usage(db, conflicts)
    else:
        affected = {}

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


def ordered(items: list[Tag | TagGroup]) -> list[RegistryItem]:
    registry = []
    for item in items:
        if isinstance(item, Tag):
            registry.append(RegistryItem(kind="tag", id=item.id))
        else:
            registry.append(RegistryItem(kind="group", id=item.id))

    return registry


def tag_summary_query() -> Select[*tuple[Any, ...]]:
    return (
        select(
            Tag.id,
            Tag.icon,
            Tag.group_id,
            Tag.position,
            func.coalesce(TagTranslation.name, "").label("name"),
            TagGroup.name.label("group_name"),
            case((Tag.group_id.is_not(None), TagGroup.applies_to), else_=Tag.applies_to).label(
                "applies_to"
            ),
        )
        .outerjoin(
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


def validate_editor_name(db: Session, tag: Tag, name: str, acknowledged: str | None) -> None:
    try:
        check_name(db, tag, name, acknowledged)
    except ConflictingTagName as error:
        matches = [item.model_dump(mode="json") for item in tag_definitions(db, error.matches)]
        if error.signature is None:
            raise problem(str(error), "name", code="duplicate_tag", matches=matches) from error

        raise problem(
            str(error), "name", code="similar_tags", matches=matches, signature=error.signature
        ) from error
