"""Manage reusable configurations and explicit field assignments."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.auth import require_admin_auth
from knut_vandrar_backend.api.schemas.translation import (
    DuplicateConfiguration,
    FieldPolicyChange,
    FieldPolicyRead,
    FieldPolicyWrite,
    TranslationConfigurationRead,
    TranslationConfigurationWrite,
)
from knut_vandrar_backend.database.dependencies import get_db
from knut_vandrar_backend.models.translation import (
    TranslationConfiguration,
    TranslationFieldPolicy,
    TranslationJob,
)
from knut_vandrar_backend.translations import model_catalog
from knut_vandrar_backend.translations.configuration import missing_policy
from knut_vandrar_backend.translations.fields import FIELDS, STORES
from knut_vandrar_backend.translations.lifecycle import ACTIVE, active_jobs
from knut_vandrar_backend.translations.model_catalog import (
    CatalogError,
    ModelCapabilityError,
    TranslationModel,
    model_status,
    require_model,
)

DatabaseSession = Annotated[Session, Depends(get_db)]
router = APIRouter(
    prefix="/api/translations",
    tags=["translation configuration"],
    dependencies=[Depends(require_admin_auth)],
)


class ConfigurationLink(BaseModel):
    id: UUID
    name: str


class ConfiguredModel(TranslationModel):
    configurations: list[ConfigurationLink]


class ModelCatalog(BaseModel):
    models: list[ConfiguredModel]
    error: CatalogError | None


@router.get("/models", openapi_extra={"x-admin-only": True})
def translation_models(db: DatabaseSession) -> ModelCatalog:
    configurations: dict[str, list[ConfigurationLink]] = {}
    for model, configuration_id, name in db.execute(
        select(
            TranslationConfiguration.model,
            TranslationConfiguration.id,
            TranslationConfiguration.name,
        ).order_by(TranslationConfiguration.name, TranslationConfiguration.id)
    ):
        configurations.setdefault(model, []).append(
            ConfigurationLink(id=configuration_id, name=name)
        )
    inventory, error = model_catalog.model_inventory()
    models = (
        model_status(model, inventory)
        for model in sorted(configurations.keys() | (inventory or {}).keys())
    )

    return ModelCatalog(
        models=[
            ConfiguredModel(
                **model.model_dump(),
                configurations=configurations.get(model.id, []),
            )
            for model in models
            if model.id in configurations or model.selectable
        ],
        error=error,
    )


def require_configuration_capability(model: str, effort: str) -> None:
    inventory, _ = model_catalog.model_inventory()
    try:
        require_model(model, inventory, effort, configuring=True)
    except ModelCapabilityError as exc:
        raise HTTPException(exc.status, str(exc)) from exc


def require_configuration(
    db: Session, configuration_id: UUID, *, lock: bool = False
) -> TranslationConfiguration:
    record = db.get(TranslationConfiguration, configuration_id, with_for_update=lock or None)
    if record is None:
        raise HTTPException(404, "Translation configuration not found")

    return record


def configuration_read(
    db: Session, record: TranslationConfiguration, policies: list[TranslationFieldPolicy]
) -> TranslationConfigurationRead:
    result = TranslationConfigurationRead.model_validate(record)
    result.field_types = sorted(
        policy.field_type for policy in policies if policy.configuration_id == record.id
    )
    result.active = active_jobs(db, TranslationJob.configuration_id == record.id)

    return result


def save_configuration(
    db: Session, record: TranslationConfiguration
) -> TranslationConfigurationRead:
    db.add(record)
    try:
        db.flush()
        result = configuration_read(db, record, list(db.scalars(select(TranslationFieldPolicy))))
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            409, "A translation configuration with this name already exists"
        ) from exc

    return result


@router.get("/configurations", openapi_extra={"x-admin-only": True})
def list_configurations(db: DatabaseSession) -> list[TranslationConfigurationRead]:
    policies = list(db.scalars(select(TranslationFieldPolicy)))
    return [
        configuration_read(db, record, policies)
        for record in db.scalars(
            select(TranslationConfiguration).order_by(TranslationConfiguration.name)
        )
    ]


@router.post("/configurations", status_code=201)
def create_configuration(
    payload: TranslationConfigurationWrite, db: DatabaseSession
) -> TranslationConfigurationRead:
    require_configuration_capability(payload.model, payload.reasoning_effort)
    return save_configuration(db, TranslationConfiguration(**payload.model_dump()))


@router.put("/configurations/{configuration_id}")
def edit_configuration(
    configuration_id: UUID, payload: TranslationConfigurationWrite, db: DatabaseSession
) -> TranslationConfigurationRead:
    record = require_configuration(db, configuration_id, lock=True)
    require_configuration_idle(db, configuration_id)
    require_configuration_capability(payload.model, payload.reasoning_effort)
    for key, value in payload.model_dump().items():
        setattr(record, key, value)

    return save_configuration(db, record)


@router.post("/configurations/{configuration_id}/duplicate", status_code=201)
def duplicate_configuration(
    configuration_id: UUID, payload: DuplicateConfiguration, db: DatabaseSession
) -> TranslationConfigurationRead:
    original = require_configuration(db, configuration_id)
    require_configuration_capability(original.model, original.reasoning_effort)
    values = TranslationConfigurationWrite.model_validate(
        original, from_attributes=True
    ).model_dump(exclude={"name"})

    return save_configuration(db, TranslationConfiguration(name=payload.name, **values))


@router.delete("/configurations/{configuration_id}", status_code=204)
def delete_configuration(configuration_id: UUID, db: DatabaseSession) -> Response:
    record = require_configuration(db, configuration_id, lock=True)
    require_configuration_idle(db, configuration_id)
    if (
        db.scalar(
            select(TranslationFieldPolicy.field_type)
            .where(TranslationFieldPolicy.configuration_id == configuration_id)
            .limit(1)
        )
        is not None
    ):
        raise HTTPException(409, "Reassign the fields using this configuration before deleting it")
    db.delete(record)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "This translation configuration is assigned to a field") from exc

    return Response(status_code=204)


def require_configuration_idle(db: Session, configuration_id: UUID) -> None:
    if active_jobs(db, TranslationJob.configuration_id == configuration_id):
        raise HTTPException(
            409, "Wait for translation processing to finish before changing this configuration"
        )


def read_policy(policy: TranslationFieldPolicy, active: bool) -> FieldPolicyRead:
    field = FIELDS[policy.field_type]
    return FieldPolicyRead(
        field_type=field.key,
        label=field.label,
        long=field.long,
        configuration_id=policy.configuration_id,
        missing=missing_policy(policy),
        allowed_missing=list(field.allowed_missing),
        default_missing=field.default_missing,
        searchable=field.searchable,
        owner_type=STORES[field.owner].entity,
        active=active,
    )


@router.get("/policies", openapi_extra={"x-admin-only": True})
def list_policies(db: DatabaseSession) -> list[FieldPolicyRead]:
    policies = {policy.field_type: policy for policy in db.scalars(select(TranslationFieldPolicy))}
    active = set(
        db.scalars(
            select(TranslationJob.field_type).where(TranslationJob.status.in_(ACTIVE)).distinct()
        )
    )

    return [read_policy(policies[key], key in active) for key in FIELDS]


@router.put("/policies/{kind}/{name}")
def edit_policy(
    kind: str, name: str, payload: FieldPolicyWrite, db: DatabaseSession
) -> FieldPolicyRead:
    result = apply_policy(db, f"{kind}.{name}", payload)
    commit_policies(db)

    return result


@router.put("/policies")
def edit_field_assignments(
    changes: list[FieldPolicyChange], db: DatabaseSession
) -> list[FieldPolicyRead]:
    if len({item.field_type for item in changes}) != len(changes):
        raise HTTPException(422, "Each field can be changed only once per submission")

    # Take row locks in the same order for every submission, then commit the group together.
    assignments = []
    for change in sorted(changes, key=lambda item: item.field_type):
        updated = apply_policy(db, change.field_type, change, change.expected)
        assignments.append(updated)
    commit_policies(db)

    return assignments


def apply_policy(
    db: Session,
    field_type: str,
    payload: FieldPolicyWrite,
    expected: FieldPolicyWrite | None = None,
) -> FieldPolicyRead:
    field = FIELDS.get(field_type)
    if field is None:
        raise HTTPException(404, "Unknown translation field")
    if payload.missing not in field.allowed_missing:
        raise HTTPException(422, f"{field.label} is permanently required")
    policy = db.get(TranslationFieldPolicy, field_type, with_for_update=True)
    if policy is None:
        raise HTTPException(409, "Register the field assignment in a migration")
    if expected is not None and (expected.configuration_id, expected.missing) != (
        policy.configuration_id,
        missing_policy(policy),
    ):
        raise HTTPException(
            412, "A field assignment changed. Refresh and review the current values."
        )
    active = active_jobs(db, TranslationJob.field_type == field_type)
    if active and payload.configuration_id != policy.configuration_id:
        raise HTTPException(
            409, "Wait for translation processing to finish before reassigning this field"
        )
    if payload.configuration_id is not None and payload.configuration_id != policy.configuration_id:
        require_configuration(db, payload.configuration_id)
    policy.configuration_id = payload.configuration_id
    policy.missing = payload.missing

    return read_policy(policy, active)


def commit_policies(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            409, "The selected configuration changed. Reload the assignments and try again."
        ) from exc
