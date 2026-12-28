"""Apply editorial changes under the tracking and hike locks in one transaction."""

from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from uuid import UUID

from pydantic import HttpUrl
from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.hikes.automation import GROUPS, HIKE_GROUPS, apply_choice, protect
from knut_vandrar_backend.hikes.datasets import DatasetReceipt, DatasetRequest, apply_datasets
from knut_vandrar_backend.hikes.errors import (
    HikeConflict,
    HikeContextChanged,
    HikeFieldError,
    HikeMissing,
    InvalidHikeEdit,
)
from knut_vandrar_backend.hikes.lifecycle import (
    DATE_EDITABILITY,
    TERMINAL,
    calendar_reset_field,
    optional_instant,
    tracking_boundaries_ordered,
    transition_problem,
)
from knut_vandrar_backend.hikes.publication import publication_revision, validate_final_publication
from knut_vandrar_backend.hikes.reconcile import (
    reconcile_hike,
    reconcile_route_names,
    reset_calendar_results,
    selected_route,
    validate_actual_dates,
)
from knut_vandrar_backend.hikes.values import (
    DatasetOutcome,
    HikeAutomationEdits,
    HikeWrite,
    WandChange,
)
from knut_vandrar_backend.locations.photos import relink_photos
from knut_vandrar_backend.media.transactions import protect_transaction
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike, HikeInfoCard, HikeTranslation
from knut_vandrar_backend.models.location import HikeGeographicLabel, HikingLocation
from knut_vandrar_backend.models.reference import InfoCardType
from knut_vandrar_backend.models.tracking import GarminSettings, HikeReplay
from knut_vandrar_backend.tags.service import write_assignments
from knut_vandrar_backend.tracking.completion import transition_hike
from knut_vandrar_backend.tracking.discovery import lock_tracking, prepare_start
from knut_vandrar_backend.tracking.replay import finish_replay, require_field_replay_lifecycle
from knut_vandrar_backend.tracks.itinerary import RouteScopeError, select_itinerary
from knut_vandrar_backend.tracks.selection import (
    apply_route_scope,
    change_template,
    retire_superseded_template,
    validate_selection,
)
from knut_vandrar_backend.tracks.service import stages_for
from knut_vandrar_backend.translations.content import set_source
from knut_vandrar_backend.translations.core import SOURCE_LOCALE, unique_slug
from knut_vandrar_backend.translations.editing import (
    SectionTranslationChange,
    apply_translations,
    prepare_translations,
)
from knut_vandrar_backend.translations.fields import FIELDS_BY_OWNER, present
from knut_vandrar_backend.translations.lifecycle import (
    Unit,
    normalize_text,
    track_source_changes,
    update_slug,
)

RECONCILIATION_FIELDS = frozenset(
    {
        "location_id",
        "start_stage",
        "end_stage",
        "route_direction",
        "tracking_end_at",
        "planned_start_at",
        "stop_stage",
        "stop_latitude",
        "stop_longitude",
    }
)


def check_revision(hike: Hike, expected: str | None) -> None:
    if expected is not None and expected != publication_revision(hike):
        raise HikeContextChanged()


def lock_editor(db: Session, hike_id: UUID, *, missing_message: str = "Hike not found") -> Hike:
    lock_tracking(db)
    hike = db.get(Hike, hike_id, with_for_update=True)
    if hike is None:
        raise HikeMissing(missing_message)

    return hike


@contextmanager
def edit_hike(
    db: Session, hike_id: UUID, *, missing_message: str = "Hike not found"
) -> Iterator[Hike]:
    """Keep compare-and-set, writes, receipt and acknowledged state under one lock."""
    try:
        yield lock_editor(db, hike_id, missing_message=missing_message)
        db.commit()
    except Exception:
        db.rollback()
        raise


@dataclass(frozen=True)
class HikeEditResult:
    source: HikeTranslation
    translations: list[Unit]
    final_mapshare_error: str | None
    dataset_outcomes: dict[str, DatasetOutcome] | None


