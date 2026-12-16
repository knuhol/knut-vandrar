"""Authenticated tag workspace and shared selector endpoints."""

from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import Select, String, cast, func, literal, or_, select, union_all
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.auth import require_admin_auth
from knut_vandrar_backend.api.editing import TranslatedSectionPatch, require_editorial_completeness
from knut_vandrar_backend.api.schemas.pagination import Limit, Offset, Page
from knut_vandrar_backend.api.schemas.tag import (
    MembershipAvailability,
    MembershipPreview,
    PublishedTag,
    RegistryListingRow,
    TagDefinition,
    TagDeletionAssignment,
    TagDeletionConfirmation,
    TagDeletionPreview,
    TagGroupDefinition,
    TagGroupEdit,
    TagGroupSummary,
    TagGroupWrite,
    TagLookup,
    TagMemberWrite,
    TagOption,
    TagOrder,
    TagRegistryRead,
    TagSummary,
    TagUsage,
    TagUsageSummary,
    TagWrite,
)
from knut_vandrar_backend.api.schemas.translation import FieldTranslationRead
from knut_vandrar_backend.api.tag_registry import (
    group_definition,
    group_summary,
    membership_options,
    ordered,
    problem,
    tag_definitions,
    tag_summaries,
    tag_summary_query,
    usage_counts,
    usage_row,
    usage_summaries,
    validate_editor_name,
)
from knut_vandrar_backend.database.dependencies import get_db
from knut_vandrar_backend.database.search_text import search_text, search_text_column
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.tag import HikeTag, Tag, TagEntity, TagGroup, TagTranslation
from knut_vandrar_backend.tags.service import (
    consequence_signature,
    global_items,
    lock_registry,
    members,
    renumber,
    usage_query,
    validate_usage,
)
from knut_vandrar_backend.tracking.discovery import lock_tracking
from knut_vandrar_backend.translations.content import set_source
from knut_vandrar_backend.translations.fields import SOURCE
from knut_vandrar_backend.translations.lifecycle import retire_units
from knut_vandrar_backend.translations.public import owner_supports_public_hike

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
    tags = tag_summaries(db)
    groups = [group_summary(item) for item in items if isinstance(item, TagGroup)]

    return TagRegistryRead(order=ordered(items), tags=tags, groups=groups)


Search = Annotated[str, Query(max_length=200)]


@router.get("/group-options", openapi_extra=ADMIN)
def group_options(db: DatabaseSession) -> list[TagGroupSummary]:
    groups = db.scalars(select(TagGroup).order_by(TagGroup.position, TagGroup.id))

    return [group_summary(group) for group in groups]


@router.post("/lookup", openapi_extra=ADMIN)
def lookup_tags(payload: TagLookup, db: DatabaseSession) -> list[TagSummary]:
    if payload.ids:
        return tag_summaries(db, payload.ids)

    return []


@router.get("/options", openapi_extra=ADMIN)
def search_options(
    db: DatabaseSession,
    query: Search = "",
    entity: TagEntity | None = None,
    membership: bool = False,
    offset: Offset = 0,
    limit: Limit = 20,
) -> Page[TagOption]:
    term = search_text(query.strip())
    if len(term) < 3:
        return Page(items=[], total=0, offset=offset, limit=limit)

    dialect = db.get_bind().dialect.name
    options = tag_summary_query().where(
        or_(
            search_text_column(TagTranslation.name.expression, dialect).contains(
                term, autoescape=True
            ),
            search_text_column(TagGroup.name.expression, dialect).contains(term, autoescape=True),
        )
    )
    if entity is not None:
        scope = options.selected_columns.applies_to
        options = options.where(or_(scope.is_(None), cast(scope, String).contains(f'"{entity}"')))

    total = db.scalar(select(func.count()).select_from(options.order_by(None).subquery())) or 0
    rows = db.execute(options.offset(offset).limit(limit)).mappings().all()
    if membership:
        counts = usage_counts(db, [row.id for row in rows])
        items = [TagOption(**row, usage_count=counts.get(row.id, 0)) for row in rows]
    else:
        items = [TagOption(**row, usage_count=None) for row in rows]

    return Page(
        items=items,
        total=total,
        offset=offset,
        limit=limit,
    )


