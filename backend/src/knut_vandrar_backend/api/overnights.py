"""Public overnight reads and authenticated corrections."""

from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from knut_vandrar_backend.api.auth import AdminViewer, require_admin_auth
from knut_vandrar_backend.api.editing import SectionPatch, require_draft_owner
from knut_vandrar_backend.api.hike_visibility import require_visible_hike
from knut_vandrar_backend.api.hikes import DatabaseSession
from knut_vandrar_backend.api.schemas.hike import BulkWandChange
from knut_vandrar_backend.api.schemas.overnight import (
    OvernightPoiRead,
    OvernightStayRead,
    OvernightStayWrite,
)
from knut_vandrar_backend.hikes.automation import GROUPS, apply_choice, protect, view_groups
from knut_vandrar_backend.hikes.editing import apply_hike_automation
from knut_vandrar_backend.hikes.lifecycle import TERMINAL, hike_zone, instant
from knut_vandrar_backend.hikes.publication import (
    PublicationError,
    publication_revision,
    validate_final_publication,
)
from knut_vandrar_backend.hikes.reconcile import HikeEvidence
from knut_vandrar_backend.hikes.values import WandChange
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.overnight import OvernightStay
from knut_vandrar_backend.overnights.location import check_location
from knut_vandrar_backend.overnights.poi import nearby_pois
from knut_vandrar_backend.overnights.retrospective import (
    STAY_EVIDENCE_GROUPS,
    reconcile_finished_stays,
)
from knut_vandrar_backend.overnights.service import (
    read_stays,
    reconcile_stay_accommodation,
    source_dates,
)
from knut_vandrar_backend.tracking.discovery import lock_tracking

STAY_GROUPS = ("accommodation", "overnight_coordinates", "overnight_dates", "arrival", "departure")

router = APIRouter(prefix="/api/hikes/{hike_id:uuid}/overnight-stays", tags=["overnights"])


def _hike(db: DatabaseSession, hike_id: UUID, *, write: bool = False) -> Hike:
    hike = db.get(Hike, hike_id, with_for_update=write)
    if hike is None:
        raise HTTPException(404, "Hike not found")

    return hike


def _stay(
    db: DatabaseSession, hike_id: UUID, stay_id: UUID, *, write: bool = True
) -> OvernightStay:
    query = select(OvernightStay).where(
        OvernightStay.hike_id == hike_id,
        OvernightStay.id == stay_id,
        OvernightStay.deleted.is_(False),
    )
    if write:
        query = query.with_for_update()

    row = db.scalar(query)
    if row is None:
        raise HTTPException(404, "Overnight stay not found")

    return row


def _stay_read(row: OvernightStay, *, admin: bool = False) -> OvernightStayRead:
    automation = {}
    if admin:
        automation = view_groups(row, STAY_GROUPS)

    stay = OvernightStayRead.model_validate(row, from_attributes=True)

    return stay.model_copy(update={"automation": automation})


def _apply_fields(
    payload: OvernightStayWrite,
    hike: Hike,
    row: OvernightStay,
    db: DatabaseSession,
    *,
    asserted: frozenset[str] = frozenset(),
) -> None:
    dates = {day.isoformat() for day in payload.overnight_dates}
    for other in read_stays(db, hike.id):
        if other.id == row.id or not ((dates - source_dates(row)) & source_dates(other)):
            continue

        raise HTTPException(409, "Dates overlap another overnight stay")

    now = datetime.now(UTC)
    position_changed = (row.latitude, row.longitude) != (payload.latitude, payload.longitude)
    if position_changed or row.location_status != "land":
        location_status = check_location(payload.latitude, payload.longitude, now)
        if location_status == "water":
            raise HTTPException(422, "Select overnight coordinates on land")

        row.location_status = location_status
        row.location_checked_at = now

    current_dates = list(row.overnight_dates or [])
    values = {**payload.model_dump(exclude={"overnight_dates"}), "overnight_dates": sorted(dates)}
    finished = hike.status in TERMINAL
    changed_fields = set()
    for field, value in values.items():
        previous = getattr(row, field)
        if isinstance(previous, datetime):
            previous = instant(previous)
        if previous != value:
            changed_fields.add(field)
    if finished:
        touched_fields = changed_fields | asserted
        for group in STAY_GROUPS:
            if touched_fields.intersection(GROUPS[group].fields):
                protect(row, group)
    else:
        row.suppressed_dates = sorted(set(row.suppressed_dates or []) | set(current_dates))
        row.manual_dates = sorted(dates)
        row.manual = True

    for field in changed_fields:
        setattr(row, field, values[field])

    row.provisional_date = None
    row.stationary_since = None
    if position_changed or row.location_status != "land":
        row.enrichment_key = None

    kept = {
        day: evidence.copy() for day, evidence in (row.field_nights or {}).items() if day in dates
    }
    for evidence in kept.values():
        if not finished or "arrival_at" in changed_fields:
            evidence.pop("arrival", None)
        if not finished or "departure_at" in changed_fields:
            evidence.pop("departure", None)
            evidence.pop("follow_departure", None)

    row.field_nights = kept or None


