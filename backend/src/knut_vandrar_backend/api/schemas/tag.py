"""Editorial tag reads and writes."""

from typing import Annotated, Literal
from uuid import UUID

from pydantic import AfterValidator, BaseModel, ConfigDict, Field

from knut_vandrar_backend.api.editing import SectionTranslations
from knut_vandrar_backend.api.schemas.translation import TranslatedSectionRead
from knut_vandrar_backend.models.tag import TagEntity
from knut_vandrar_backend.tags.icons import IconReference
from knut_vandrar_backend.translations.fields import nonblank, source_schema

TagName = Annotated[str, Field(min_length=1, max_length=200), AfterValidator(nonblank)]


def selected_types(value: list[TagEntity]) -> list[TagEntity]:
    if len(set(value)) != len(value):
        raise ValueError("Choose each supported type once.")
    return [kind for kind in TagEntity if kind in value]


TagScope = Annotated[list[TagEntity], Field(min_length=1), AfterValidator(selected_types)] | None


class TagAssignments(BaseModel):
    tag_ids: list[UUID] = Field(default_factory=list)


class PublishedTag(BaseModel):
    id: UUID
    name: str
    icon: str


class TagEnglish(BaseModel):
    model_config = ConfigDict(json_schema_extra=source_schema("tag"))
    name: TagName


class TagUsage(BaseModel):
    id: UUID
    name: str
    entity: TagEntity


class TagUsageSummary(BaseModel):
    entity: TagEntity
    count: int
    first: TagUsage


class TagSummary(PublishedTag):
    group_id: UUID | None
    group_name: str | None
    applies_to: TagScope
    position: int


class TagDefinition(TagSummary, TranslatedSectionRead):
    usage_count: int


class TagWrite(SectionTranslations):
    english: TagEnglish
    icon: IconReference
    applies_to: TagScope = None
    group_id: UUID | None = None
    similarity_acknowledgment: str | None = Field(default=None, pattern=r"^[a-f0-9]{64}$")


class TagGroupWrite(BaseModel):
    name: TagName
    applies_to: TagScope = None


class TagGroupSummary(TagGroupWrite):
    id: UUID
    position: int


class TagGroupDefinition(TagGroupSummary):
    members: list[TagDefinition]


class TagDeletionConfirmation(BaseModel):
    signature: str = Field(pattern=r"^[a-f0-9]{64}$")


class TagDeletionAssignment(TagUsage):
    tag_id: UUID


class TagDeletionPreview(TagDeletionConfirmation):
    name: str
    group: TagGroupWrite | None = None
    members: list[PublishedTag] = Field(default_factory=list)
    assignments: list[TagDeletionAssignment]


class RegistryMembership(BaseModel):
    group_id: UUID | None


class TagMemberWrite(SectionTranslations):
    id: UUID | None = None
    english: TagEnglish | None = None
    icon: IconReference | None = None
    similarity_acknowledgment: str | None = Field(default=None, pattern=r"^[a-f0-9]{64}$")
    before_group: RegistryMembership | None = None
    before_name: str | None = None
    before_icon: IconReference | None = None


class TagGroupEdit(TagGroupWrite):
    members: list[TagMemberWrite] | None = None
    expected_members: list[UUID] | None = None
    before: TagGroupWrite | None = None


class MembershipPreview(BaseModel):
    members: list[UUID]
    applies_to: TagScope = None
    candidates: list[UUID] | None = Field(default=None, max_length=100)


class MembershipAvailability(BaseModel):
    tag_id: UUID
    reason: Literal["scope", "conflict"]
    conflicting_tag: str | None = None
    affected: list[TagUsage] = Field(default_factory=list)


class RegistryItem(BaseModel):
    kind: Literal["tag", "group"]
    id: UUID


class TagOrder(BaseModel):
    before: list[RegistryItem]
    order: list[RegistryItem]


class TagRegistryRead(BaseModel):
    order: list[RegistryItem]
    tags: list[TagSummary]
    groups: list[TagGroupSummary]


class RegistryListingRow(RegistryItem):
    name: str
    icon: str | None
    applies_to: TagScope
    member_count: int
    matching_member: str | None


class TagLookup(BaseModel):
    ids: list[UUID]


class TagOption(TagSummary):
    usage_count: int | None = None
