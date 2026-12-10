"""Public CRUD routes for hikes and localized reading."""

import hashlib
from collections.abc import Callable
from datetime import UTC, datetime
from decimal import Decimal
from math import ceil
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import RedirectResponse
from pydantic import AwareDatetime, BaseModel, Field, HttpUrl, TypeAdapter
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session, selectinload

from knut_vandrar_backend.api.auth import AdminViewer, require_admin_auth
from knut_vandrar_backend.api.authored import read_authored
from knut_vandrar_backend.api.editing import (
    TranslatedSectionPatch,
    editable_fields,
)
from knut_vandrar_backend.api.hike_categories import long_distance_condition
from knut_vandrar_backend.api.hike_datasets import (
    AppliedDatasetEdits,
    DatasetEdits,
    DatasetReceipt,
    apply_datasets,
)
from knut_vandrar_backend.api.hike_operations import fingerprint, saved_operation
from knut_vandrar_backend.api.hike_visibility import PUBLIC_MEDIA_CACHE, require_visible_hike
from knut_vandrar_backend.api.image_uploads import (
    IMAGE_RESPONSES,
    fit_image_dimensions,
    image_response,
)
from knut_vandrar_backend.api.locations import read_location
from knut_vandrar_backend.api.photos import read_gallery_page
from knut_vandrar_backend.api.schemas.hike import (
    CollectionHikeRead,
    CollectionMapRead,
    DraftHikeWrite,
    HikeAnnouncementRead,
    HikeCoverSources,
    HikeLocalizedRead,
    HikeNeighborRead,
    HikeNeighborsRead,
    HikePageContentRead,
    HikeRead,
    HikeSlugRead,
    HikeSummaryRead,
    HikeWrite,
    InfoCard,
    OngoingHikeRead,
    WandChange,
)
from knut_vandrar_backend.api.schemas.location import AchievementRead
from knut_vandrar_backend.api.schemas.pagination import Limit, Offset, Page
from knut_vandrar_backend.api.schemas.translation import FieldTranslationRead, TranslationBlocker
from knut_vandrar_backend.api.upload_limits import UploadBoundRoute
from knut_vandrar_backend.database.dependencies import get_db
from knut_vandrar_backend.hikes.automation import (
    GROUPS,
    HIKE_GROUPS,
    apply_choice,
    json_value,
    protect,
    view_groups,
)
from knut_vandrar_backend.hikes.collection import (
    collection_distance,
    collection_duration,
    collection_endpoint,
    collection_minutes,
    collection_overnights,
    collection_period,
    experience_category,
)
from knut_vandrar_backend.hikes.lifecycle import (
    DATE_EDITABILITY,
    TERMINAL,
    duration,
    instant,
    overnights_applicable,
    requires_full_reset,
    tracking_boundaries_ordered,
    transition_problem,
)
from knut_vandrar_backend.hikes.publication import (
    PublicationError,
    publication_issues,
    validate_final_publication,
)
from knut_vandrar_backend.hikes.reconcile import (
    reconcile_hike,
    reconcile_route_names,
    reset_calendar_results,
    selected_route,
    validate_actual_dates,
)
from knut_vandrar_backend.media.covers import (
    COVER_DERIVATIVE_TYPES,
    COVER_VARIANTS,
    effective_hike_cover,
)
from knut_vandrar_backend.media.photos import GALLERY_VARIANTS
from knut_vandrar_backend.media.storage import file_key, media_path
from knut_vandrar_backend.media.transactions import protect_transaction
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import (
    CoverVariant,
    Hike,
    HikeCover,
    HikeInfoCard,
    HikeRouteCountries,
    HikeSlugAlias,
    HikeTranslation,
)
from knut_vandrar_backend.models.location import (
    HikeAchievement,
    HikeGeographicLabel,
    HikeGeographicLabelTranslation,
    HikingLocation,
    LocationTranslation,
)
from knut_vandrar_backend.models.overnight import OvernightStay
from knut_vandrar_backend.models.photo import Photo
from knut_vandrar_backend.models.reference import InfoCardType
from knut_vandrar_backend.models.tracking import GarminSettings, HikeReplay
from knut_vandrar_backend.overnights.service import read_stays
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tags.service import tags_for, write_assignments
from knut_vandrar_backend.tracking.completion import retained_fixes, transition_hike
from knut_vandrar_backend.tracking.discovery import lock_tracking, prepare_start
from knut_vandrar_backend.tracking.replay import (
    active_replay_id,
    finish_replay,
    local_replay_available,
    require_field_replay_lifecycle,
    require_local,
)
from knut_vandrar_backend.tracking.routes import presentation
from knut_vandrar_backend.tracking.store import awaiting_departure
from knut_vandrar_backend.tracking.worker import ongoing_hikes
from knut_vandrar_backend.tracks.itinerary import RouteScopeError, select_itinerary
from knut_vandrar_backend.tracks.selection import (
    apply_route_scope,
    change_template,
    retire_superseded_template,
    validate_selection,
)
from knut_vandrar_backend.tracks.service import stage_fields, stages_for
from knut_vandrar_backend.translations.content import set_source
from knut_vandrar_backend.translations.core import (
    SOURCE_LOCALE,
    TARGET_LOCALES,
)
from knut_vandrar_backend.translations.fields import FIELDS_BY_OWNER, present
from knut_vandrar_backend.translations.lifecycle import (
    normalize_text,
    retire_units,
    track_source_changes,
    update_slug,
)
from knut_vandrar_backend.translations.public import (
    available_hike_locale,
    has_missing_optional_translations,
    hike_locale_row_condition,
    policies,
    project_row,
    publication_translation_blockers,
)

router = APIRouter(prefix="/api/hikes", tags=["hikes"], route_class=UploadBoundRoute)
DatabaseSession = Annotated[Session, Depends(get_db)]


@router.get(
    "/{hike_id}/translation-readiness",
    dependencies=[Depends(require_admin_auth)],
    openapi_extra={"x-admin-only": True},
)
def get_translation_readiness(hike_id: UUID, db: DatabaseSession) -> list[TranslationBlocker]:
    hike = db.get(Hike, hike_id)
    if hike is None:
        raise HTTPException(404, "Hike not found")
    return [
        TranslationBlocker.model_validate(item)
        for item in publication_translation_blockers(db, hike)
    ]


