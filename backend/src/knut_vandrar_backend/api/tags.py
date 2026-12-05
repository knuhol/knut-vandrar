"""Authenticated tag workspace and shared selector endpoints."""

from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.auth import require_admin_auth
from knut_vandrar_backend.api.editing import TranslatedSectionPatch
from knut_vandrar_backend.api.schemas.pagination import Limit, Offset, Page
from knut_vandrar_backend.api.schemas.tag import (
    MembershipAvailability,
    MembershipPreview,
    TagDefinition,
    TagGroupDefinition,
    TagGroupEdit,
    TagMemberWrite,
    TagOrder,
    TagRegistryRead,
    TagUsage,
    TagUsageSummary,
    TagWrite,
)
from knut_vandrar_backend.api.schemas.translation import FieldTranslationRead
from knut_vandrar_backend.database.dependencies import get_db
from knut_vandrar_backend.database.search_text import search_text, search_text_column
from knut_vandrar_backend.models.tag import Tag, TagEntity, TagGroup
from knut_vandrar_backend.tags.service import (
    check_name,
    global_items,
    group_definition,
    lock_registry,
    members,
    membership_options,
    ordered,
    problem,
    renumber,
    tag_definitions,
    usage_query,
    usage_row,
    usage_summaries,
    validate_usage,
)
from knut_vandrar_backend.translations.content import set_source
from knut_vandrar_backend.translations.lifecycle import retire_units

router = APIRouter(
    prefix="/api/admin/tags", tags=["tags"], dependencies=[Depends(require_admin_auth)]
)
DatabaseSession = Annotated[Session, Depends(get_db)]
ADMIN = {"x-admin-only": True}


def require[Definition: (Tag, TagGroup)](
    db: Session, model: type[Definition], id_: UUID
) -> Definition:
    entry = db.get(model, id_)
    if entry is None:
        raise HTTPException(404, "Tag or group no longer exists.")
    return entry


def definition(db: Session, tag_id: UUID) -> TagDefinition:
    require(db, Tag, tag_id)
    return tag_definitions(db, [tag_id])[0]


@router.get("", openapi_extra=ADMIN)
def registry(db: DatabaseSession) -> TagRegistryRead:
    lock_registry(db, shared=True)
    items = global_items(db)
    tags = tag_definitions(db)
    groups = [group_definition(item, tags) for item in items if isinstance(item, TagGroup)]
    return TagRegistryRead(order=ordered(items), tags=tags, groups=groups)


@router.put("/order", openapi_extra=ADMIN)
def save_order(payload: TagOrder, db: DatabaseSession) -> TagRegistryRead:
    lock_registry(db)
    items = global_items(db)
    current = ordered(items)
    if payload.before != current and payload.order != current:
        raise HTTPException(412, "The order changed. Reload the registry before reordering.")
    by_id = {(row.kind, row.id): item for row, item in zip(current, items, strict=True)}
    submitted = [(row.kind, row.id) for row in payload.order]
    if len(submitted) != len(by_id) or set(submitted) != set(by_id):
        raise HTTPException(422, "Include each standalone tag and group once.")
    renumber([by_id[key] for key in submitted])
    db.commit()
    return registry(db)


@router.post("/membership-options", openapi_extra=ADMIN)
def group_membership_options(
    payload: MembershipPreview, db: DatabaseSession
) -> list[MembershipAvailability]:
    return membership_options(db, payload)


@router.get("/groups/{group_id}", openapi_extra=ADMIN)
def get_group(group_id: UUID, db: DatabaseSession) -> TagGroupDefinition:
    lock_registry(db, shared=True)
    group = require(db, TagGroup, group_id)
    return group_definition(group, tag_definitions(db, [tag.id for tag in members(db, group.id)]))


