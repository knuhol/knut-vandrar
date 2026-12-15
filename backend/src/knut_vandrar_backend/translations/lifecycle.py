"""Field-level translation operations serialized under the owning content row."""

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Literal
from uuid import UUID, uuid4

from sqlalchemy import case, delete, select, update
from sqlalchemy.orm import Session

from knut_vandrar_backend.models.hike import Hike, HikeSlugAlias, HikeTranslation
from knut_vandrar_backend.models.translation import (
    FieldSourceRevision,
    FieldTranslation,
    FieldTranslationHistory,
    TranslationJob,
)
from knut_vandrar_backend.translations.configuration import policy_for
from knut_vandrar_backend.translations.core import unique_slug
from knut_vandrar_backend.translations.errors import (
    InvalidTranslation,
    TranslationConflict,
    TranslationContextChanged,
)
from knut_vandrar_backend.translations.fields import (
    FIELDS_BY_OWNER,
    SOURCE,
    STORES,
    TARGETS,
    TargetLocale,
    TextField,
    fingerprint,
    present,
)
from knut_vandrar_backend.translations.public import public_hike

ACTIVE = ("queued", "running")
UNCERTAIN_OUTCOME = "provider_outcome_uncertain"
UNRESOLVED_OUTCOMES = ("pending", "uncertain")
ArticleSource = Literal["en", "cs", "unknown"]
Action = Literal[
    "save",
    "approve",
    "revoke_approval",
    "protect",
    "remove_protection",
    "promote",
    "request_retranslation",
    "cancel_retranslation",
]


@dataclass(frozen=True)
class Unit:
    field: TextField
    owner_id: UUID
    locale: TargetLocale
    source: str | None
    target: str | None
    source_revision: UUID | None
    state: FieldTranslation | None
    source_changed_at: datetime | None = None
    article_source: str | None = None

    @property
    def revision(self) -> UUID | None:
        if self.state:
            return self.state.revision

        return None

    @property
    def content_revision(self) -> UUID | None:
        if self.state:
            return self.state.content_revision

        return None

    @property
    def retranslation_requested(self) -> bool:
        return bool(
            self.state
            and self.state.retranslation_requested
            and present(self.source)
            and present(self.target)
        )

    @property
    def source_review_required(self) -> bool:
        return bool(self.state and self.state.source_review_required)

    @property
    def source_fingerprint(self) -> str | None:
        return fingerprint(self.source)

    @property
    def current(self) -> bool:
        return bool(
            self.source_fingerprint
            and self.state
            and present(self.target)
            and not self.state.source_review_required
            and self.state.source_fingerprint == self.source_fingerprint
        )

    @property
    def protected(self) -> bool:
        return bool(self.state and self.state.protected and present(self.target))

    @property
    def approved(self) -> bool:
        return bool(self.state and self.state.approved and present(self.target))

    def require_context(
        self,
        source_revision: UUID | None,
        source_fingerprint: str | None,
        target_revision: UUID | None,
    ) -> None:
        if (self.source_revision, self.source_fingerprint, self.revision) != (
            source_revision,
            source_fingerprint,
            target_revision,
        ):
            raise TranslationContextChanged(self.field.key)


@dataclass(frozen=True)
class Generation:
    provider: str
    model: str
    configuration_fingerprint: str
    generated_at: datetime


def lock_owner(db: Session, field: TextField, owner_id: UUID) -> Any:
    return db.get(STORES[field.owner].owner, owner_id, with_for_update=True, populate_existing=True)


def read_unit(db: Session, field: TextField, owner_id: UUID, locale: TargetLocale) -> Unit:
    store = STORES[field.owner]
    source_row = store.read(db, owner_id, SOURCE)
    target_row = store.read(db, owner_id, locale)
    rev = db.get(FieldSourceRevision, (field.key, owner_id), populate_existing=True)
    state = db.get(FieldTranslation, (field.key, owner_id, locale), populate_existing=True)
    revision = None
    changed_at = None
    if rev:
        revision = rev.revision
        changed_at = rev.changed_at

    return Unit(
        field,
        owner_id,
        locale,
        getattr(source_row, field.name, None),
        getattr(target_row, field.name, None),
        revision,
        state,
        changed_at,
        getattr(target_row, "article_source_locale", None),
    )


