"""Field-level compare-and-set for editor writes. Call under the owner's row lock."""

from collections.abc import Callable
from copy import deepcopy
from typing import TYPE_CHECKING, Any
from uuid import UUID

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, JsonValue, ValidationError
from sqlalchemy.orm import Session

from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.translations.fields import FIELDS, STORES, TargetLocale, present
from knut_vandrar_backend.translations.lifecycle import apply_action, normalize_text, read_unit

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


class FieldProblem(ValueError):
    """Point a cross-field constraint at the control that can resolve it."""

    def __init__(self, field: str, message: str):
        super().__init__(message)
        self.field = field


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
                conflicts.append(
                    {
                        "loc": path,
                        "msg": "Changed since you opened this record",
                        **({} if key in private_fields else {"current": target[key]}),
                    }
                )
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
            raise validation_response(
                error,
                self.changes[0].path if self.changes else None,
                map_path=map_path,
                path_prefix=path_prefix,
            ) from error


class SectionTranslationChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    field_type: str
    locale: TargetLocale
    source_revision: UUID | None
    source_fingerprint: str | None
    target_revision: UUID | None
    text: str | None
    confirm_protected_removal: bool = False


class SectionTranslations(BaseModel):
    translation_changes: list[SectionTranslationChange] = Field(default_factory=list, max_length=64)

    def acknowledge_creation(
        self, db: Session, owner_id: UUID, kind: str
    ) -> list[FieldTranslationRead]:
        from knut_vandrar_backend.api.translations import field_read

        result = []
        for change in self.translation_changes:
            field = FIELDS.get(change.field_type)
            if field is None or field.owner != kind:
                raise HTTPException(422, "Translation field is outside this editor")
            unit = read_unit(db, field, owner_id, change.locale)
            expected = normalize_text(field, change.text)
            if expected != unit.target and (present(expected) or present(unit.target)):
                raise HTTPException(
                    409,
                    "This creation request already saved different translations. Reopen the saved record.",
                )
            result.append(field_read(db, unit))
        return result

    def prepare_translations(
        self, db: Session, owner_id: UUID, *kinds: str
    ) -> Callable[[], list[FieldTranslationRead]]:
        """Validate saved contexts before the section write, then apply under the same locks."""
        prepared = {}
        for change in self.translation_changes:
            field = FIELDS.get(change.field_type)
            if field is None or field.owner not in kinds:
                raise HTTPException(422, "Translation field is outside this editor")
            key = field.key, change.locale
            if key in prepared:
                raise HTTPException(422, "Each translation can appear only once per save")
            db.get(STORES[field.owner].owner, owner_id, with_for_update=True)
            unit = read_unit(db, field, owner_id, change.locale)
            unit.require_context(
                change.source_revision, change.source_fingerprint, change.target_revision
            )
            value = normalize_text(field, change.text)
            if unit.protected and not present(value) and not change.confirm_protected_removal:
                raise HTTPException(
                    409,
                    {"code": "protected_target_removal", "field": field.key, "locale": unit.locale},
                )
            prepared[key] = field, value, unit.source_fingerprint

        def finish() -> list[FieldTranslationRead]:
            from knut_vandrar_backend.api.translations import field_read

            # Sessions disable autoflush. Persist pending source edits before re-reading
            # the source revision and text for the target writes.
            db.flush()
            results = []
            for (_, locale), (field, value, previous_fingerprint) in prepared.items():
                unit = read_unit(db, field, owner_id, locale)
                if present(unit.source) or present(value):
                    if value == unit.target and unit.source_fingerprint != previous_fingerprint:
                        apply_action(db, unit, "save", value, rebase_source=True)
                    else:
                        apply_action(db, unit, "save", value)
                results.append(field_read(db, read_unit(db, field, owner_id, locale)))
            return results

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
    """Project the canonical English detail onto its writable schema."""
    source = dict(detail)
    if "english" in model.model_fields:
        english = model.model_fields["english"].annotation
        assert isinstance(english, type) and issubclass(english, BaseModel)
        fields = detail["translation"] if "english_title" in detail else detail
        source["english"] = {key: fields.get(key) for key in english.model_fields}
    if "location_id" in model.model_fields:
        source["location_id"] = (detail.get("location") or {}).get("id")
    if "tag_ids" in model.model_fields:
        source["tag_ids"] = sorted(tag["id"] for tag in detail["tags"])
    return {key: source.get(key) for key in model.model_fields}