def _save(
    payload: OvernightStayWrite,
    hike: Hike,
    row: OvernightStay,
    db: DatabaseSession,
    *,
    asserted: frozenset[str] = frozenset(),
) -> OvernightStayRead:
    _apply_fields(payload, hike, row, db, asserted=asserted)
    db.commit()
    db.refresh(row)

    return _stay_read(row, admin=hike.status in TERMINAL)


@router.get("", response_model=list[OvernightStayRead])
def list_overnight_stays(
    hike_id: UUID, db: DatabaseSession, response: Response, admin: AdminViewer, locale: str = "en"
) -> list[OvernightStayRead]:
    require_visible_hike(db, hike_id, locale, admin)
    response.headers["Cache-Control"] = "no-store"

    return [_stay_read(row) for row in read_stays(db, hike_id, verified_only=True)]


@router.get(
    "/review",
    response_model=list[OvernightStayRead],
    dependencies=[Depends(require_admin_auth)],
    openapi_extra={"x-admin-only": True},
)
def review_overnight_stays(
    hike_id: UUID, db: DatabaseSession, response: Response
) -> list[OvernightStayRead]:
    hike = _hike(db, hike_id)
    response.headers["Cache-Control"] = "no-store"

    return [_stay_read(row, admin=hike.status in TERMINAL) for row in read_stays(db, hike_id)]


class OvernightAutomationRead(BaseModel):
    stays: list[OvernightStayRead]
    overnight_register: dict[str, object] | None


@router.put(
    "/automation",
    response_model=OvernightAutomationRead,
    dependencies=[Depends(require_admin_auth)],
)
def set_overnight_automation(
    hike_id: UUID, body: BulkWandChange, db: DatabaseSession
) -> OvernightAutomationRead:
    lock_tracking(db)
    hike = _hike(db, hike_id, write=True)
    try:
        _apply_bulk_wands(db, hike, body.enabled)
        validate_final_publication(db, hike)
        result = _read_automation(db, hike)
        db.commit()

        return result
    except PublicationError as exc:
        raise HTTPException(422, exc.issues) from exc
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


def _read_automation(db: DatabaseSession, hike: Hike) -> OvernightAutomationRead:
    stays = [_stay_read(row, admin=True) for row in read_stays(db, hike.id)]
    register = None
    if hike_zone(hike) is not None:
        register = view_groups(hike, ("overnight_register",))["overnight_register"]

    return OvernightAutomationRead(stays=stays, overnight_register=register)


def _apply_bulk_wands(db: DatabaseSession, hike: Hike, enabled: bool) -> None:
    if hike.status not in TERMINAL:
        raise HTTPException(409, "Retrospective automation is available for finished hikes.")

    rows = read_stays(db, hike.id, for_update=True)
    register = hike_zone(hike) is not None
    if register:
        apply_choice(hike, "overnight_register", enabled, None)

    for row in rows:
        for name in STAY_GROUPS:
            apply_choice(row, name, enabled, None)
    if enabled:
        now = datetime.now(UTC)
        if (zone := hike_zone(hike)) is not None:
            reconcile_finished_stays(
                db,
                hike,
                HikeEvidence(db, hike, now).nights(zone),
                now,
                keep_unmatched_dates=True,
            )

        for row in rows:
            if not row.field_nights and row.provisional_date is None:
                reconcile_stay_accommodation(db, row, now)

    db.flush()