@router.get("/listing", openapi_extra=ADMIN)
def registry_listing(
    db: DatabaseSession,
    query: Search = "",
    entity: TagEntity | None = None,
    offset: Offset = 0,
    limit: Limit = 50,
) -> Page[RegistryListingRow]:
    dialect = db.get_bind().dialect.name
    term = search_text(query.strip())
    tags = (
        tag_summary_query()
        .with_only_columns(
            literal("tag").label("kind"),
            Tag.id,
            func.coalesce(TagTranslation.name, "").label("name"),
            Tag.icon,
            Tag.applies_to,
            Tag.position,
            literal(None, String).label("matching_member"),
        )
        .where(Tag.group_id.is_(None))
        .order_by(None)
    )
    matching_member = (
        select(TagTranslation.name)
        .join(Tag, Tag.id == TagTranslation.tag_id)
        .where(
            Tag.group_id == TagGroup.id,
            TagTranslation.locale_code == SOURCE,
            search_text_column(TagTranslation.name.expression, dialect).contains(
                term, autoescape=True
            ),
        )
        .order_by(Tag.position, Tag.id)
        .limit(1)
        .scalar_subquery()
    )
    group_name = search_text_column(TagGroup.name.expression, dialect).contains(
        term, autoescape=True
    )
    if term:
        member_title = matching_member.label("matching_member")
    else:
        member_title = literal(None, String).label("matching_member")

    groups = select(
        literal("group").label("kind"),
        TagGroup.id,
        TagGroup.name,
        literal(None, String).label("icon"),
        TagGroup.applies_to,
        TagGroup.position,
        member_title,
    )
    if term:
        tags = tags.where(
            search_text_column(TagTranslation.name.expression, dialect).contains(
                term, autoescape=True
            )
        )
        groups = groups.where(or_(group_name, matching_member.is_not(None)))
    if entity is not None:
        tags = tags.where(
            or_(Tag.applies_to.is_(None), cast(Tag.applies_to, String).contains(f'"{entity}"'))
        )
        groups = groups.where(
            or_(
                TagGroup.applies_to.is_(None),
                cast(TagGroup.applies_to, String).contains(f'"{entity}"'),
            )
        )

    listing = union_all(tags, groups).subquery()
    total = db.scalar(select(func.count()).select_from(listing)) or 0
    rows = (
        db.execute(
            select(listing).order_by(listing.c.position, listing.c.id).offset(offset).limit(limit)
        )
        .mappings()
        .all()
    )
    group_ids = [row.id for row in rows if row.kind == "group"]

    if group_ids:
        counts = dict(
            db.execute(
                select(Tag.group_id, func.count())
                .where(Tag.group_id.in_(group_ids))
                .group_by(Tag.group_id)
            ).all()
        )
    else:
        counts = {}

    return Page(
        items=[RegistryListingRow(**row, member_count=counts.get(row.id, 0)) for row in rows],
        total=total,
        offset=offset,
        limit=limit,
    )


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
            if member.id is None:
                tag = Tag(id=uuid4())
            else:
                tag = require(db, Tag, member.id)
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
    if is_new and (member.source is None or member.icon is None):
        raise problem("Enter a name and choose an icon for the new tag.", "name")
    if member.before_group and member.before_group.group_id != tag.group_id:
        raise HTTPException(412, "A tag moved to a different group. Reload before saving.")
    if member.id is not None and (member.before_name is not None or member.before_icon is not None):
        db.get(Tag, tag.id, with_for_update=True)
        current = definition(db, tag.id)
        if (member.before_name is not None and member.before_name != current.name) or (
            member.before_icon is not None and member.before_icon != current.icon
        ):
            raise HTTPException(412, "A member tag changed. Reload before saving.")

    was_public = bool(member.translation_changes) and owner_supports_public_hike(db, "tag", tag.id)
    finish = member.prepare_translations(db, tag.id, "tag")
    if member.source is not None:
        validate_editor_name(db, tag, member.source.name, member.similarity_acknowledgment)
    if member.icon is not None:
        tag.icon = member.icon

    tag.group_id = group.id
    tag.applies_to = None
    tag.position = position
    db.add(tag)
    db.flush()
    if member.source is not None:
        set_source(db, "tag", tag, member.source.model_dump())

    result = finish()
    require_editorial_completeness(db, "tag", tag.id, was_linked_to_public_hike=was_public)

    return result


