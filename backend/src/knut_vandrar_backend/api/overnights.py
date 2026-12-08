"""Public overnight reads and authenticated corrections."""

from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel
from sqlalchemy import select

from knut_vandrar_backend.api.auth import AdminViewer, require_admin_auth
from knut_vandrar_backend.api.editing import SectionPatch, require_draft_owner
from knut_vandrar_backend.api.hike_visibility import require_visible_hike
from knut_vandrar_backend.api.hikes import DatabaseSession
from knut_vandrar_backend.api.schemas.hike import BulkWandChange, WandChange
from knut_vandrar_backend.api.schemas.overnight import (
    OvernightPoiRead,
    OvernightStayRead,
    OvernightStayWrite,
)
from knut_vandrar_backend.hikes.automation import GROUPS, apply_choice, protect, view_groups
from knut_vandrar_backend.hikes.lifecycle import TERMINAL, hike_zone, instant
from knut_vandrar_backend.hikes.publication import PublicationError, validate_final_publication
from knut_vandrar_backend.hikes.reconcile import reconcile_hike
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.overnight import OvernightStay
from knut_vandrar_backend.overnights.location import check_location
from knut_vandrar_backend.overnights.poi import nearby_pois
from knut_vandrar_backend.overnights.retrospective import reconcile_finished_stays
from knut_vandrar_backend.overnights.service import (
    read_stays,
    reconcile_stay_accommodation,
    source_dates,
)
from knut_vandrar_backend.tracking.discovery import lock_tracking
from knut_vandrar_backend.tracking.store import inreach_source, source_fixes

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
    row = db.scalar(query.with_for_update() if write else query)
    if row is None:
        raise HTTPException(404, "Overnight stay not found")
    return row


def _stay_read(row: OvernightStay, *, admin: bool = False) -> OvernightStayRead:
    return OvernightStayRead.model_validate(row, from_attributes=True).model_copy(
        update={"automation": view_groups(row, STAY_GROUPS) if admin else {}}
    )


def _save(
    payload: OvernightStayWrite,
    hike: Hike,
    row: OvernightStay,
    db: DatabaseSession,
    *,
    asserted: frozenset[str] = frozenset(),
) -> OvernightStayRead:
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
    db.commit()
    db.refresh(row)
    return _stay_read(row, admin=finished)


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
    if hike.status not in TERMINAL:
        raise HTTPException(409, "Retrospective automation is available for finished hikes.")
    rows = read_stays(db, hike.id, for_update=True)
    register = hike_zone(hike) is not None
    if register:
        apply_choice(hike, "overnight_register", body.enabled, None)
    for row in rows:
        for name in STAY_GROUPS:
            apply_choice(row, name, body.enabled, None)
    try:
        now = datetime.now(UTC)
        if body.enabled:
            if register:
                source = inreach_source(db, hike)
                reconcile_finished_stays(
                    db,
                    hike,
                    source_fixes(db, hike, "recorded"),
                    source_fixes(db, hike, source),
                    source,
                    now,
                    keep_unmatched_dates=True,
                )
            for row in rows:
                if not row.field_nights and row.provisional_date is None:
                    reconcile_stay_accommodation(db, row, now)
        db.flush()
        validate_final_publication(db, hike)
    except PublicationError as exc:
        raise HTTPException(422, exc.issues) from exc
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    result = OvernightAutomationRead(
        stays=[_stay_read(row, admin=True) for row in read_stays(db, hike.id)],
        overnight_register=view_groups(hike, ("overnight_register",))["overnight_register"]
        if register
        else None,
    )
    db.commit()
    return result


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
    current = OvernightStayRead.model_validate(row, from_attributes=True).model_dump(
        mode="json", include=set(OvernightStayWrite.model_fields)
    )
    payload = patch.validate_values(OvernightStayWrite, patch.apply(current))
    asserted = frozenset(change.path[0] for change in patch.changes if len(change.path) == 1)
    return _save(payload, hike, row, db, asserted=asserted)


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
    if group not in STAY_GROUPS or hike.status not in TERMINAL:
        raise HTTPException(409, "Retrospective automation is available for finished hikes.")
    row = _stay(db, hike_id, stay_id)
    try:
        apply_choice(row, group, payload.enabled, payload.source)
        now = datetime.now(UTC)
        reconcile_hike(db, hike, now)
        if group == "accommodation" and not row.field_nights and row.provisional_date is None:
            reconcile_stay_accommodation(db, row, now)
        validate_final_publication(db, hike)
    except PublicationError as exc:
        raise HTTPException(422, exc.issues) from exc
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    result = _stay_read(row, admin=True)
    db.commit()
    return result


@router.delete("/{stay_id}", status_code=204)
def delete_overnight_stay(hike_id: UUID, stay_id: UUID, db: DatabaseSession) -> Response:
    hike = _hike(db, hike_id, write=True)
    row = _stay(db, hike.id, stay_id)
    row.deleted = True
    row.enrichment_key = None
    db.commit()
    return Response(status_code=204)
