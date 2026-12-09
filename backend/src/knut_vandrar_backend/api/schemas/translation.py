"""Contracts for the managed translation fields."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from knut_vandrar_backend.translations.fields import MissingPolicy, TargetLocale, present
from knut_vandrar_backend.translations.lifecycle import Action, Unit


class FieldTranslationRead(BaseModel):
    field_type: str
    owner_id: UUID
    locale: TargetLocale
    locale_enabled: bool = True
    label: str
    long: bool
    source: str | None
    target: str | None
    source_fingerprint: str | None
    source_revision: UUID | None
    target_revision: UUID | None
    source_changed_at: datetime | None
    target_changed_at: datetime | None
    availability: Literal["not_applicable", "missing", "available"]
    freshness: Literal["current", "outdated"] | None
    protected: bool
    approved: bool
    retranslation_requested: bool
    provider: str | None
    model: str | None
    configuration_fingerprint: str | None
    generated_at: datetime | None
    missing_policy: MissingPolicy = "optional"
    configuration_id: UUID | None = None
    configuration_name: str | None = None
    processing: Literal["queued", "running", "failed"] | None = None
    failure: str | None = None
    protection_locked: bool = False

    @classmethod
    def from_unit(cls, unit: Unit) -> "FieldTranslationRead":
        state = unit.state
        available = present(unit.target)
        return cls(
            field_type=unit.field.key,
            owner_id=unit.owner_id,
            locale=unit.locale,
            label=unit.field.label,
            long=unit.field.long,
            source=unit.source,
            target=unit.target if available else None,
            source_fingerprint=unit.source_fingerprint,
            source_revision=unit.source_revision,
            target_revision=unit.revision,
            source_changed_at=unit.source_changed_at,
            target_changed_at=state.text_changed_at if state else None,
            availability="available"
            if available
            else "missing"
            if present(unit.source)
            else "not_applicable",
            freshness=("current" if unit.current else "outdated") if available else None,
            protected=unit.protected,
            approved=unit.approved,
            retranslation_requested=unit.retranslation_requested,
            provider=state.provider if state else None,
            model=state.model if state else None,
            configuration_fingerprint=state.configuration_fingerprint if state else None,
            generated_at=state.generated_at if state else None,
        )


class FieldTranslationWrite(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Action
    source_fingerprint: str
    source_revision: UUID | None
    target_revision: UUID | None
    text: str | None = None
    confirm_protected_removal: bool = False


class TranslatedSectionRead(BaseModel):
    section_translations: list[FieldTranslationRead] | None = None


class LocaleTranslationWrite(FieldTranslationWrite):
    locale: TargetLocale


class FieldTranslationBatch(BaseModel):
    changes: list[LocaleTranslationWrite] = Field(min_length=1, max_length=2)


class GlossaryTerm(BaseModel):
    source_term: str = Field(min_length=1, max_length=300)
    target_term: str | None = Field(default=None, max_length=300)
    context: str | None = None
    do_not_translate: bool = False


class LanguageConfiguration(BaseModel):
    instructions: str
    glossary: list[GlossaryTerm]


class TranslationConfigurationWrite(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=120)
    model: str = Field(min_length=1, max_length=120, pattern=r"^[a-zA-Z0-9._:-]+$")
    reasoning_effort: str = Field(min_length=1, max_length=20, pattern=r"^[a-z]+$")
    instructions: str
    swedish: LanguageConfiguration
    czech: LanguageConfiguration


class TranslationConfigurationRead(TranslationConfigurationWrite):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    field_types: list[str] = Field(default_factory=list)
    active: bool = False


class DuplicateConfiguration(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=120)


class FieldPolicyWrite(BaseModel):
    model_config = ConfigDict(extra="forbid")
    configuration_id: UUID | None
    missing: MissingPolicy


class FieldPolicyChange(FieldPolicyWrite):
    field_type: str
    expected: FieldPolicyWrite


class FieldPolicyRead(FieldPolicyWrite):
    model_config = ConfigDict(from_attributes=True)
    field_type: str
    label: str
    long: bool
    allowed_missing: list[MissingPolicy]
    default_missing: MissingPolicy
    searchable: bool
    owner_type: str
    active: bool = False


class TranslationOwnerRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    entity: str
    id: UUID
    title: str
    hike_id: UUID | None
    path: str


class TranslationBlocker(BaseModel):
    owner: TranslationOwnerRead
    owner_id: UUID | None = None
    nested_title: str | None = None
    field_type: str
    field_label: str
    locale: Literal["en", "sv", "cs"]
    reason: Literal["missing_text", "invalid_slug"]