def supersede(db: Session, field: TextField, owner_id: UUID, locale: str | None = None) -> None:
    query = update(TranslationJob).where(
        TranslationJob.field_type == field.key,
        TranslationJob.entity_id == owner_id,
        TranslationJob.status.in_(ACTIVE),
    )
    if locale is not None:
        query = query.where(TranslationJob.target_locale == locale)

    retire_writeback(db, query)


def retire_writeback(db: Session, query: Any) -> None:
    dispatched = TranslationJob.provider_outcome == "pending"
    db.execute(
        query.values(
            status="superseded",
            claim_token=case((dispatched, TranslationJob.claim_token)),
            claim_expires_at=case((dispatched, TranslationJob.claim_expires_at)),
        )
    )


def active_jobs(db: Session, *conditions: Any) -> bool:
    return (
        db.scalar(
            select(TranslationJob.id).where(TranslationJob.status.in_(ACTIVE), *conditions).limit(1)
        )
        is not None
    )


def active_unit(db: Session, unit: Unit) -> bool:
    return active_jobs(
        db,
        TranslationJob.field_type == unit.field.key,
        TranslationJob.entity_id == unit.owner_id,
        TranslationJob.target_locale == unit.locale,
    )


def require_protection_editable(db: Session, unit: Unit) -> None:
    if active_unit(db, unit):
        raise TranslationConflict(
            {
                "code": "translation_work_active",
                "message": "Wait for translation processing to finish before changing protection.",
            },
        )


def track_source_changes(
    db: Session,
    kind: str,
    owner_id: UUID,
    previous: Any,
    incoming: dict[str, Any],
    confirmed: dict[str, dict[str, UUID]] | None = None,
) -> None:
    """Record field changes and remove targets before clearing their Czech source.

    Call while holding the owner lock, before updating the Czech row.
    """
    for field in FIELDS_BY_OWNER[kind]:
        if field.name not in incoming:
            continue

        old = getattr(previous, field.name, None)
        new = incoming[field.name]
        if old == new:
            continue
        if not present(new):
            remove_targets(db, field, owner_id, (confirmed or {}).get(field.key, {}))

        state = db.get(FieldSourceRevision, (field.key, owner_id), populate_existing=True)
        if state is None:
            state = FieldSourceRevision(field_type=field.key, owner_id=owner_id)
            db.add(state)

        state.revision = uuid4()
        state.changed_at = datetime.now(UTC)
        supersede(db, field, owner_id)

    db.flush()


def remove_targets(
    db: Session, field: TextField, owner_id: UUID, confirmation: dict[str, UUID]
) -> None:
    units = [read_unit(db, field, owner_id, locale) for locale in TARGETS]
    protected = {unit.locale: unit.revision for unit in units if unit.protected}
    if protected != confirmation:
        raise TranslationConflict(
            {
                "code": "protected_translation_removal",
                "field": field.key,
                "targets": {locale: str(revision) for locale, revision in protected.items()},
            },
        )

    for unit in units:
        if present(unit.target):
            write_target(db, unit, field.empty, action="source_removed")


def normalize_text(field: TextField, value: str | None) -> str | None:
    try:
        return field.clean(value)
    except ValueError as exc:
        raise InvalidTranslation(str(exc)) from exc


def editorial_action(unit: Unit, value: str | None) -> Action | None:
    if not present(unit.source) or not present(value):
        return None
    if value != unit.target:
        return "save"
    if not unit.current:
        return "promote"
    if not unit.approved and not unit.retranslation_requested:
        return "approve"

    return None