def check_hike_patch(
    db: Session,
    hike: Hike,
    changed: set[str],
    *,
    translation_changes: Sequence[SectionTranslationChange],
    datasets: DatasetRequest | None,
    automation: HikeAutomationEdits | None,
) -> DatasetReceipt | None:
    """Check editor scope and idempotency before comparing fields or touching any files."""
    if automation is not None:
        if datasets is not None or any(
            group not in HIKE_GROUPS or group == "overnight_register"
            for group in automation.choices
        ):
            raise InvalidHikeEdit("Automation changes are outside this editor scope.")

        check_revision(hike, automation.expected)
    if datasets is not None:
        if changed - {"tracking_start_at", "tracking_end_at"} or translation_changes:
            raise InvalidHikeEdit("Save actual route files with their tracking fields only.")
        if receipt := datasets.saved_receipt(db):
            return receipt

        check_revision(hike, datasets.edits.expected)

    return None


def apply_hike_edits(
    db: Session,
    hike: Hike,
    payload: HikeWrite,
    *,
    media_root: Path,
    changed: set[str] | None = None,
    confirmed: dict[str, dict[str, UUID]] | None = None,
    translation_changes: Sequence[SectionTranslationChange] = (),
    confirm_replacement: bool = False,
    confirm_reset: bool = False,
    datasets: DatasetRequest | None = None,
    automation: dict[str, WandChange] | None = None,
) -> HikeEditResult:
    """Apply a scoped edit under the caller's locks and transaction.

    Preserve field presence, validate the refreshed state and only then acknowledge
    a dataset request. The caller rolls back the transaction on any failure.
    """
    prepared = prepare_translations(
        db, hike.id, translation_changes, "hike", "hike_geographic_label"
    )
    dataset_changes = None
    if datasets is not None:
        try:
            dataset_changes = apply_datasets(db, hike, datasets.edits.files(), media_root)
        except (ValueError, OSError) as exc:
            raise InvalidHikeEdit(str(exc)) from exc

    require_field_replay_lifecycle(db, hike, payload.status)
    if problem := transition_problem(hike, payload.status):
        raise HikeFieldError("status", problem)
    if changed is None:
        changed = set(payload.model_fields_set)

    reset = _validate_calendar_edit(hike, payload, changed, confirm_reset)

    previous_template_id = hike.track_collection_id
    replacement = previous_template_id != payload.track_collection_id
    trail = _apply_route(db, hike, payload, changed, confirm_replacement, media_root)
    source = _update_source(db, hike, payload, confirmed)

    for name in HIKE_GROUPS:
        if name == "stopping_stage" and replacement:
            continue
        if changed.intersection(GROUPS[name].fields):
            protect(hike, name)

    entering = hike.status != HikeStatus.ONGOING and payload.status == HikeStatus.ONGOING
    finishing = hike.status == HikeStatus.ONGOING and payload.status in TERMINAL
    if entering:
        prepare_start(db)

    if hike.location_id != payload.location_id:
        relink_photos(db, hike.id, payload.location_id)
    _set_hike_fields(hike, payload, changed)

    if "geographic_label" in payload.source.model_fields_set:
        _set_source_label(db, hike.id, payload.source.geographic_label, confirmed)

    _replace_extra(hike, payload, changed, retain_named_route=trail)
    if "tag_ids" in changed:
        write_assignments(db, hike, payload.tag_ids)
    if "cards" in changed:
        _replace_cards(db, hike, payload)

    translations = apply_translations(db, hike.id, prepared)
    if reset:
        reset_calendar_results(db, hike)

    final_error = None
    now = datetime.now(UTC)
    lifecycle_change = hike.status != payload.status
    new_evidence = dataset_changes is not None and dataset_changes.changed
    needs_full_reconciliation = (
        reset or new_evidence or replacement or bool(changed.intersection(RECONCILIATION_FIELDS))
    )

    if lifecycle_change:
        final_error = _change_lifecycle(
            db, hike, payload.status, now, finishing=finishing, reset=reset
        )
    elif not automation:
        if needs_full_reconciliation:
            inputs = None
            if dataset_changes is not None:
                inputs = dataset_changes.inputs

            reconcile_hike(
                db,
                hike,
                now,
                rebuild_calendar=reset,
                inputs=inputs,
            )
        elif changed.intersection(
            (*GROUPS["start_coordinates"].fields, *GROUPS["end_coordinates"].fields)
        ):
            reconcile_route_names(hike, selected_route(db, hike), now)

    if automation:
        apply_hike_automation(
            db,
            hike,
            automation,
            now,
            full_reconcile=needs_full_reconciliation and not lifecycle_change,
            rebuild_calendar=reset,
            changed_fields=frozenset(changed),
        )

    finalize_hike_edit(db, hike)
    if replacement:
        retire_superseded_template(db, hike, previous_template_id)

    outcomes = None
    if datasets is not None and dataset_changes is not None:
        outcomes = datasets.acknowledge(db, hike, media_root, dataset_changes)

    return HikeEditResult(source, translations, final_error, outcomes)


