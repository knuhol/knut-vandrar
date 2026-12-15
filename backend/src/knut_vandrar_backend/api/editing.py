"""Field-level compare-and-set for editor writes. Call under the owner's row lock."""

from collections.abc import Callable
from copy import deepcopy
from typing import TYPE_CHECKING, Any
from uuid import UUID

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, JsonValue, ValidationError
from sqlalchemy.orm import Session

from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.translations import editing as translation_edits
from knut_vandrar_backend.translations.editing import (
    SectionTranslationChange as SectionTranslationChange,
)
from knut_vandrar_backend.translations.public import owner_is_published, owner_translation_gaps
from knut_vandrar_backend.validation import FieldProblem

if TYPE_CHECKING:
    from knut_vandrar_backend.api.schemas.translation import FieldTranslationRead


def require_draft_owner(db: Session, expected: UUID | None, owner: UUID | None) -> None:
    if expected is None:
        return
    if (
        expected != owner
        or (hike := db.get(Hike, expected, with_for_update=True)) is None
        or hike.published
    ):
        raise HTTPException(412, {"code": "context_changed"})


def check_image_revision(expected: str | None, current: str | None) -> None:
    if expected is not None and expected != (current or "none"):
        raise HTTPException(
            412, [{"loc": ["image"], "msg": "The saved image changed.", "current": current}]
        )


class FieldChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    path: list[str] = Field(min_length=1, max_length=12)
    before: JsonValue
    value: JsonValue


class SectionPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    changes: list[FieldChange] = Field(min_length=1, max_length=512)
    # Publication/lifecycle changes can change whether a background write is permissible.
    context: dict[str, JsonValue] = Field(default_factory=dict)
    protected_translation_removals: dict[str, dict[str, UUID]] = Field(default_factory=dict)

    def apply(
        self,
        current: dict[str, Any],
        *,
        context: dict[str, Any] | None = None,
        private_fields: tuple[str, ...] = (),
    ) -> dict[str, Any]:
        """Check conflicts against the same snapshot. Never echo a private field's current value."""
        if self.context != (context or {}):
            raise HTTPException(412, {"code": "context_changed"})

        result = deepcopy(current)
        conflicts = []
        paths: set[tuple[str, ...]] = set()
        for change in self.changes:
            path = tuple(change.path)
            if any(path[: len(other)] == other or other[: len(path)] == path for other in paths):
                raise HTTPException(422, "Each editable field can appear only once")

            paths.add(path)
            target = result
            for key in path[:-1]:
                child = target.get(key)
                if not isinstance(child, dict):
                    raise HTTPException(412, {"code": "structure_changed"})

                target = child

            key = path[-1]
            if key not in target:
                raise HTTPException(422, [{"loc": path, "msg": "Unknown editable field"}])
            if target[key] != change.before and target[key] != change.value:
                conflict: dict[str, object] = {
                    "loc": path,
                    "msg": "Changed since you opened this record",
                }
                if key not in private_fields:
                    conflict["current"] = target[key]

                conflicts.append(conflict)

            target[key] = change.value
        if conflicts:
            raise HTTPException(412, conflicts)

        return result

    def validate_values[M: BaseModel](
        self,
        model: type[M],
        values: dict[str, Any],
        *,
        map_path: Callable[[list[str | int]], list[str | int]] | None = None,
        path_prefix: tuple[str, ...] = (),
    ) -> M:
        try:
            return model.model_validate(values, extra="forbid")
        except ValidationError as error:
            first_path = None
            if self.changes:
                first_path = self.changes[0].path

            raise validation_response(
                error,
                first_path,
                map_path=map_path,
                path_prefix=path_prefix,
            ) from error


class SectionTranslations(BaseModel):
    translation_changes: list[SectionTranslationChange] = Field(default_factory=list, max_length=64)

    def acknowledge_creation(
        self, db: Session, owner_id: UUID, kind: str
    ) -> list[FieldTranslationRead]:
        from knut_vandrar_backend.api.translations import field_read

        units = translation_edits.acknowledge_creation(db, owner_id, self.translation_changes, kind)

        return [field_read(db, unit) for unit in units]

    def prepare_translations(
        self, db: Session, owner_id: UUID, *kinds: str
    ) -> Callable[[], list[FieldTranslationRead]]:
        prepared = translation_edits.prepare_translations(
            db, owner_id, self.translation_changes, *kinds
        )

        def finish() -> list[FieldTranslationRead]:
            from knut_vandrar_backend.api.translations import field_read

            units = translation_edits.apply_translations(db, owner_id, prepared)

            return [field_read(db, unit) for unit in units]

        return finish


class TranslatedSectionPatch(SectionPatch, SectionTranslations):
    changes: list[FieldChange] = Field(max_length=512)


def validation_response(
    error: ValidationError,
    fallback: list[str] | None = None,
    *,
    map_path: Callable[[list[str | int]], list[str | int]] | None = None,
    path_prefix: tuple[str, ...] = (),
) -> HTTPException:
    issues = []
    for item in error.errors():
        location = list(item["loc"])
        cause = item.get("ctx", {}).get("error")
        if isinstance(cause, FieldProblem):
            location.append(cause.field)
        if path_prefix:
            location = [*path_prefix, *location]
        if map_path:
            location = map_path(location)

        issues.append(
            {
                "loc": location or fallback,
                "msg": item["msg"].removeprefix("Value error, "),
                "type": item["type"],
                "ctx": {
                    key: value
                    for key, value in item.get("ctx", {}).items()
                    if isinstance(value, (int, float, str))
                },
            }
        )

    return HTTPException(422, issues)


def editable_fields(model: type[BaseModel], detail: dict[str, Any]) -> dict[str, Any]:
    """Project the canonical Czech detail onto its writable schema."""
    source = dict(detail)
    if "source" in model.model_fields:
        source_model = model.model_fields["source"].annotation
        assert isinstance(source_model, type) and issubclass(source_model, BaseModel)

        if "english_title" in detail:
            fields = detail["translation"]
        else:
            fields = detail

        source["source"] = {key: fields.get(key) for key in source_model.model_fields}
    if "location_id" in model.model_fields:
        source["location_id"] = (detail.get("location") or {}).get("id")
    if "tag_ids" in model.model_fields:
        source["tag_ids"] = sorted(tag["id"] for tag in detail["tags"])

    return {key: source.get(key) for key in model.model_fields}


def require_editorial_completeness(
    db: Session, kind: str, owner_id: UUID, *, was_linked_to_public_hike: bool = False
) -> None:
    db.flush()
    if was_linked_to_public_hike or owner_is_published(db, kind, owner_id):
        gaps = owner_translation_gaps(db, kind, owner_id)
        if gaps:
            raise HTTPException(422, gaps)