def change_group_scope(db: Session, group: TagGroup, payload: TagGroupEdit) -> TagGroupDefinition:
    previous = members(db, group.id)
    if payload.before and (
        payload.before.name != group.name or payload.before.applies_to != group.applies_to
    ):
        raise HTTPException(412, "Group details changed. Reload the group before saving.")
    if payload.expected_members is not None and payload.expected_members != [
        tag.id for tag in previous
    ]:
        raise HTTPException(412, "The member list changed. Reload the group before saving.")
    old_scope = group.applies_to
    translations: dict[UUID, list[FieldTranslationRead]] = {}
    group.name = " ".join(payload.name.split())
    group.applies_to = payload.applies_to
    if payload.members is None:
        final = previous
    else:
        ids = [item.id for item in payload.members if item.id is not None]
        if len(set(ids)) != len(ids):
            raise problem("Include each member only once.", "members")
        final = []
        previous_groups = set()
        next_position = len(global_items(db))
        for tag in previous:
            if tag.id not in ids:
                tag.group_id = None
                tag.applies_to = old_scope
                tag.position = next_position
                next_position += 1
        for position, member in enumerate(payload.members):
            tag = Tag(id=uuid4()) if member.id is None else require(db, Tag, member.id)
            if tag.group_id and tag.group_id != group.id:
                previous_groups.add(tag.group_id)
            try:
                finish = save_member(db, group, tag, member, position)
            except HTTPException as error:
                if isinstance(error.detail, list):
                    for issue in error.detail:
                        issue["member_index"] = position
                raise
            if finish:
                translations[tag.id] = finish
            final.append(tag)
        for group_id in previous_groups:
            renumber(members(db, group_id))
    db.flush()
    validate_usage(db, final, group)
    renumber(global_items(db))
    result = get_group(group.id, db)
    for member_read in result.members:
        member_read.section_translations = translations.get(member_read.id)
    db.commit()
    return result


def save_member(
    db: Session, group: TagGroup, tag: Tag, member: TagMemberWrite, position: int
) -> list[FieldTranslationRead]:
    is_new = member.id is None
    if is_new and (member.english is None or member.icon is None):
        raise problem("Enter a name and choose an icon for the new tag.", "name")
    if member.before_group and member.before_group.group_id != tag.group_id:
        raise HTTPException(412, "A tag moved to a different group. Reload before saving.")
    if member.id is not None and (member.before_name is not None or member.before_icon is not None):
        db.get(Tag, tag.id, with_for_update=True)
        current = definition(db, tag.id)
        if (
            member.before_name is not None
            and member.before_name != current.name
            or member.before_icon is not None
            and member.before_icon != current.icon
        ):
            raise HTTPException(412, "A member tag changed. Reload before saving.")
    finish = member.prepare_translations(db, tag.id, "tag")
    if member.english is not None:
        check_name(db, tag, member.english.name, member.acknowledged_matches)
    if member.icon is not None:
        tag.icon = member.icon
    tag.group_id = group.id
    tag.applies_to = None
    tag.position = position
    db.add(tag)
    db.flush()
    if member.english is not None:
        set_source(db, "tag", tag, member.english.model_dump())
    return finish()


@router.post("/groups", openapi_extra=ADMIN, status_code=201)
def create_group(payload: TagGroupEdit, db: DatabaseSession) -> TagGroupDefinition:
    lock_registry(db)
    group = TagGroup(id=uuid4(), name=payload.name, position=len(global_items(db)))
    db.add(group)
    db.flush()
    return change_group_scope(db, group, payload)


@router.put("/groups/{group_id}", openapi_extra=ADMIN)
def update_group(group_id: UUID, payload: TagGroupEdit, db: DatabaseSession) -> TagGroupDefinition:
    lock_registry(db)
    return change_group_scope(db, require(db, TagGroup, group_id), payload)


@router.delete("/groups/{group_id}", openapi_extra=ADMIN, status_code=204)
def delete_group(group_id: UUID, db: DatabaseSession) -> Response:
    lock_registry(db)
    group = require(db, TagGroup, group_id)
    items = global_items(db)
    index = items.index(group)
    detached = members(db, group_id)
    for tag in detached:
        tag.group_id = None
        tag.applies_to = group.applies_to
    items[index : index + 1] = detached
    renumber(items)
    db.flush()
    db.delete(group)
    db.commit()
    return Response(status_code=204)


@router.get("/{tag_id}", openapi_extra=ADMIN)
def get_tag(tag_id: UUID, db: DatabaseSession) -> TagDefinition:
    return definition(db, tag_id)


def save_tag(db: Session, tag: Tag, payload: TagWrite) -> TagDefinition:
    finish = payload.prepare_translations(db, tag.id, "tag")
    previous = tag.group_id
    check_name(db, tag, payload.english.name, payload.acknowledged_matches)
    group = require(db, TagGroup, payload.group_id) if payload.group_id else None
    if tag.position is None or previous != payload.group_id:
        tag.position = len(members(db, group.id)) if group else len(global_items(db))
    tag.group_id = payload.group_id
    tag.applies_to = None if group else payload.applies_to
    tag.icon = payload.icon
    db.add(tag)
    db.flush()
    set_source(db, "tag", tag, payload.english.model_dump())
    validate_usage(db, members(db, group.id) if group else [tag], group)
    renumber(global_items(db))
    if previous and previous != payload.group_id:
        renumber(members(db, previous))
    result = definition(db, tag.id)
    result.section_translations = finish() or None
    db.commit()
    return result


