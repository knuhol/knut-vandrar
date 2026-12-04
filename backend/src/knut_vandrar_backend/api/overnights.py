"""Public overnight reads and authenticated corrections."""

from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select

from knut_vandrar_backend.api.auth import AdminViewer, require_admin_auth
from knut_vandrar_backend.api.editing import SectionPatch, require_draft_owner
from knut_vandrar_backend.api.hike_visibility import require_visible_hike
from knut_vandrar_backend.api.hikes import DatabaseSession
from knut_vandrar_backend.api.schemas.overnight import (
    OvernightPoiRead,
    OvernightStayRead,
    OvernightStayWrite,
)
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.overnight import OvernightStay
from knut_vandrar_backend.overnights.location import check_location
from knut_vandrar_backend.overnights.poi import nearby_pois
from knut_vandrar_backend.overnights.service import read_stays, source_dates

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


def _save(
    payload: OvernightStayWrite, hike: Hike, row: OvernightStay, db: DatabaseSession
) -> OvernightStay:
    dates = {day.isoformat() for day in payload.overnight_dates}
    for other in read_stays(db, hike.id):
        if other.id == row.id or not ((dates - source_dates(row)) & source_dates(other)):
            continue
        raise HTTPException(409, "Dates overlap another overnight stay")
    now = datetime.now(UTC)
    if (row.latitude, row.longitude) != (
        payload.latitude,
        payload.longitude,
    ) or row.location_status != "land":
        location_status = check_location(payload.latitude, payload.longitude, now)
        if location_status == "water":
            raise HTTPException(422, "Select overnight coordinates on land")
        row.location_status = location_status
        row.location_checked_at = now
    row.suppressed_dates = sorted(set(row.suppressed_dates or []) | source_dates(row))
    for key, value in payload.model_dump(exclude={"overnight_dates"}).items():
        setattr(row, key, value)
    row.manual_dates = row.overnight_dates = sorted(dates)
    row.manual = True
    row.provisional_date = None
    row.stationary_since = None
    row.enrichment_key = None
    kept = {
        day: evidence.copy() for day, evidence in (row.field_nights or {}).items() if day in dates
    }
    for evidence in kept.values():
        evidence.pop("arrival", None)
        evidence.pop("departure", None)
        evidence.pop("follow_departure", None)
    row.field_nights = kept or None
    db.commit()
    db.refresh(row)
    return row


@router.get("", response_model=list[OvernightStayRead])
def list_overnight_stays(
    hike_id: UUID, db: DatabaseSession, response: Response, admin: AdminViewer, locale: str = "en"
) -> list[OvernightStay]:
    require_visible_hike(db, hike_id, locale, admin)
    response.headers["Cache-Control"] = "no-store"
    return read_stays(db, hike_id, verified_only=True)


@router.get(
    "/review",
    response_model=list[OvernightStayRead],
    dependencies=[Depends(require_admin_auth)],
    openapi_extra={"x-admin-only": True},
)
def review_overnight_stays(
    hike_id: UUID, db: DatabaseSession, response: Response
) -> list[OvernightStay]:
    _hike(db, hike_id)
    response.headers["Cache-Control"] = "no-store"
    return read_stays(db, hike_id)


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
) -> OvernightStay:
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
        return existing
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
) -> OvernightStay:
    hike = _hike(db, hike_id, write=True)
    require_draft_owner(db, draft_owner, hike_id)
    row = _stay(db, hike_id, stay_id)
    current = OvernightStayRead.model_validate(row, from_attributes=True).model_dump(
        mode="json", include=set(OvernightStayWrite.model_fields)
    )
    payload = patch.validate_values(OvernightStayWrite, patch.apply(current))
    return _save(payload, hike, row, db)


@router.put("/{stay_id}", response_model=OvernightStayRead)
def replace_overnight_stay(
    hike_id: UUID, stay_id: UUID, payload: OvernightStayWrite, db: DatabaseSession
) -> OvernightStay:
    hike = _hike(db, hike_id, write=True)
    return _save(payload, hike, _stay(db, hike.id, stay_id), db)


@router.delete("/{stay_id}", status_code=204)
def delete_overnight_stay(hike_id: UUID, stay_id: UUID, db: DatabaseSession) -> Response:
    hike = _hike(db, hike_id, write=True)
    row = _stay(db, hike.id, stay_id)
    row.deleted = True
    row.enrichment_key = None
    db.commit()
    return Response(status_code=204)