def apply_action(
    db: Session,
    unit: Unit,
    action: Action,
    text: str | None = None,
    *,
    rebase_source: bool = False,
    article_source: ArticleSource | None = None,
) -> None:
    if not present(unit.source):
        raise InvalidTranslation("Add Czech source text first")
    if article_source and (
        action != "save"
        or unit.field.key != "hike.description_markdown"
        or article_source == unit.locale
    ):
        raise InvalidTranslation("Choose the original language for this translated article.")
    if action == "save":
        value = normalize_text(unit.field, text)
        if value == unit.target and not rebase_source:
            if article_source and present(value):
                store = STORES[unit.field.owner]
                row = store.read(db, unit.owner_id, unit.locale)
                origin = None
                if article_source != "unknown":
                    origin = article_source

                if row.article_source_locale != origin:
                    row.article_source_locale = origin
                    if unit.state is not None:
                        unit.state.revision = uuid4()
                        record_history(
                            db, unit, unit.state, "article_origin", value, article_source=origin
                        )
                    db.flush()
            return
        if not (present(value) or present(unit.target)):
            return
        if present(value) and not unit.protected:
            require_protection_editable(db, unit)

        write_target(db, unit, value, action="manual", article_source=article_source)

        return
    if not present(unit.target) or unit.state is None:
        raise InvalidTranslation("This action requires an existing translation")

    state = unit.state
    match action:
        case "request_retranslation" | "cancel_retranslation":
            if active_unit(db, unit):
                raise TranslationConflict(
                    {
                        "code": "translation_work_active",
                        "message": "Wait for translation processing to finish before changing the request.",
                    },
                )

            requested = action == "request_retranslation"
            if requested and (
                unit.protected or policy_for(db, unit.field, lock=True).configuration_id is None
            ):
                raise InvalidTranslation(
                    "Only unprotected translations with an AI configuration can request retranslation",
                )
            if requested == state.retranslation_requested:
                return

            state.retranslation_requested = requested
        case "approve":
            if not unit.current:
                raise InvalidTranslation("Promote the outdated translation to current first")

            state.approved = True
        case "revoke_approval":
            state.approved = False
        case "protect":
            if not state.protected:
                require_protection_editable(db, unit)

            state.protected = True
        case "remove_protection":
            if state.protected:
                require_protection_editable(db, unit)

            state.protected = False
        case "promote":
            state.source_fingerprint = unit.source_fingerprint
            state.source_review_required = False
            state.approved = True
    state.revision = uuid4()
    if action == "promote" and not unit.retranslation_requested:
        supersede(db, unit.field, unit.owner_id, unit.locale)

    record_history(db, unit, state, action, unit.target)
    db.flush()