class OvernightAutomationEdit(BaseModel):
    expected_revision: str
    expected_stays: list[OvernightStayRead]
    enabled: bool | None = None
    register_choice: WandChange | None = None
    stay_id: UUID | None = None
    choices: dict[str, WandChange] = Field(default_factory=dict, max_length=len(STAY_GROUPS))
    fields: SectionPatch | None = None


@router.post(
    "/automation/preview",
    dependencies=[Depends(require_admin_auth)],
    openapi_extra={"x-admin-only": True},
)
def preview_automation_edit(
    hike_id: UUID, body: OvernightAutomationEdit, db: DatabaseSession
) -> OvernightAutomationRead:
    savepoint = db.begin_nested()
    try:
        return _apply_automation_edit(hike_id, body, db)
    finally:
        savepoint.rollback()


@router.patch(
    "/automation",
    dependencies=[Depends(require_admin_auth)],
    openapi_extra={"x-admin-only": True},
)
def save_automation_edit(
    hike_id: UUID, body: OvernightAutomationEdit, db: DatabaseSession
) -> OvernightAutomationRead:
    result = _apply_automation_edit(hike_id, body, db, validate_publication=True)
    db.commit()

    return result


def _apply_automation_edit(
    hike_id: UUID,
    body: OvernightAutomationEdit,
    db: DatabaseSession,
    *,
    validate_publication: bool = False,
) -> OvernightAutomationRead:
    lock_tracking(db)
    hike = _hike(db, hike_id, write=True)
    if hike.status not in TERMINAL:
        raise HTTPException(409, "Retrospective automation is available for finished hikes.")

    previous = _read_automation(db, hike).stays
    if body.expected_revision != publication_revision(hike) or {
        row.id: row for row in body.expected_stays
    } != {row.id: row for row in previous}:
        raise HTTPException(412, {"code": "context_changed"})
    if (
        sum((body.enabled is not None, body.register_choice is not None, body.stay_id is not None))
        != 1
    ):
        raise HTTPException(422, "Choose one overnight automation scope.")
    if body.stay_id is None and (body.choices or body.fields):
        raise HTTPException(422, "Select a stay to edit its fields or individual wands.")

    try:
        if body.enabled is not None:
            _apply_bulk_wands(db, hike, body.enabled)
        elif body.register_choice is not None:
            apply_hike_automation(
                db, hike, {"overnight_register": body.register_choice}, datetime.now(UTC)
            )
        elif body.stay_id is not None:
            row = _stay(db, hike.id, body.stay_id)
            if body.fields:
                _apply_field_patch(body.fields, hike, row, db)
            if body.choices:
                _apply_stay_wands(db, hike, row, body.choices)

        db.flush()
        if validate_publication:
            validate_final_publication(db, hike)
    except PublicationError as exc:
        raise HTTPException(422, exc.issues) from exc
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

    return _read_automation(db, hike)


@router.get(
    "/{stay_id}/nearby-pois",
    response_model=list[OvernightPoiRead],
    dependencies=[Depends(require_admin_auth)],
    openapi_extra={"x-admin-only": True},
)
def list_nearby_overnight_pois(
    hike_id: UUID, stay_id: UUID, db: DatabaseSession, response: Response
) -> list[OvernightPoiRead]:
    row = _stay(db, hike_id, stay_id, write=False)
    try:
        candidates = nearby_pois(row.latitude, row.longitude)
    except (OSError, ValueError, TypeError, IndexError, KeyError) as exc:
        raise HTTPException(503, "Nearby accommodation data is unavailable") from exc

    response.headers["Cache-Control"] = "no-store"
    now = datetime.now(UTC)

    return [
        OvernightPoiRead(
            latitude=poi.latitude,
            longitude=poi.longitude,
            accommodation_type=poi.accommodation_type,
            name=poi.name,
            distance_metres=poi.distance_metres,
            location_status=check_location(poi.latitude, poi.longitude, now),
        )
        for poi in candidates
    ]