@router.post("", openapi_extra=ADMIN, status_code=201)
def create_tag(payload: TagWrite, db: DatabaseSession) -> TagDefinition:
    lock_registry(db)
    return save_tag(db, Tag(id=uuid4()), payload)


@router.patch("/{tag_id}", openapi_extra=ADMIN)
def patch_tag(tag_id: UUID, patch: TranslatedSectionPatch, db: DatabaseSession) -> TagDefinition:
    lock_registry(db)
    tag = require(db, Tag, tag_id)
    current = definition(db, tag_id)
    fields = {
        "english": {"name": current.name},
        "icon": current.icon,
        "applies_to": current.model_dump(mode="json")["applies_to"],
        "group_id": str(current.group_id) if current.group_id else None,
        "acknowledged_matches": [],
    }
    payload = patch.validate_values(TagWrite, patch.apply(fields))
    payload.translation_changes = patch.translation_changes
    return save_tag(db, tag, payload)


@router.delete("/{tag_id}", openapi_extra=ADMIN, status_code=204)
def delete_tag(tag_id: UUID, db: DatabaseSession) -> Response:
    lock_registry(db)
    tag = require(db, Tag, tag_id)
    group = tag.group_id
    retire_units(db, "tag", [tag.id])
    db.delete(tag)
    db.flush()
    if group:
        renumber(members(db, group))
    else:
        renumber(global_items(db))
    db.commit()
    return Response(status_code=204)


@router.get("/{tag_id}/usage-summary", openapi_extra=ADMIN)
def tag_usage_summary(tag_id: UUID, db: DatabaseSession) -> list[TagUsageSummary]:
    require(db, Tag, tag_id)
    return usage_summaries(db, [tag_id]).get(tag_id, [])


@router.get("/groups/{group_id}/usage-summary", openapi_extra=ADMIN)
def group_usage_summary(group_id: UUID, db: DatabaseSession) -> list[TagUsageSummary]:
    require(db, TagGroup, group_id)
    ids = list(db.scalars(select(Tag.id).where(Tag.group_id == group_id)))
    return next(iter(usage_summaries(db, ids, group=True).values()), [])


@router.get("/groups/{group_id}/usage", openapi_extra=ADMIN)
def group_usage(
    group_id: UUID,
    db: DatabaseSession,
    entity: TagEntity | None = None,
    query: str = "",
    offset: Offset = 0,
    limit: Limit = 20,
) -> Page[TagUsage]:
    require(db, TagGroup, group_id)
    return linked_usage(
        db, select(Tag.id).where(Tag.group_id == group_id), entity, query, offset, limit
    )


@router.get("/{tag_id}/usage", openapi_extra=ADMIN)
def tag_usage(
    tag_id: UUID,
    db: DatabaseSession,
    entity: TagEntity | None = None,
    query: str = "",
    offset: Offset = 0,
    limit: Limit = 20,
) -> Page[TagUsage]:
    require(db, Tag, tag_id)
    return linked_usage(db, [tag_id], entity, query, offset, limit)


def linked_usage(
    db: Session,
    tag_ids: list[UUID] | Select[UUID],
    entity: TagEntity | None,
    query: str,
    offset: Offset,
    limit: Limit,
) -> Page[TagUsage]:
    usage = usage_query()
    items = select(usage).where(usage.c.tag_id.in_(tag_ids))
    if entity is not None:
        items = items.where(usage.c.entity == entity)
    if term := search_text(query.strip()):
        items = items.where(
            search_text_column(usage.c.name, db.get_bind().dialect.name).contains(
                term, autoescape=True
            )
        )
    count = db.scalar(select(func.count()).select_from(items.subquery())) or 0
    rows = db.execute(
        items.order_by(usage.c.entity, func.lower(usage.c.name), usage.c.id)
        .offset(offset)
        .limit(limit)
    )
    return Page(items=[usage_row(row) for row in rows], total=count, offset=offset, limit=limit)