@router.get(
    "/{hike_id}/achievements/optional-translations-missing",
    dependencies=[Depends(require_admin_auth)],
    openapi_extra={"x-admin-only": True},
)
def achievement_optional_translations_missing(hike_id: UUID, db: DatabaseSession) -> bool:
    require_visible_hike(db, hike_id, "en", True)
    achievements = select(HikeAchievement.id).where(HikeAchievement.hike_id == hike_id)
    return has_missing_optional_translations(db, "achievement", lambda key: key.in_(achievements))


@router.get("", response_model=Page[HikeSummaryRead])
def list_hikes(
    request: Request,
    db: DatabaseSession,
    admin: AdminViewer,
    locale: str = SOURCE_LOCALE,
    limit: Limit = 10,
    offset: Offset = 0,
    category: Literal["long_distance", "multi_day"] | None = None,
) -> Page[HikeSummaryRead]:
    _require_locale(db, locale)
    query = (
        select(HikeTranslation)
        .join(Hike)
        .where(hike_locale_row_condition(db, locale, preview=admin))
    )
    if category is not None:
        long_distance = long_distance_condition()
        query = query.where(long_distance if category == "long_distance" else ~long_distance)
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    covers = selectinload(HikeTranslation.hike).selectinload(Hike.cover_image)
    translations = db.scalars(
        query.options(covers.selectinload(HikeCover.assets))
        .order_by(Hike.published, *_hike_order())
        .limit(limit)
        .offset(offset)
    ).all()
    return Page(
        items=[
            _summary(db, translation.hike, translation, request, locale)
            for translation in translations
        ],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/collection")
def public_collection(
    request: Request, db: DatabaseSession, locale: str = SOURCE_LOCALE
) -> list[CollectionHikeRead]:
    return _collection(request, db, locale, drafts=False)


@router.get(
    "/collection-drafts",
    dependencies=[Depends(require_admin_auth)],
    openapi_extra={"x-admin-only": True},
)
def draft_collection(
    request: Request, response: Response, db: DatabaseSession, locale: str = SOURCE_LOCALE
) -> list[CollectionHikeRead]:
    response.headers["Cache-Control"] = "private, no-store"
    return _collection(request, db, locale, drafts=True)


@router.get("/collection-map")
def collection_map() -> CollectionMapRead:
    _, style, tokens = presentation()
    return CollectionMapRead(style=style, tokens=tokens)


def _collection(
    request: Request, db: Session, locale: str, *, drafts: bool
) -> list[CollectionHikeRead]:
    _require_locale(db, locale)
    cover = selectinload(HikeTranslation.hike).selectinload(Hike.cover_image)
    rows = db.scalars(
        select(HikeTranslation)
        .join(Hike)
        .where(
            Hike.published.is_(not drafts),
            hike_locale_row_condition(db, locale, preview=drafts),
        )
        .options(cover.selectinload(HikeCover.assets))
        .order_by(Hike.id)
    ).all()
    historical = [row.hike_id for row in rows if row.hike.status in TERMINAL]
    stays = {
        hike_id
        for hike_id, nights in db.execute(
            select(OvernightStay.hike_id, OvernightStay.overnight_dates).where(
                OvernightStay.hike_id.in_(historical),
                OvernightStay.deleted.is_(False),
            )
        )
        if nights
    }
    location_ids = {row.hike.location_id for row in rows if row.hike.location_id is not None}
    collection_ids = [row.hike_id for row in rows]
    locales = {SOURCE_LOCALE, locale}
    rules = policies(db)
    english = {
        row.hike_id: row
        for row in db.scalars(
            select(HikeTranslation).where(
                HikeTranslation.hike_id.in_(collection_ids),
                HikeTranslation.locale_code == SOURCE_LOCALE,
            )
        )
    }
    geographic = {
        (label.label_id, label.locale_code): label
        for label in db.scalars(
            select(HikeGeographicLabelTranslation).where(
                HikeGeographicLabelTranslation.label_id.in_(collection_ids),
                HikeGeographicLabelTranslation.locale_code.in_(locales),
            )
        )
    }
    location_text = {
        (location.location_id, location.locale_code): location
        for location in db.scalars(
            select(LocationTranslation).where(
                LocationTranslation.location_id.in_(location_ids),
                LocationTranslation.locale_code.in_(locales),
            )
        )
    }
    locations = {
        location_id: project_row(
            "location",
            location_text.get((location_id, SOURCE_LOCALE)),
            location_text.get((location_id, locale)),
            locale,
            rules,
        ).name
        for location_id in location_ids
    }
    countries = {
        snapshot.hike_id: snapshot
        for snapshot in db.scalars(
            select(HikeRouteCountries).where(HikeRouteCountries.hike_id.in_(collection_ids))
        )
    }
    projected = []
    for row in rows:
        hike = row.hike
        text_locale = row.locale_code
        title = project_row("hike", english.get(hike.id), row, text_locale, rules).title
        geographic_label = project_row(
            "hike_geographic_label",
            geographic.get((hike.id, SOURCE_LOCALE)),
            geographic.get((hike.id, text_locale)),
            text_locale,
            rules,
        ).geographic_label
        snapshot = countries.get(hike.id)
        country_codes = (
            snapshot.country_codes
            if snapshot is not None
            and snapshot.status == hike.status
            and instant(snapshot.hike_updated_at) == instant(hike.updated_at)
            else []
        )
        projected.append(
            _collection_hike(
                row,
                request,
                title=title,
                geographic_label=geographic_label,
                confirmed_stay=hike.id in stays,
                country_codes=country_codes,
                location_name=locations.get(hike.location_id) if hike.location_id else None,
            )
        )
    return projected


def _collection_hike(
    row: HikeTranslation,
    request: Request,
    *,
    title: str,
    geographic_label: str | None,
    confirmed_stay: bool,
    country_codes: list[str],
    location_name: str | None,
) -> CollectionHikeRead:
    hike = row.hike
    start, end = collection_period(hike)
    elapsed = collection_duration(start, end)
    kilometres = collection_distance(hike)
    overnight = collection_overnights(hike, start, end, confirmed_stay=confirmed_stay)
    return CollectionHikeRead(
        id=hike.id,
        status=hike.status,
        published=hike.published,
        category=experience_category(kilometres, elapsed, overnight),
        title=title,
        slug=row.slug,
        geographic_label=geographic_label,
        location_name=location_name,
        country_codes=country_codes,
        start=collection_endpoint(hike, start=True),
        end=collection_endpoint(hike, start=False),
        start_name=hike.start_point,
        end_name=hike.end_point if hike.status != HikeStatus.ABORTED else None,
        start_at=start,
        end_at=end,
        actual_end_at=instant(hike.actual_end_at) if hike.actual_end_at else None,
        time_zone=hike.time_zone,
        distance_km=kilometres,
        duration_minutes=collection_minutes(elapsed),
        cover_sources=_cover_sources(hike, request, row.locale_code),
    )


@router.get("/ongoing", response_model=OngoingHikeRead | None, response_model_exclude_unset=True)
def get_ongoing_hike(
    request: Request,
    response: Response,
    db: DatabaseSession,
    admin: AdminViewer,
    locale: str = SOURCE_LOCALE,
    include_announcement: bool = False,
) -> OngoingHikeRead | None:
    response.headers["Cache-Control"] = "private, no-store"
    _require_locale(db, locale)
    active = ongoing_hikes(db)
    if len(active) != 1:
        return None
    hike = active[0]
    if not admin and not hike.published:
        return None
    replay = hike.id == active_replay_id(db)
    if replay and (not admin or not local_replay_available() or not hike.published):
        return None
    translation = _display_translation(db, hike, locale)
    if translation is None:
        return None
    active_hike = OngoingHikeRead(
        id=hike.id,
        locale=locale,
        slug=translation.slug,
        awaiting_departure=awaiting_departure(db, hike),
    )
    if include_announcement and hike.published:
        localized = _localized(db, translation, locale)
        geographic_label = localized.geographic_label
        if not geographic_label and hike.location_id:
            geographic_label = project_row(
                "location",
                db.get(LocationTranslation, (hike.location_id, SOURCE_LOCALE)),
                db.get(LocationTranslation, (hike.location_id, locale)),
                locale,
                policies(db),
            ).name
        active_hike.announcement = HikeAnnouncementRead(
            title=localized.title,
            geographic_label=geographic_label or None,
            cover_sources=_cover_sources(
                hike,
                request,
                locale,
                cover=effective_hike_cover(db, hike, allow_replay_source=replay),
            ),
            private_cover=replay,
        )
    return active_hike


def _hike_order(reverse: bool = False) -> tuple[Any, ...]:
    start = func.coalesce(Hike.actual_start_at, Hike.planned_start_at)
    return (
        (start.asc().nulls_first(), Hike.id.desc())
        if reverse
        else (start.desc().nulls_last(), Hike.id.asc())
    )


@router.get("/{hike_id}/neighbors/{locale}", response_model=HikeNeighborsRead)
def get_hike_neighbors(
    hike_id: UUID, locale: str, db: DatabaseSession, admin: AdminViewer
) -> HikeNeighborsRead:
    """Adjacent translated hikes in the same stable order as the public hike listing."""
    _require_locale(db, locale)
    hike = require_visible_hike(db, hike_id, locale, admin)
    if _display_translation(db, hike, locale, preview=admin) is None:
        raise HTTPException(status_code=404, detail="Hike translation not found")
    return _read_hike_neighbors(db, hike, locale, admin=admin)


def _read_hike_neighbors(db: Session, hike: Hike, locale: str, *, admin: bool) -> HikeNeighborsRead:
    start = func.coalesce(Hike.actual_start_at, Hike.planned_start_at)
    current_start = hike.actual_start_at or hike.planned_start_at
    query = (
        select(HikeTranslation)
        .join(Hike)
        .where(hike_locale_row_condition(db, locale, preview=admin))
    )

    def neighbor(previous: bool) -> HikeNeighborRead | None:
        id_condition = Hike.id < hike.id if previous else Hike.id > hike.id
        if current_start is None:
            condition = and_(start.is_(None), id_condition)
            if previous:
                condition = or_(start.is_not(None), condition)
        else:
            date_condition = start > current_start if previous else start < current_start
            condition = or_(date_condition, and_(start == current_start, id_condition))
            if not previous:
                condition = or_(condition, start.is_(None))
        translation = db.scalar(query.where(condition).order_by(*_hike_order(previous)).limit(1))
        return (
            HikeNeighborRead(
                id=translation.hike_id,
                title=_localized(db, translation, locale).title,
                slug=translation.slug,
            )
            if translation
            else None
        )

    return HikeNeighborsRead(previous=neighbor(True), next=neighbor(False))


@router.get(
    "/{hike_id}",
    response_model=HikeRead,
    responses={404: {"description": "Hike translation not found"}},
)
def get_hike(
    hike_id: UUID,
    request: Request,
    db: DatabaseSession,
    admin: AdminViewer,
    locale: str = SOURCE_LOCALE,
) -> HikeRead:
    _require_locale(db, locale)
    hike = require_visible_hike(db, hike_id, locale, admin)
    translation = _display_translation(db, hike, locale, preview=admin)
    if translation is None:
        raise HTTPException(status_code=404, detail="Hike translation not found")
    return _detail(db, hike, translation, request, locale, admin=admin)


@router.get(
    "/{hike_id}/cover-image",
    name="get_hike_cover_image",
    response_class=Response,
    responses={**IMAGE_RESPONSES, 307: {"description": "Cover has a newer version"}},
)
def get_hike_cover_image(
    hike_id: UUID,
    request: Request,
    db: DatabaseSession,
    admin: AdminViewer,
    variant: CoverVariant | Literal["thumbnail"] | None = None,
    v: str | None = None,
    locale: str = SOURCE_LOCALE,
) -> Response:
    hike = require_visible_hike(db, hike_id, locale, admin)
    cover = effective_hike_cover(db, hike, allow_replay_source=admin and local_replay_available())
    if cover is None:
        raise HTTPException(status_code=404, detail="Hike cover image not found")
    if variant == "thumbnail":
        checksum = cover.photo.thumbnail_sha256
        content_type = "image/webp"
    else:
        derivative = cover.assets.get(variant) if variant is not None else None
        checksum = derivative.sha256 if derivative is not None else cover.sha256
        content_type = (
            COVER_DERIVATIVE_TYPES[derivative.kind]
            if derivative is not None
            else cover.content_type
        )

    if v is not None and v != checksum:
        current = request.url.include_query_params(v=checksum)
        return RedirectResponse(
            f"{current.path}?{current.query}", headers={"Cache-Control": "no-store"}
        )
    path = media_path(settings.media_root, file_key(checksum))
    if not path.is_file():
        raise HTTPException(404, "Cover file not found")
    response = image_response(path.read_bytes, content_type, checksum, request)
    response.headers["Cache-Control"] = "private, no-store" if admin else PUBLIC_MEDIA_CACHE
    return response


@router.get(
    "/{locale}/{slug}",
    response_model=HikeRead,
    responses={
        308: {"description": "Old slug"},
        404: {"description": "Hike translation not found"},
    },
)
def get_hike_by_slug(
    locale: str,
    slug: str,
    request: Request,
    db: DatabaseSession,
    admin: AdminViewer,
    include_page_content: bool = False,
) -> HikeRead | Response:
    _require_locale(db, locale)
    translation = db.scalar(
        select(HikeTranslation).where(
            HikeTranslation.locale_code == locale, HikeTranslation.slug == slug
        )
    )
    if translation is None:
        alias = db.scalar(
            select(HikeSlugAlias).where(
                HikeSlugAlias.locale_code == locale, HikeSlugAlias.slug == slug
            )
        )
        if alias is not None:
            owner = require_visible_hike(db, alias.hike_id, locale, admin)
            if (current := _display_translation(db, owner, locale, preview=admin)) is None:
                raise HTTPException(404, "Hike translation not found")
            canonical = current.slug
            if canonical != slug:
                query = "?include_page_content=true" if include_page_content else ""
                return RedirectResponse(
                    url=f"/api/hikes/{locale}/{canonical}{query}",
                    status_code=308,
                    headers={"Cache-Control": "no-store"},
                )
            translation = current
        elif admin and locale != SOURCE_LOCALE:
            translation = db.scalar(
                select(HikeTranslation)
                .join(Hike)
                .where(
                    Hike.published.is_(False),
                    hike_locale_row_condition(db, locale, preview=True),
                    HikeTranslation.slug == slug,
                )
            )
    if translation is None:
        raise HTTPException(404, "Hike translation not found")
    hike = require_visible_hike(db, translation.hike_id, locale, admin)
    return _detail(
        db,
        hike,
        translation,
        request,
        locale,
        admin=admin,
        public_route=True,
        include_page_content=include_page_content,
    )


class CompletionPreview(BaseModel):
    end_at: datetime
    retained_points: int


@router.post("/{hike_id}/completion-preview")
def completion_preview(
    hike_id: UUID, cutoff: AwareDatetime, db: DatabaseSession
) -> CompletionPreview:
    hike = db.get(Hike, hike_id)
    if not hike or hike.status != HikeStatus.ONGOING:
        raise HTTPException(409, "The hike is no longer ongoing")
    retained = retained_fixes(db, hike, cutoff)
    return CompletionPreview(
        end_at=retained[-1].recorded_at if retained else cutoff, retained_points=len(retained)
    )


class HikeAutomationEdits(BaseModel):
    expected: str
    choices: dict[str, WandChange] = Field(min_length=1, max_length=len(HIKE_GROUPS))


class HikeSectionPatch(TranslatedSectionPatch):
    confirm_route_replacement: bool = False
    confirm_calendar_reset: bool = False
    datasets: DatasetEdits | None = None
    automation: HikeAutomationEdits | None = None


@router.patch("/{hike_id}", response_model=HikeRead)
def patch_hike(
    hike_id: UUID, patch: HikeSectionPatch, request: Request, db: DatabaseSession
) -> HikeRead:
    lock_tracking(db)
    hike = db.get(Hike, hike_id, with_for_update=True)
    if hike is None:
        raise HTTPException(404, "Hike not found")
    changed = {item.path[0] for item in patch.changes}
    datasets = patch.datasets
    if patch.automation:
        if datasets is not None or any(
            group not in HIKE_GROUPS or group == "overnight_register"
            for group in patch.automation.choices
        ):
            raise HTTPException(422, "Automation changes are outside this editor scope.")
        if patch.automation.expected != publication_revision(hike):
            raise HTTPException(412, {"code": "context_changed"})
    digest = None
    if datasets is not None:
        if changed - {"tracking_start_at", "tracking_end_at"} or patch.translation_changes:
            raise HTTPException(422, "Save actual route files with their tracking fields only.")
        digest = fingerprint(patch, f"{hike_id}:actual-route-files", exclude_unset=True)
        if saved := saved_operation(db, datasets.request_id, digest):
            result = get_hike(hike_id, request, db, True)
            result.dataset_outcomes = DatasetReceipt.model_validate(saved.outcome).dataset_outcomes
            return result
        if datasets.expected != publication_revision(hike):
            raise HTTPException(412, {"code": "context_changed"})
    detail = get_hike(hike_id, request, db, True).model_dump(mode="json")
    current = editable_fields(DraftHikeWrite, detail)
    values = patch.apply(
        current, context={"published": hike.published, "status": hike.status.value}
    )
    payload = patch.validate_values(DraftHikeWrite, values)
    finish_translations = patch.prepare_translations(db, hike_id, "hike", "hike_geographic_label")
    dataset_edits = None
    if datasets is not None and digest is not None:
        try:
            applied = apply_datasets(db, hike, datasets.files(), settings.media_root)
        except (ValueError, OSError) as exc:
            raise HTTPException(422, str(exc)) from exc
        dataset_edits = AppliedDatasetEdits(datasets.request_id, digest, applied)
    return save_hike(
        hike,
        payload,
        request,
        db,
        changed,
        patch.protected_translation_removals,
        finish_translations,
        confirm_replacement=patch.confirm_route_replacement,
        confirm_reset=patch.confirm_calendar_reset,
        dataset_edits=dataset_edits,
        automation=patch.automation,
    )


@router.put("/{hike_id}", response_model=HikeRead)
def replace_hike(
    hike_id: UUID,
    payload: HikeWrite,
    request: Request,
    db: DatabaseSession,
    confirm_route_replacement: bool = False,
    confirm_calendar_reset: bool = False,
) -> HikeRead:
    lock_tracking(db)
    hike = db.get(Hike, hike_id, with_for_update=True)
    if hike is None:
        raise HTTPException(404, "Hike not found")
    return save_hike(
        hike,
        payload,
        request,
        db,
        confirm_replacement=confirm_route_replacement,
        confirm_reset=confirm_calendar_reset,
    )


def hike_field_error(field: str, message: str) -> HTTPException:
    return HTTPException(422, [{"loc": [field], "msg": message}])


def save_hike(
    hike: Hike,
    payload: HikeWrite,
    request: Request,
    db: Session,
    changed: set[str] | None = None,
    confirmed: dict[str, dict[str, UUID]] | None = None,
    finish_translations: Callable[[], list[FieldTranslationRead]] | None = None,
    *,
    confirm_replacement: bool = False,
    confirm_reset: bool = False,
    dataset_edits: AppliedDatasetEdits | None = None,
    automation: HikeAutomationEdits | None = None,
) -> HikeRead:
    require_field_replay_lifecycle(db, hike, payload.status)
    if problem := transition_problem(hike, payload.status):
        raise hike_field_error("status", problem)
    changed = changed if changed is not None else set(payload.model_fields_set)
    for field, permitted in DATE_EDITABILITY.items():
        incoming, saved = getattr(payload, field), getattr(hike, field)
        if (
            field in changed
            and payload.status not in permitted
            and ((instant(saved) if saved is not None else None) != incoming)
        ):
            raise hike_field_error(field, "This date is read-only for the selected lifecycle.")
    start_boundary = payload.tracking_start_at
    end_boundary = payload.tracking_end_at
    if not tracking_boundaries_ordered(start_boundary, end_boundary):
        raise hike_field_error("tracking_end_at", "Tracking end must follow tracking start.")
    reset = requires_full_reset(hike, start_boundary, end_boundary, payload.time_zone)
    if reset and not confirm_reset:
        field = next(
            field
            for field in ("tracking_start_at", "tracking_end_at", "time_zone")
            if field in changed
        )
        raise hike_field_error(
            field, "Confirm that recalculation removes manual stay and stage corrections."
        )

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
            protect_transaction(db, settings.media_root)
        change_template(db, hike, collection, confirmed=confirm_replacement)
    except RouteScopeError as error:
        raise hike_field_error(error.field, str(error)) from error
    except ValueError as error:
        raise hike_field_error("track_collection_id", str(error)) from error

    if not replacement and "stop_stage" in changed:
        selected_stage_ids = {stage.id for stage in itinerary.stages} if itinerary else set()
        if payload.stop_stage is not None and payload.stop_stage not in selected_stage_ids:
            raise hike_field_error("stop_stage", "Choose a stage in the selected itinerary.")
        hike.stop_stage = payload.stop_stage
    apply_route_scope(db, hike, itinerary, payload.start_stage, payload.end_stage)
    trail = location is not None and location.kind == "trail"
    if trail:
        for field in set(NAMED_ROUTE_FIELDS) & changed:
            existing = getattr(hike, field)
            if field == "named_route_url" and existing:
                existing = HttpUrl(existing)
            if getattr(payload, field) != existing:
                raise hike_field_error(
                    field, "Named route fields are unavailable for a trail hike."
                )
    english = _translation(db, hike.id, SOURCE_LOCALE)
    if english is None:
        raise HTTPException(409, "English source translation is missing")
    english_fields = {
        field.name: normalize_text(field, getattr(payload.english, field.name))
        for field in FIELDS_BY_OWNER["hike"]
    }
    if any(getattr(english, field) != value for field, value in english_fields.items()):
        if english.title != payload.english.title and present(payload.english.title):
            update_slug(db, english, payload.english.title)
        track_source_changes(db, "hike", hike.id, english, english_fields, confirmed)
        for field, value in english_fields.items():
            setattr(english, field, value)

    for name in HIKE_GROUPS:
        if set(GROUPS[name].fields) & changed and not (name == "stopping_stage" and replacement):
            protect(hike, name)
    entering = hike.status != HikeStatus.ONGOING and payload.status == HikeStatus.ONGOING
    finishing = hike.status == HikeStatus.ONGOING and payload.status in TERMINAL
    if entering:
        prepare_start(db)
    hike.location_id = payload.location_id
    hike.time_zone = payload.time_zone
    hike.tracking_start_at = start_boundary
    hike.tracking_end_at = end_boundary
    for field in (*DATE_EDITABILITY, "distance_km", "ascent_m", "start_point", "end_point"):
        if field in changed:
            value = getattr(payload, field)
            setattr(
                hike,
                field,
                Decimal(str(value)) if field == "distance_km" and value is not None else value,
            )
    if "geographic_label" in payload.english.model_fields_set:
        _set_source_label(db, hike.id, payload.english.geographic_label, confirmed)
    _replace_extra(hike, payload, changed, retain_named_route=trail)
    if "tag_ids" in changed:
        write_assignments(db, hike, payload.tag_ids)
    if "cards" in changed:
        _replace_cards(db, hike, payload)
    translations = finish_translations() if finish_translations else None
    if reset:
        reset_calendar_results(db, hike)
    final_error = None
    now = datetime.now(UTC)
    lifecycle_change = hike.status != payload.status
    needs_full_reconciliation = bool(
        reset
        or (dataset_edits is not None and dataset_edits.changes.changed)
        or replacement
        or changed
        & {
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
    try:
        if lifecycle_change:
            session = db.get(HikeReplay, hike.id) if finishing else None
            config = (
                db.get(GarminSettings, 1, with_for_update=True)
                if finishing and not session
                else None
            )
            ended_at = finish_replay(db, hike, session, now) if session else now
            final_error = transition_hike(
                db,
                hike,
                payload.status,
                ended_at,
                config=config,
                replay=session is not None,
                rebuild_calendar=reset,
            )
        elif not automation:
            if needs_full_reconciliation:
                reconcile_hike(
                    db,
                    hike,
                    now,
                    rebuild_calendar=reset,
                    inputs=dataset_edits.changes.inputs if dataset_edits else None,
                )
            elif changed.intersection(
                (*GROUPS["start_coordinates"].fields, *GROUPS["end_coordinates"].fields)
            ):
                reconcile_route_names(hike, selected_route(db, hike), now)
        if automation:
            apply_hike_automation(
                db,
                hike,
                automation.choices,
                now,
                full_reconcile=needs_full_reconciliation and not lifecycle_change,
                rebuild_calendar=reset,
                changed_fields=frozenset(changed),
            )
        db.flush()
        validate_final_publication(db, hike)
    except PublicationError as exc:
        raise HTTPException(422, exc.issues) from exc
    if replacement:
        retire_superseded_template(db, hike, previous_template_id)
    result = _detail(db, hike, english, request, admin=True)
    result.section_translations = translations or None
    result.final_mapshare_error = final_error
    if dataset_edits is not None:
        result.dataset_outcomes = dataset_edits.acknowledge(db, hike, settings.media_root)
    db.commit()
    return result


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
            raise HTTPException(404, "Automation group not found.")
        if (
            group in {"stopping_stage", "stopping_coordinates"}
            and hike.status != HikeStatus.ABORTED
        ):
            raise HTTPException(409, "Stopping information is available for aborted hikes.")
        if group == "overnight_register" and (
            hike.status not in TERMINAL or hike.time_zone is None
        ):
            raise HTTPException(409, "Set a time zone on a finished hike to automate its stays.")
        field = GROUPS[group].fields[0]
        if (
            payload.source is not None
            and field in DATE_EDITABILITY
            and hike.status not in DATE_EDITABILITY[field]
        ):
            raise hike_field_error(field, "This date cannot be edited in the current lifecycle.")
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
            raise hike_field_error(field, str(exc)) from exc
    validate_actual_dates(hike)
    if full_reconcile or groups:
        reconcile_hike(
            db,
            hike,
            now,
            register_source=register_source,
            rebuild_calendar=rebuild_calendar,
            groups=None if full_reconcile else frozenset(groups),
        )


def automation_hike(db: Session, hike_id: UUID, expected: str | None) -> Hike:
    lock_tracking(db)
    hike = db.get(Hike, hike_id, with_for_update=True)
    if hike is None:
        raise HTTPException(404, "Hike not found.")
    if expected is not None and expected != publication_revision(hike):
        raise HTTPException(412, {"code": "context_changed"})
    return hike


def automation_snapshot(db: Session, hike: Hike, request: Request) -> HikeRead:
    english = _translation(db, hike.id, SOURCE_LOCALE)
    if english is None:
        raise HTTPException(409, "English source translation is missing.")
    return _detail(db, hike, english, request, admin=True)


class HikeAutomationPreview(BaseModel):
    automation: dict[str, dict[str, object]]
    values: dict[str, object]


@router.post(
    "/{hike_id}/automation/preview",
    dependencies=[Depends(require_admin_auth)],
    openapi_extra={"x-admin-only": True},
)
def preview_hike_automation(
    hike_id: UUID, payload: HikeAutomationEdits, db: DatabaseSession
) -> HikeAutomationPreview:
    hike = automation_hike(db, hike_id, payload.expected)
    preview = db.begin_nested()
    try:
        apply_hike_automation(db, hike, payload.choices, datetime.now(UTC))
        values = {}
        for group in payload.choices:
            for field in GROUPS[group].fields:
                if field != "stays":
                    value = getattr(hike, field)
                    values[field] = json_value(
                        instant(value) if isinstance(value, datetime) else value
                    )
        return HikeAutomationPreview(
            automation=view_groups(hike, tuple(payload.choices)), values=values
        )
    except PublicationError as exc:
        raise HTTPException(422, exc.issues) from exc
    finally:
        preview.rollback()


@router.put("/{hike_id}/automation/{group}", response_model=HikeRead)
def set_hike_automation(
    hike_id: UUID, group: str, payload: WandChange, request: Request, db: DatabaseSession
) -> HikeRead:
    hike = automation_hike(db, hike_id, payload.expected)
    try:
        apply_hike_automation(db, hike, {group: payload}, datetime.now(UTC))
        validate_final_publication(db, hike)
    except PublicationError as exc:
        raise HTTPException(422, exc.issues) from exc
    result = automation_snapshot(db, hike, request)
    db.commit()
    return result


@router.post(
    "/{hike_id}/recalculate",
    dependencies=[Depends(require_admin_auth), Depends(require_local)],
    openapi_extra={"x-admin-only": True},
)
def recalculate(hike_id: UUID, expected: str, request: Request, db: DatabaseSession) -> HikeRead:
    hike = automation_hike(db, hike_id, expected)
    try:
        reset_calendar_results(db, hike)
        replay = db.get(HikeReplay, hike.id) if hike.status == HikeStatus.ONGOING else None
        reconcile_hike(
            db,
            hike,
            (replay.position if replay else None) or datetime.now(UTC),
            rebuild_calendar=True,
            force_evidence=True,
        )
        validate_final_publication(db, hike)
    except PublicationError as exc:
        raise HTTPException(422, exc.issues) from exc
    result = automation_snapshot(db, hike, request)
    db.commit()
    return result


@router.delete("/{hike_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_hike(hike_id: UUID, db: DatabaseSession) -> Response:
    lock_tracking(db)
    protect_transaction(db, settings.media_root)
    hike = db.get(Hike, hike_id, with_for_update=True)
    if hike is None:
        raise HTTPException(status_code=404, detail="Hike not found")
    if hike.id == active_replay_id(db):
        raise HTTPException(409, "Finish this replay in the Field workspace before deleting it.")
    # Lock child owners before invalidating their jobs. Terminal jobs and history survive deletion.
    db.get(HikeGeographicLabel, hike_id, with_for_update=True)
    for kind, child in (("photo", Photo), ("achievement", HikeAchievement)):
        children = list(
            db.scalars(
                select(child.id)
                .where(child.hike_id == hike_id)
                .order_by(child.id)
                .with_for_update()
            )
        )
        retire_units(db, kind, children)
    for kind in ("hike", "hike_geographic_label"):
        retire_units(db, kind, [hike_id])
    if hike.cover_image is not None:
        hike.cover_image = None
        db.flush()
    db.delete(hike)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _require_locale(db: Session, locale: str) -> None:
    from knut_vandrar_backend.models.reference import Language

    language = db.get(Language, locale)
    if language is None or not language.enabled:
        raise HTTPException(status_code=404, detail="Language not found")


def _validate_location(db: Session, location_id: UUID | None) -> HikingLocation | None:
    if location_id is None:
        return None
    location = db.get(HikingLocation, location_id, with_for_update={"read": True})
    if location is None:
        raise HTTPException(status_code=422, detail="Location not found")
    return location


def _translation(db: Session, hike_id: UUID, locale: str) -> HikeTranslation | None:
    return db.scalar(
        select(HikeTranslation).where(
            HikeTranslation.hike_id == hike_id,
            HikeTranslation.locale_code == locale,
        )
    )


def _display_translation(
    db: Session, hike: Hike, locale: str, *, preview: bool = False
) -> HikeTranslation | None:
    if not preview and hike.published and not available_hike_locale(db, locale, hike):
        return None
    translation = _translation(db, hike.id, locale)
    if translation is None and not hike.published and locale != SOURCE_LOCALE:
        return _translation(db, hike.id, SOURCE_LOCALE)
    return translation


def publication_revision(hike: Hike) -> str:
    fields = [
        str(hike.updated_at),
        str(hike.published),
        str(hike.status),
        str(hike.track_collection_id),
        *(
            str(instant(value)) if (value := getattr(hike, key)) else "None"
            for key in ("planned_start_at", "planned_end_at", "actual_start_at", "actual_end_at")
        ),
        *(
            repr((row.locale_code, row.title, row.slug, row.updated_at))
            for row in sorted(hike.translations, key=lambda row: row.locale_code)
        ),
    ]
    return hashlib.sha256(repr(fields).encode()).hexdigest()


def _detail(
    db: Session,
    hike: Hike,
    translation: HikeTranslation,
    request: Request,
    requested_locale: str = SOURCE_LOCALE,
    *,
    admin: bool = False,
    public_route: bool = False,
    include_page_content: bool = False,
) -> HikeRead:
    locale = requested_locale if hike.published else translation.locale_code
    card_adapter = TypeAdapter(InfoCard)
    card_order = (
        InfoCardType.sort_order_active
        if hike.status in {HikeStatus.PLANNED, HikeStatus.ONGOING}
        else InfoCardType.sort_order_finished
    )
    ordered_cards = db.scalars(
        select(HikeInfoCard)
        .join(InfoCardType, HikeInfoCard.type == InfoCardType.type)
        .where(HikeInfoCard.hike_id == hike.id)
        .order_by(card_order, HikeInfoCard.sort_order, HikeInfoCard.id)
    )
    cards = [card_adapter.validate_python(item.data) for item in ordered_cards]
    actual_stop = (public_route or not admin) and hike.status == HikeStatus.ABORTED
    first_stage = last_stage = None
    if hike.track_collection_id and hike.route_direction:
        selected_stages = select_itinerary(
            stages_for(db, hike.track_collection_id),
            hike.start_stage,
            hike.end_stage,
            hike.route_direction,
        ).stages
        if selected_stages and actual_stop:
            first_stage = stage_fields(selected_stages[0])["stage"]
            stopping_stage = hike.stop_stage
            if stopping_stage is None and hike.stop_latitude is not None:
                route = selected_route(db, hike)
                stopping_stage = route.matched_stop_stage if route else None
            last_stage = next(
                (
                    stage_fields(stage)["stage"]
                    for stage in selected_stages
                    if stage.id == stopping_stage
                ),
                None,
            )
        elif len(selected_stages) > 1:
            first_stage = stage_fields(selected_stages[0])["stage"]
            last_stage = stage_fields(selected_stages[-1])["stage"]
    extra = _extra_read(db, hike)
    if actual_stop:
        extra.update(end_latitude=hike.stop_latitude, end_longitude=hike.stop_longitude)
    automation_groups = tuple(
        group
        for group in HIKE_GROUPS
        if (
            group != "overnight_register"
            or (hike.status in TERMINAL and hike.time_zone is not None)
        )
        and (
            group not in {"stopping_stage", "stopping_coordinates"}
            or hike.status == HikeStatus.ABORTED
        )
    )
    return HikeRead(
        page_content=HikePageContentRead(
            gallery=read_gallery_page(db, hike.id, requested_locale, admin=admin),
            neighbors=_read_hike_neighbors(db, hike, requested_locale, admin=admin),
        )
        if include_page_content
        else None,
        awaiting_departure=awaiting_departure(db, hike),
        initial_status=hike.initial_status if admin else None,
        first_stage_number=first_stage,
        last_stage_number=last_stage,
        automation=view_groups(hike, automation_groups) if admin else {},
        automation_conflicts=(hike.automation or {}).get("conflict", {}).get("issues", [])
        if admin
        else [],
        provisional=hike.provisional,
        tracking_start_at=instant(hike.tracking_start_at)
        if admin and hike.tracking_start_at is not None
        else None,
        tracking_end_at=instant(hike.tracking_end_at)
        if admin and hike.tracking_end_at is not None
        else None,
        route_direction=hike.route_direction,
        duration_minutes=_duration_minutes(hike),
        overnights_applicable=overnights_applicable(hike) if admin else None,
        publication_blockers=publication_issues(db, hike) if admin else [],
        publication_revision=publication_revision(hike),
        translation_blockers=[
            TranslationBlocker.model_validate(item)
            for item in publication_translation_blockers(db, hike)
        ]
        if not hike.published
        else [],
        published=hike.published,
        id=hike.id,
        track_collection_id=hike.track_collection_id,
        tags=tags_for(db, hike, locale),
        has_geographic_label=db.get(HikeGeographicLabel, hike.id) is not None,
        english_title=next(
            (item.title for item in hike.translations if item.locale_code == SOURCE_LOCALE), None
        ),
        location=read_location(db, hike.location, request, locale) if hike.location else None,
        status=hike.status,
        time_zone=hike.time_zone,
        planned_start_at=instant(hike.planned_start_at)
        if hike.planned_start_at is not None
        else None,
        planned_end_at=instant(hike.planned_end_at) if hike.planned_end_at is not None else None,
        actual_start_at=instant(hike.actual_start_at) if hike.actual_start_at is not None else None,
        actual_end_at=instant(hike.actual_end_at) if hike.actual_end_at is not None else None,
        distance_km=float(hike.distance_km) if hike.distance_km is not None else None,
        ascent_m=hike.ascent_m,
        start_point=hike.start_point,
        end_point=None if actual_stop else hike.end_point,
        duration_days=_duration_days(hike),
        cover_photo_id=hike.cover_image.photo_id if hike.cover_image else None,
        cover_image_url=(
            str(request.url_for("get_hike_cover_image", hike_id=str(hike.id)))
            if hike.cover_image is not None
            else None
        ),
        cover_sources=_cover_sources(hike, request, locale),
        translation=_localized(db, translation, locale),
        available_translations=[
            HikeSlugRead(locale=code, slug=item.slug)
            for code in sorted((SOURCE_LOCALE, *TARGET_LOCALES))
            if (item := _display_translation(db, hike, code)) is not None
            and (hike.published or item.locale_code == code)
        ],
        cards=cards,
        achievements=[
            AchievementRead.model_validate(read_authored(db, "achievement", item, locale))
            for item in db.scalars(
                select(HikeAchievement)
                .where(HikeAchievement.hike_id == hike.id)
                .order_by(HikeAchievement.sort_order, HikeAchievement.id)
            )
        ],
        **extra,
        created_at=hike.created_at,
        updated_at=hike.updated_at,
    )


def _summary(
    db: Session,
    hike: Hike,
    translation: HikeTranslation,
    request: Request,
    requested_locale: str,
) -> HikeSummaryRead:
    locale = requested_locale if hike.published else translation.locale_code
    return HikeSummaryRead(
        duration_minutes=_duration_minutes(hike),
        time_zone=hike.time_zone,
        published=hike.published,
        id=hike.id,
        location=read_location(db, hike.location, request, locale) if hike.location else None,
        status=hike.status,
        planned_start_at=instant(hike.planned_start_at)
        if hike.planned_start_at is not None
        else None,
        planned_end_at=instant(hike.planned_end_at) if hike.planned_end_at is not None else None,
        actual_start_at=instant(hike.actual_start_at) if hike.actual_start_at is not None else None,
        actual_end_at=instant(hike.actual_end_at) if hike.actual_end_at is not None else None,
        distance_km=float(hike.distance_km) if hike.distance_km is not None else None,
        ascent_m=hike.ascent_m,
        start_point=hike.start_point,
        end_point=None if hike.status == HikeStatus.ABORTED else hike.end_point,
        duration_days=_duration_days(hike),
        cover_image_url=(
            str(request.url_for("get_hike_cover_image", hike_id=str(hike.id)))
            if hike.cover_image is not None
            else None
        ),
        cover_sources=_cover_sources(hike, request, locale),
        translation=_localized(db, translation, locale),
    )


def _cover_sources(
    hike: Hike, request: Request, locale: str, *, cover: HikeCover | None = None
) -> HikeCoverSources | None:
    cover = cover if cover is not None else hike.cover_image
    if cover is None:
        return None
    url = request.url_for("get_hike_cover_image", hike_id=str(hike.id)).include_query_params(
        locale=locale
    )
    full = str(url.include_query_params(v=cover.sha256))
    variants = {
        key: str(url.include_query_params(variant=key, v=asset.sha256))
        for key, asset in cover.assets.items()
        if key in COVER_DERIVATIVE_TYPES
    }
    photo = cover.photo
    thumbnail = str(url.include_query_params(variant="thumbnail", v=photo.thumbnail_sha256))
    responsive: dict[int, str] = {}
    profiles = GALLERY_VARIANTS | COVER_VARIANTS
    for kind in ("thumbnail", "card", "mobile", "desktop"):
        source = thumbnail if kind == "thumbnail" else variants.get(kind)
        if source is not None:
            bound = profiles[kind][0]
            width, _ = fit_image_dimensions((photo.width, photo.height), bound)
            responsive.setdefault(width, source)
    return HikeCoverSources(
        full=full,
        desktop=variants.get("desktop", full),
        wide=variants.get("wide"),
        mobile=variants.get("mobile", full),
        card=variants.get("card", full),
        thumbnail=thumbnail,
        responsive=responsive,
    )


def _localized(
    db: Session, translation: HikeTranslation, locale: str | None = None
) -> HikeLocalizedRead:
    locale = locale or translation.locale_code
    rules = policies(db)
    source = (
        _translation(db, translation.hike_id, SOURCE_LOCALE)
        if locale != SOURCE_LOCALE
        else translation
    )
    target = translation if translation.locale_code == locale else None
    text = project_row("hike", source, target, locale, rules)
    label = db.get(HikeGeographicLabelTranslation, (translation.hike_id, locale))
    english_label = db.get(HikeGeographicLabelTranslation, (translation.hike_id, SOURCE_LOCALE))
    label_text = project_row("hike_geographic_label", english_label, label, locale, rules)
    return HikeLocalizedRead(
        locale=locale,
        title=text.title,
        tagline=text.tagline,
        geographic_label=label_text.geographic_label,
        summary_markdown=text.summary_markdown,
        description_markdown=text.description_markdown,
        slug=translation.slug,
    )


def _duration_minutes(hike: Hike) -> int | None:
    elapsed = duration(hike, datetime.now(UTC))
    if elapsed is None or elapsed.total_seconds() > 86400:
        return None
    return int((elapsed.total_seconds() + 30) // 60)


def _duration_days(hike: Hike) -> int | None:
    elapsed = duration(hike, datetime.now(UTC))
    if elapsed is None or elapsed.total_seconds() <= 86400:
        return None
    return ceil(elapsed.total_seconds() / 86400)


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
            raise HTTPException(
                status_code=422,
                detail=f"The info card type '{card['type']}' is not registered",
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
            raise HTTPException(
                status_code=422,
                detail=(
                    f"Info card '{card_type.type}' does not match its data structure: {exc.message}"
                ),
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
        setattr(hike, key, str(value) if key == "named_route_url" and value else value)


def _extra_read(db: Session, hike: Hike) -> dict[str, Any]:
    counts: dict[str, int] = {}
    for stay in read_stays(db, hike.id):
        if stay.night_count:
            counts[stay.accommodation_type] = (
                counts.get(stay.accommodation_type, 0) + stay.night_count
            )
    return {
        **{key: getattr(hike, key) for key in EXTRA_FIELDS},
        "overnights": [
            {"accommodation_type": kind, "night_count": count} for kind, count in counts.items()
        ],
    }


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