@router.post("/groups", openapi_extra=ADMIN, status_code=201)
def create_group(payload: TagGroupEdit, db: DatabaseSession) -> TagGroupDefinition:
    lock_tracking(db)
    lock_registry(db)
    group = TagGroup(id=uuid4(), name=payload.name, position=len(global_items(db)))
    db.add(group)
    db.flush()

    return change_group_scope(db, group, payload)


@router.put("/groups/{group_id}", openapi_extra=ADMIN)
def update_group(group_id: UUID, payload: TagGroupEdit, db: DatabaseSession) -> TagGroupDefinition:
    lock_tracking(db)
    lock_registry(db)

    return change_group_scope(db, require(db, TagGroup, group_id), payload)


def deletion_preview(
    db: Session, definition: Tag | TagGroup, detached: list[Tag]
) -> TagDeletionPreview:
    group: TagGroup | None
    if isinstance(definition, TagGroup):
        group = definition
        kind = "group"
        tags = tag_summaries(db, [tag.id for tag in detached])
        name = definition.name
    else:
        if definition.group_id:
            group = db.get(TagGroup, definition.group_id)
        else:
            group = None

        kind = "tag"
        tags = tag_summaries(db, [definition.id])
        name = tags[0].name

    ids = [tag.id for tag in tags]
    usage = usage_query()
    affected = (
        select(usage)
        .where(usage.c.tag_id.in_(ids))
        .order_by(usage.c.entity, usage.c.id, usage.c.tag_id)
    )
    assignments = []
    for row in db.execute(affected):
        owner = usage_row(row)
        assignments.append(TagDeletionAssignment(**owner.model_dump(), tag_id=row.tag_id))

    group_id = None
    scope = None
    group_details = None
    if group:
        group_id = str(group.id)
        scope = group.applies_to
        group_details = TagGroupWrite(name=group.name, applies_to=scope)

    # Keep the confirmation bound to scope, membership and every affected assignment.
    signature = consequence_signature(
        [
            kind,
            str(definition.id),
            group_id,
            scope,
            [str(tag.id) for tag in detached],
            [(row.entity, str(row.id), str(row.tag_id)) for row in assignments],
        ]
    )
    detached_members = []
    if kind == "group":
        detached_members = [PublishedTag(id=tag.id, name=tag.name, icon=tag.icon) for tag in tags]

    return TagDeletionPreview(
        signature=signature,
        name=name,
        group=group_details,
        members=detached_members,
        assignments=assignments,
    )


def confirm_deletion(payload: TagDeletionConfirmation, preview: TagDeletionPreview) -> None:
    if payload.signature != preview.signature:
        raise HTTPException(
            409,
            {
                "code": "tag_deletion_changed",
                "message": "The deletion consequences changed. Review them before confirming again.",
                "preview": preview.model_dump(mode="json"),
            },
        )


@router.get("/groups/{group_id}/deletion", openapi_extra=ADMIN)
def group_deletion_preview(group_id: UUID, db: DatabaseSession) -> TagDeletionPreview:
    lock_registry(db, shared=True)

    return deletion_preview(db, require(db, TagGroup, group_id), members(db, group_id))