def _validate_calendar_edit(
    hike: Hike, payload: HikeWrite, changed: set[str], confirm_reset: bool
) -> bool:
    """Return whether the accepted edit must discard previous manual calendar corrections."""
    for field, permitted in DATE_EDITABILITY.items():
        if field not in changed or payload.status in permitted:
            continue

        saved = optional_instant(getattr(hike, field))
        if saved != getattr(payload, field):
            raise HikeFieldError(field, "This date is read-only for the selected lifecycle.")

    start = payload.tracking_start_at
    end = payload.tracking_end_at
    if not tracking_boundaries_ordered(start, end):
        raise HikeFieldError("tracking_end_at", "Tracking end must follow tracking start.")

    reset_field = calendar_reset_field(hike, start, end, payload.time_zone)
    if reset_field is not None and not confirm_reset:
        raise HikeFieldError(
            reset_field, "Confirm that recalculation removes manual stay and stage corrections."
        )

    return reset_field is not None


def _set_hike_fields(hike: Hike, payload: HikeWrite, changed: set[str]) -> None:
    hike.location_id = payload.location_id
    hike.time_zone = payload.time_zone
    hike.tracking_start_at = payload.tracking_start_at
    hike.tracking_end_at = payload.tracking_end_at

    for field in (*DATE_EDITABILITY, "distance_km", "ascent_m", "start_point", "end_point"):
        if field not in changed:
            continue

        value = getattr(payload, field)
        if field == "distance_km" and value is not None:
            value = Decimal(str(value))

        setattr(hike, field, value)


def _change_lifecycle(
    db: Session, hike: Hike, target: HikeStatus, now: datetime, *, finishing: bool, reset: bool
) -> str | None:
    """Finish replay at its own clock. Only a live finish locks the Garmin settings."""
    session = None
    config = None
    ended_at = now
    if finishing:
        session = db.get(HikeReplay, hike.id)
        if session:
            ended_at = finish_replay(db, hike, session, now)
        else:
            config = db.get(GarminSettings, 1, with_for_update=True)

    return transition_hike(
        db,
        hike,
        target,
        ended_at,
        config=config,
        replay=session is not None,
        rebuild_calendar=reset,
    )


def finalize_hike_edit(db: Session, hike: Hike) -> None:
    db.flush()
    # Read the persisted timestamp and relationships (including newly created locales)
    # before validation and acknowledgement, while the same writer still holds the locks.
    db.refresh(hike)
    validate_final_publication(db, hike)
    db.flush()


def _apply_route(
    db: Session,
    hike: Hike,
    payload: HikeWrite,
    changed: set[str],
    confirm_replacement: bool,
    media_root: Path,
) -> bool:
    location = _validate_location(db, payload.location_id)
    previous_template_id = hike.track_collection_id
    replacement = previous_template_id != payload.track_collection_id
    itinerary = None
    try:
        collection = validate_selection(
            db, hike.id, payload.location_id, payload.track_collection_id, lock=True
        )
        if collection:
            direction = payload.route_direction
            if payload.start_stage != payload.end_stage and "route_direction" not in changed:
                direction = None

            itinerary = select_itinerary(
                stages_for(db, collection.id), payload.start_stage, payload.end_stage, direction
            )
        elif payload.route_direction or payload.start_stage or payload.end_stage:
            raise RouteScopeError(
                "track_collection_id", "Select a template to define its itinerary."
            )
        if replacement and hike.track_collection_id:
            protect_transaction(db, media_root)

        change_template(db, hike, collection, confirmed=confirm_replacement)
    except RouteScopeError as error:
        raise HikeFieldError(error.field, str(error)) from error
    except ValueError as error:
        raise HikeFieldError("track_collection_id", str(error)) from error

    if not replacement and "stop_stage" in changed:
        if itinerary:
            selected_stage_ids = {stage.id for stage in itinerary.stages}
        else:
            selected_stage_ids = set()
        if payload.stop_stage is not None and payload.stop_stage not in selected_stage_ids:
            raise HikeFieldError("stop_stage", "Choose a stage in the selected itinerary.")

        hike.stop_stage = payload.stop_stage

    apply_route_scope(db, hike, itinerary, payload.start_stage, payload.end_stage)
    trail = location is not None and location.kind == "trail"
    if trail:
        for field in set(NAMED_ROUTE_FIELDS) & changed:
            existing = getattr(hike, field)
            if field == "named_route_url" and existing:
                existing = HttpUrl(existing)
            if getattr(payload, field) != existing:
                raise HikeFieldError(field, "Named route fields are unavailable for a trail hike.")

    return trail


