"""Contracts for the managed translation fields."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from knut_vandrar_backend.translations.editing import FieldTranslationWrite as FieldTranslationWrite
from knut_vandrar_backend.translations.fields import TargetLocale, present
from knut_vandrar_backend.translations.lifecycle import Unit

Availability = Literal["not_applicable", "missing", "available"]
Freshness = Literal["current", "outdated"]


class FieldTranslationRead(BaseModel):
    field_type: str
    owner_id: UUID
    locale: TargetLocale
    locale_enabled: bool = True
    publication_required: bool = True
    label: str
    long: bool
    source: str | None
    target: str | None
    article_source: str | None = None
    source_fingerprint: str | None
    source_revision: UUID | None
    target_revision: UUID | None
    source_changed_at: datetime | None
    target_changed_at: datetime | None
    availability: Availability
    freshness: Freshness | None
    protected: bool
    approved: bool
    retranslation_requested: bool
    source_review_required: bool
    provider: str | None
    model: str | None
    configuration_fingerprint: str | None
    generated_at: datetime | None
    configuration_id: UUID | None = None
    configuration_name: str | None = None
    processing: Literal["queued", "running", "failed"] | None = None
    failure: str | None = None
    protection_locked: bool = False

    @classmethod
    def from_unit(cls, unit: Unit) -> "FieldTranslationRead":
        """Only available translations have freshness, but a cleared field can retain history."""
        target = None
        availability: Availability
        freshness: Freshness | None = None
        if present(unit.target):
            target = unit.target
            availability = "available"
            if unit.current:
                freshness = "current"
            else:
                freshness = "outdated"
        elif present(unit.source):
            availability = "missing"
        else:
            availability = "not_applicable"

        target_changed_at = None
        provider = None
        model = None
        fingerprint = None
        generated_at = None
        if state := unit.state:
            target_changed_at = state.text_changed_at
            provider = state.provider
            model = state.model
            fingerprint = state.configuration_fingerprint
            generated_at = state.generated_at

        return cls(
            field_type=unit.field.key,
            owner_id=unit.owner_id,
            locale=unit.locale,
            label=unit.field.label,
            long=unit.field.long,
            publication_required=unit.field.publication_required,
            source=unit.source,
            target=target,
            article_source=unit.article_source,
            source_fingerprint=unit.source_fingerprint,
            source_revision=unit.source_revision,
            target_revision=unit.revision,
            source_changed_at=unit.source_changed_at,
            target_changed_at=target_changed_at,
            availability=availability,
            freshness=freshness,
            protected=unit.protected,
            approved=unit.approved,
            retranslation_requested=unit.retranslation_requested,
            source_review_required=unit.source_review_required,
            provider=provider,
            model=model,
            configuration_fingerprint=fingerprint,
            generated_at=generated_at,
        )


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
    english: LanguageConfiguration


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


class FieldPolicyChange(FieldPolicyWrite):
    field_type: str
    expected: FieldPolicyWrite


class FieldPolicyRead(FieldPolicyWrite):
    model_config = ConfigDict(from_attributes=True)
    field_type: str
    label: str
    long: bool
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