@router.delete("/groups/{group_id}", openapi_extra=ADMIN, status_code=204)
def delete_group(group_id: UUID, payload: TagDeletionConfirmation, db: DatabaseSession) -> Response:
    lock_registry(db)
    group = require(db, TagGroup, group_id)
    detached = members(db, group_id)
    confirm_deletion(payload, deletion_preview(db, group, detached))
    items = global_items(db)
    index = items.index(group)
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
    was_public = bool(payload.translation_changes) and owner_supports_public_hike(db, "tag", tag.id)
    finish = payload.prepare_translations(db, tag.id, "tag")
    previous = tag.group_id
    validate_editor_name(db, tag, payload.source.name, payload.similarity_acknowledgment)

    if payload.group_id:
        group = require(db, TagGroup, payload.group_id)
    else:
        group = None
    if tag.position is None or previous != payload.group_id:
        if group:
            tag.position = len(members(db, group.id))
        else:
            tag.position = len(global_items(db))

    tag.group_id = payload.group_id

    if group:
        tag.applies_to = None
    else:
        tag.applies_to = payload.applies_to

    tag.icon = payload.icon
    db.add(tag)
    db.flush()
    set_source(db, "tag", tag, payload.source.model_dump())
    affected = [tag]
    if group:
        affected = members(db, group.id)

    validate_usage(db, affected, group)
    renumber(global_items(db))
    if previous and previous != payload.group_id:
        renumber(members(db, previous))

    result = definition(db, tag.id)
    result.section_translations = finish() or None
    require_editorial_completeness(db, "tag", tag.id, was_linked_to_public_hike=was_public)
    db.commit()

    return result


@router.post("", openapi_extra=ADMIN, status_code=201)
def create_tag(payload: TagWrite, db: DatabaseSession) -> TagDefinition:
    lock_tracking(db)
    lock_registry(db)

    return save_tag(db, Tag(id=uuid4()), payload)


@router.patch("/{tag_id}", openapi_extra=ADMIN)
def patch_tag(tag_id: UUID, patch: TranslatedSectionPatch, db: DatabaseSession) -> TagDefinition:
    lock_tracking(db)
    lock_registry(db)
    tag = require(db, Tag, tag_id)
    current = definition(db, tag_id)
    group_id = None
    if current.group_id:
        group_id = str(current.group_id)

    fields = {
        "source": {"name": current.name},
        "icon": current.icon,
        "applies_to": current.model_dump(mode="json")["applies_to"],
        "group_id": group_id,
        "similarity_acknowledgment": None,
    }
    payload = patch.validate_values(TagWrite, patch.apply(fields))
    payload.translation_changes = patch.translation_changes

    return save_tag(db, tag, payload)


@router.get("/{tag_id}/deletion", openapi_extra=ADMIN)
def tag_deletion_preview(tag_id: UUID, db: DatabaseSession) -> TagDeletionPreview:
    lock_registry(db, shared=True)

    return deletion_preview(db, require(db, Tag, tag_id), [])


@router.delete("/{tag_id}", openapi_extra=ADMIN, status_code=204)
def delete_tag(tag_id: UUID, payload: TagDeletionConfirmation, db: DatabaseSession) -> Response:
    # Serialize the last-tag check with publication and discovery normalization.
    lock_tracking(db)
    lock_registry(db)
    tag = require(db, Tag, tag_id)
    confirm_deletion(payload, deletion_preview(db, tag, []))
    if db.scalar(
        select(Hike.id)
        .where(
            Hike.published,
            ~Hike.provisional,
            select(HikeTag.hike_id)
            .where(HikeTag.hike_id == Hike.id, HikeTag.tag_id == tag.id)
            .exists(),
            ~select(HikeTag.hike_id)
            .where(HikeTag.hike_id == Hike.id, HikeTag.tag_id != tag.id)
            .exists(),
        )
        .limit(1)
    ):
        raise HTTPException(
            409, "Assign another tag to published hikes before deleting their last tag."
        )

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