def _update_source(
    db: Session, hike: Hike, payload: HikeWrite, confirmed: dict[str, dict[str, UUID]] | None
) -> HikeTranslation:
    source_fields = {
        field.name: normalize_text(field, getattr(payload.source, field.name))
        for field in FIELDS_BY_OWNER["hike"]
        if field.name != "hiking_locality" or field.name in payload.source.model_fields_set
    }
    return update_hike_source(db, hike, source_fields, confirmed)


def update_hike_source(
    db: Session,
    hike: Hike,
    source_fields: dict[str, str | None],
    confirmed: dict[str, dict[str, UUID]] | None,
) -> HikeTranslation:
    source = hike_translation(db, hike.id, SOURCE_LOCALE)
    title = source_fields.get("title")
    if source is None:
        new_values = {field: value for field, value in source_fields.items() if present(value)}
        track_source_changes(db, "hike", hike.id, None, new_values, confirmed)
        source = HikeTranslation(
            hike_id=hike.id,
            locale_code=SOURCE_LOCALE,
            slug=unique_slug(db, SOURCE_LOCALE, title or str(hike.id), hike.id),
            **source_fields,
        )
        db.add(source)

        return source

    if any(getattr(source, field) != value for field, value in source_fields.items()):
        if title is not None and source.title != title and present(title):
            update_slug(db, source, title)

        track_source_changes(db, "hike", hike.id, source, source_fields, confirmed)
        if (
            "description_markdown" in source_fields
            and source.description_markdown != source_fields["description_markdown"]
        ):
            source.article_source_locale = None
        for field, value in source_fields.items():
            setattr(source, field, value)

    return source


# Changing a value can change the eligibility or measurement of these other groups.
AUTOMATION_DEPENDENCIES = {
    "actual_start": ("actual_end",),
    "start_coordinates": ("start_name",),
    "end_coordinates": ("end_name",),
    "stopping_stage": ("distance", "ascent"),
    "stopping_coordinates": ("stopping_stage", "distance", "ascent"),
}


def apply_hike_automation(
    db: Session,
    hike: Hike,
    choices: dict[str, WandChange],
    now: datetime,
    *,
    full_reconcile: bool = False,
    rebuild_calendar: bool = False,
    changed_fields: frozenset[str] = frozenset(),
) -> None:
    register_source = None
    groups = {
        dependent
        for group, dependents in AUTOMATION_DEPENDENCIES.items()
        if changed_fields.intersection(GROUPS[group].fields)
        for dependent in dependents
    }
    for group, payload in choices.items():
        if group not in HIKE_GROUPS:
            raise HikeMissing("Automation group not found.")
        if (
            group in {"stopping_stage", "stopping_coordinates"}
            and hike.status != HikeStatus.ABORTED
        ):
            raise HikeConflict("Stopping information is available for aborted hikes.")
        if group == "overnight_register" and (
            hike.status not in TERMINAL or hike.time_zone is None
        ):
            raise HikeConflict("Set a time zone on a finished hike to automate its stays.")

        field = GROUPS[group].fields[0]
        if (
            payload.source is not None
            and field in DATE_EDITABILITY
            and hike.status not in DATE_EDITABILITY[field]
        ):
            raise HikeFieldError(field, "This date cannot be edited in the current lifecycle.")

        try:
            if group == "overnight_register" and payload.source is not None:
                register_source = payload.source
                groups.add(group)
            else:
                touched = GROUPS[group].fields
                before = tuple(getattr(hike, field) for field in touched if field != "stays")
                apply_choice(hike, group, payload.enabled, payload.source)
                if payload.enabled:
                    groups.add(group)
                if payload.enabled or before != tuple(
                    getattr(hike, field) for field in touched if field != "stays"
                ):
                    groups.update(AUTOMATION_DEPENDENCIES.get(group, ()))
        except ValueError as exc:
            raise HikeFieldError(field, str(exc)) from exc

    validate_actual_dates(hike)
    if full_reconcile or groups:
        selected_groups = None
        if not full_reconcile:
            selected_groups = frozenset(groups)

        reconcile_hike(
            db,
            hike,
            now,
            register_source=register_source,
            rebuild_calendar=rebuild_calendar,
            groups=selected_groups,
        )