@router.post("", response_model=OvernightStayRead, status_code=201)
def create_overnight_stay(
    hike_id: UUID,
    payload: OvernightStayWrite,
    db: DatabaseSession,
    draft_owner: UUID | None = None,
    request_id: UUID | None = None,
) -> OvernightStayRead:
    hike = _hike(db, hike_id, write=True)
    require_draft_owner(db, draft_owner, hike_id)
    if request_id is not None and (existing := db.get(OvernightStay, request_id)) is not None:
        canonical = OvernightStayRead.model_validate(existing, from_attributes=True).model_dump(
            mode="json", include=set(OvernightStayWrite.model_fields)
        )
        if (
            existing.hike_id != hike_id
            or existing.deleted
            or canonical != payload.model_dump(mode="json")
        ):
            raise HTTPException(
                409,
                "This creation request already saved different values. Reopen the saved stay to edit it.",
            )

        return _stay_read(existing, admin=hike.status in TERMINAL)

    row = OvernightStay(id=request_id, hike_id=hike.id, overnight_dates=[])
    db.add(row)

    return _save(payload, hike, row, db)


@router.patch("/{stay_id}", response_model=OvernightStayRead)
def patch_overnight(
    hike_id: UUID,
    stay_id: UUID,
    patch: SectionPatch,
    db: DatabaseSession,
    draft_owner: UUID | None = None,
) -> OvernightStayRead:
    hike = _hike(db, hike_id, write=True)
    require_draft_owner(db, draft_owner, hike_id)
    row = _stay(db, hike_id, stay_id)
    _apply_field_patch(patch, hike, row, db)
    db.commit()

    return _stay_read(row, admin=hike.status in TERMINAL)


def _apply_field_patch(patch: SectionPatch, hike: Hike, row: OvernightStay, db: Session) -> None:
    current = OvernightStayRead.model_validate(row, from_attributes=True).model_dump(
        mode="json", include=set(OvernightStayWrite.model_fields)
    )
    payload = patch.validate_values(OvernightStayWrite, patch.apply(current))
    asserted = frozenset(change.path[0] for change in patch.changes if len(change.path) == 1)
    _apply_fields(payload, hike, row, db, asserted=asserted)


@router.put("/{stay_id}", response_model=OvernightStayRead)
def replace_overnight_stay(
    hike_id: UUID, stay_id: UUID, payload: OvernightStayWrite, db: DatabaseSession
) -> OvernightStayRead:
    hike = _hike(db, hike_id, write=True)

    return _save(payload, hike, _stay(db, hike.id, stay_id), db)


@router.put(
    "/{stay_id}/automation/{group}",
    response_model=OvernightStayRead,
    dependencies=[Depends(require_admin_auth)],
)
def set_stay_automation(
    hike_id: UUID, stay_id: UUID, group: str, payload: WandChange, db: DatabaseSession
) -> OvernightStayRead:
    hike = _hike(db, hike_id, write=True)
    row = _stay(db, hike_id, stay_id)
    try:
        _apply_stay_wands(db, hike, row, {group: payload})
        validate_final_publication(db, hike)
    except PublicationError as exc:
        raise HTTPException(422, exc.issues) from exc
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

    result = _stay_read(row, admin=True)
    db.commit()

    return result


def _apply_stay_wands(
    db: Session, hike: Hike, row: OvernightStay, choices: dict[str, WandChange]
) -> None:
    if any(group not in STAY_GROUPS for group in choices) or hike.status not in TERMINAL:
        raise HTTPException(409, "Retrospective automation is available for finished hikes.")

    before = row.latitude, row.longitude
    for group, payload in choices.items():
        apply_choice(row, group, payload.enabled, payload.source)
    if row.field_nights or row.provisional_date is not None:
        return

    now = datetime.now(UTC)
    enabled = frozenset(group for group, choice in choices.items() if choice.enabled)
    evidence = enabled & STAY_EVIDENCE_GROUPS
    if evidence and (zone := hike_zone(hike)) is not None:
        reconcile_finished_stays(
            db,
            hike,
            HikeEvidence(db, hike, now).nights(zone),
            now,
            stay_id=row.id,
            groups=enabled,
        )
    if "accommodation" in choices or before != (row.latitude, row.longitude):
        reconcile_stay_accommodation(db, row, now)


@router.delete("/{stay_id}", status_code=204)
def delete_overnight_stay(hike_id: UUID, stay_id: UUID, db: DatabaseSession) -> Response:
    hike = _hike(db, hike_id, write=True)
    row = _stay(db, hike.id, stay_id)
    row.deleted = True
    row.enrichment_key = None
    db.commit()

    return Response(status_code=204)