def write_target(
    db: Session,
    unit: Unit,
    value: str | None,
    *,
    action: str,
    generation: Generation | None = None,
    restored: dict[str, Any] | None = None,
    article_source: ArticleSource | None = None,
) -> None:
    field = unit.field
    if generation is not None and (unit.protected or not present(unit.source)):
        raise ValueError("The translation target is no longer eligible")

    store = STORES[field.owner]
    row = store.read(db, unit.owner_id, unit.locale)
    if row is None:
        row = store.row(
            **{store.owner_key: unit.owner_id},
            locale_code=unit.locale,
            **{item.name: item.empty for item in FIELDS_BY_OWNER[field.owner]},
        )
        if field.owner == "hike":
            english = store.read(db, unit.owner_id, SOURCE)

            if field.name == "title":
                title = value
            else:
                title = getattr(english, "title", None)

            row.slug = unique_slug(db, unit.locale, title or str(unit.owner_id), unit.owner_id)

        db.add(row)
    elif field.key == "hike.title":
        if present(value):
            assert value is not None
            update_slug(db, row, value)
        else:
            preserve_public_slug(db, row)

    state = unit.state
    if state is None:
        state = FieldTranslation(
            field_type=field.key, owner_id=unit.owner_id, target_locale=unit.locale
        )
        db.add(state)
    if present(unit.target) and unit.state is not None:
        record_history(db, unit, state, "replaced", unit.target, article_source=unit.article_source)
    if generation is not None or unit.target != value or not state.content_revision:
        state.content_revision = uuid4()
    if unit.target != value:
        state.text_changed_at = datetime.now(UTC)

    previous_request = unit.retranslation_requested
    state.revision = uuid4()

    if present(value):
        state.source_fingerprint = unit.source_fingerprint
    else:
        state.source_fingerprint = None

    state.protected = present(value) and generation is None
    state.approved = state.protected
    state.retranslation_requested = False
    state.source_review_required = False
    if generation:
        state.provider = generation.provider
        state.model = generation.model
        state.generated_at = generation.generated_at
        state.configuration_fingerprint = generation.configuration_fingerprint
    else:
        state.provider = None
        state.model = None
        state.generated_at = None
        state.configuration_fingerprint = None

    if restored is not None:
        state.text_changed_at = restored["text_changed_at"]
    if restored is not None and present(value):
        state.retranslation_requested = bool(restored.get("retranslation_requested")) or (
            unit.target == value and previous_request
        )
        for attribute in (
            "source_fingerprint",
            "protected",
            "approved",
            "provider",
            "model",
            "generated_at",
            "configuration_fingerprint",
        ):
            setattr(state, attribute, restored[attribute])

    if field.key == "hike.description_markdown":
        if generation is not None:
            row.article_source_locale = SOURCE
        elif unit.target != value or article_source is not None:
            row.article_source_locale = None
            if article_source != "unknown" and present(value):
                row.article_source_locale = article_source

    setattr(row, field.name, value)
    if generation is None:
        supersede(db, field, unit.owner_id, unit.locale)

    record_history(
        db, unit, state, action, value, article_source=getattr(row, "article_source_locale", None)
    )
    db.flush()


def preserve_public_slug(db: Session, row: HikeTranslation) -> None:
    if (
        not row.hike.published
        or db.scalar(
            select(Hike.id).where(Hike.id == row.hike_id, public_hike(db, row.locale_code))
        )
        is None
    ):
        return

    alias = db.scalar(
        select(HikeSlugAlias).where(
            HikeSlugAlias.locale_code == row.locale_code,
            HikeSlugAlias.slug == row.slug,
        )
    )
    if alias is None:
        db.add(HikeSlugAlias(hike_id=row.hike_id, locale_code=row.locale_code, slug=row.slug))


def update_slug(db: Session, row: HikeTranslation, title: str) -> None:
    slug = unique_slug(db, row.locale_code, title, row.hike_id)
    if slug != row.slug:
        preserve_public_slug(db, row)
        row.slug = slug


def record_history(
    db: Session,
    unit: Unit,
    state: FieldTranslation,
    action: str,
    value: str | None,
    *,
    article_source: str | None = None,
) -> None:
    generated_at = None
    if state.generated_at:
        generated_at = state.generated_at.isoformat()

    db.add(
        FieldTranslationHistory(
            field_type=unit.field.key,
            owner_id=unit.owner_id,
            target_locale=unit.locale,
            action=action,
            snapshot={
                "text": value,
                "article_source_locale": article_source,
                "source_fingerprint": state.source_fingerprint,
                "protected": state.protected,
                "approved": state.approved,
                "retranslation_requested": state.retranslation_requested,
                "source_review_required": state.source_review_required,
                "provider": state.provider,
                "model": state.model,
                "configuration_fingerprint": state.configuration_fingerprint,
                "generated_at": generated_at,
            },
        )
    )


def retire_units(db: Session, owner: str, owner_ids: list[UUID]) -> None:
    if not owner_ids:
        return

    fields = [field.key for field in FIELDS_BY_OWNER[owner]]
    retire_writeback(
        db,
        update(TranslationJob).where(
            TranslationJob.field_type.in_(fields),
            TranslationJob.entity_id.in_(owner_ids),
            TranslationJob.status.in_(ACTIVE),
        ),
    )
    for model in (FieldTranslation, FieldSourceRevision):
        db.execute(delete(model).where(model.field_type.in_(fields), model.owner_id.in_(owner_ids)))