def recalculate_hike(db: Session, hike: Hike) -> None:
    reset_calendar_results(db, hike)
    position = None
    if hike.status == HikeStatus.ONGOING:
        replay = db.get(HikeReplay, hike.id)
        if replay:
            position = replay.position

    reconcile_hike(
        db,
        hike,
        position or datetime.now(UTC),
        rebuild_calendar=True,
        force_evidence=True,
    )


def _validate_location(db: Session, location_id: UUID | None) -> HikingLocation | None:
    if location_id is None:
        return None

    location = db.get(HikingLocation, location_id, with_for_update={"read": True})
    if location is None:
        raise InvalidHikeEdit("Location not found")

    return location


def hike_translation(db: Session, hike_id: UUID, locale: str) -> HikeTranslation | None:
    return db.scalar(
        select(HikeTranslation).where(
            HikeTranslation.hike_id == hike_id,
            HikeTranslation.locale_code == locale,
        )
    )


def _replace_cards(db: Session, hike: Hike, payload: HikeWrite) -> None:
    from jsonschema import Draft202012Validator
    from jsonschema.exceptions import SchemaError, ValidationError

    cards = [card.model_dump(mode="json") for card in payload.cards]
    card_type_names = {card["type"] for card in cards}
    card_types = {
        card_type.type: card_type
        for card_type in db.scalars(
            select(InfoCardType).where(InfoCardType.type.in_(card_type_names))
        ).all()
    }

    for card in cards:
        card_type = card_types.get(card["type"])
        if card_type is None:
            raise InvalidHikeEdit(
                f"The info card type '{card['type']}' is not registered",
            )

        try:
            Draft202012Validator.check_schema(card_type.data_structure)
            validator = Draft202012Validator(card_type.data_structure)
            validator.validate(card)
        except SchemaError as exc:
            raise RuntimeError(
                f"Invalid data structure for info card type '{card_type.type}'"
            ) from exc
        except ValidationError as exc:
            raise InvalidHikeEdit(
                (f"Info card '{card_type.type}' does not match its data structure: {exc.message}"),
            ) from exc

    hike.cards.clear()
    # Delete the previous rows before inserting replacements with the same unique type.
    db.flush()
    for index, data in enumerate(cards):
        db.add(
            HikeInfoCard(
                hike_id=hike.id,
                type=data["type"],
                sort_order=index,
                data=data,
            )
        )


NAMED_ROUTE_FIELDS = ("named_route_name", "named_route_url")

EXTRA_FIELDS = (
    "stop_latitude",
    "stop_longitude",
    "stop_stage",
    "start_latitude",
    "start_longitude",
    "end_latitude",
    "end_longitude",
    *NAMED_ROUTE_FIELDS,
    "start_stage",
    "end_stage",
)


def _replace_extra(
    hike: Hike, payload: HikeWrite, changed: set[str] | None, *, retain_named_route: bool
) -> None:
    for key in EXTRA_FIELDS:
        if key in {"start_stage", "end_stage", "stop_stage"}:
            continue
        if retain_named_route and key in NAMED_ROUTE_FIELDS:
            continue
        if changed is not None and key not in changed:
            continue

        value = getattr(payload, key)
        if key == "named_route_url" and value:
            value = str(value)

        setattr(hike, key, value)


def _label_for_update(db: Session, hike_id: UUID, *, create: bool) -> HikeGeographicLabel | None:
    entity = db.get(HikeGeographicLabel, hike_id, with_for_update=True)
    if entity is None and create:
        entity = HikeGeographicLabel(id=hike_id)
        db.add(entity)
        db.flush()
        set_source(db, "hike_geographic_label", entity, {"geographic_label": None})

    return entity


def _set_source_label(
    db: Session,
    hike_id: UUID,
    label: str | None,
    confirmed: dict[str, dict[str, UUID]] | None = None,
) -> None:
    entity = _label_for_update(db, hike_id, create=label is not None)
    if entity is not None:
        set_source(db, "hike_geographic_label", entity, {"geographic_label": label}, confirmed)
