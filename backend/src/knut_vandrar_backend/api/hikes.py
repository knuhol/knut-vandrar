"""Public CRUD routes for hikes and localized reading."""

from collections.abc import Sequence
from datetime import UTC, datetime
from math import ceil
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import RedirectResponse
from pydantic import AwareDatetime, BaseModel, TypeAdapter
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session, aliased, contains_eager, load_only
from sqlalchemy.orm.interfaces import LoaderOption

from knut_vandrar_backend.api.auth import AdminViewer, require_admin_auth
from knut_vandrar_backend.api.authored import read_authored
from knut_vandrar_backend.api.editing import (
    TranslatedSectionPatch,
    editable_fields,
)
from knut_vandrar_backend.api.hike_visibility import PUBLIC_MEDIA_CACHE, require_visible_hike
from knut_vandrar_backend.api.image_uploads import (
    IMAGE_RESPONSES,
    image_response,
)
from knut_vandrar_backend.api.location_reads import read_location, read_locations
from knut_vandrar_backend.api.photos import read_gallery_page
from knut_vandrar_backend.api.schemas.hike import (
    CollectionHikeRead,
    CollectionMapRead,
    HikeAnnouncementRead,
    HikeCoverSources,
    HikeLocalizedRead,
    HikeNeighborRead,
    HikeNeighborsRead,
    HikePageContentRead,
    HikeRead,
    HikeSlugRead,
    HikeSummaryRead,
    OngoingHikeRead,
)
from knut_vandrar_backend.api.schemas.location import AchievementRead, LocationRead
from knut_vandrar_backend.api.schemas.pagination import Limit, Offset, Page
from knut_vandrar_backend.api.schemas.translation import TranslationBlocker
from knut_vandrar_backend.api.tag_registry import tags_for
from knut_vandrar_backend.api.translations import field_read
from knut_vandrar_backend.api.upload_limits import UploadBoundRoute
from knut_vandrar_backend.database.dependencies import get_db
from knut_vandrar_backend.hikes.automation import (
    GROUPS,
    HIKE_GROUPS,
    json_value,
    view_groups,
)
from knut_vandrar_backend.hikes.collection import (
    HikeCategoryFilter,
    category_condition,
    collection_distance,
    collection_duration,
    collection_endpoint,
    collection_minutes,
    collection_overnights,
    collection_period,
    confirmed_stay_condition,
    experience_category,
)
from knut_vandrar_backend.hikes.collection_time import collection_zone_names
from knut_vandrar_backend.hikes.datasets import DatasetEdits, DatasetRequest
from knut_vandrar_backend.hikes.editing import (
    EXTRA_FIELDS,
    HikeEditResult,
    apply_hike_automation,
    apply_hike_edits,
    check_hike_patch,
    check_revision,
    edit_hike,
    finalize_hike_edit,
    hike_translation,
    lock_editor,
    recalculate_hike,
)
from knut_vandrar_backend.hikes.lifecycle import (
    TERMINAL,
    duration,
    instant,
    overnights_applicable,
)
from knut_vandrar_backend.hikes.operations import fingerprint
from knut_vandrar_backend.hikes.publication import (
    publication_issues,
    publication_revision,
)
from knut_vandrar_backend.hikes.reconcile import (
    selected_route,
)
from knut_vandrar_backend.hikes.values import (
    DraftHikeWrite,
    HikeAutomationEdits,
    HikeWrite,
    InfoCard,
    WandChange,
)
from knut_vandrar_backend.media.covers import (
    COVER_DERIVATIVE_TYPES,
    COVER_VARIANTS,
    effective_hike_cover,
)
from knut_vandrar_backend.media.encoding import fit_image_dimensions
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
    LocationTranslation,
)
from knut_vandrar_backend.models.photo import Photo
from knut_vandrar_backend.models.reference import InfoCardType
from knut_vandrar_backend.overnights.service import read_stays
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking.completion import retained_fixes
from knut_vandrar_backend.tracking.discovery import lock_tracking
from knut_vandrar_backend.tracking.replay import (
    active_replay_id,
    local_replay_available,
    require_local,
)
from knut_vandrar_backend.tracking.routes import presentation
from knut_vandrar_backend.tracking.store import awaiting_departure
from knut_vandrar_backend.tracking.worker import ongoing_hikes
from knut_vandrar_backend.tracks.itinerary import select_itinerary
from knut_vandrar_backend.tracks.service import stage_fields, stages_for
from knut_vandrar_backend.translations.core import (
    SOURCE_LOCALE,
    TARGET_LOCALES,
)
from knut_vandrar_backend.translations.fields import FIELDS
from knut_vandrar_backend.translations.lifecycle import (
    retire_units,
)
from knut_vandrar_backend.translations.public import (
    available_hike_locale,
    has_missing_optional_translations,
    hike_locale_row_condition,
    policies,
    project_row,
    project_value,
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
    category: HikeCategoryFilter | None = None,
) -> Page[HikeSummaryRead]:
    _require_locale(db, locale)
    query = (
        select(HikeTranslation)
        .join(Hike)
        .where(hike_locale_row_condition(db, locale, preview=admin))
    )
    if category is not None:
        query = query.where(category_condition(category, db))
    total = (
        db.scalar(
            select(func.count()).select_from(query.with_only_columns(HikeTranslation.id).subquery())
        )
        or 0
    )
    page = db.scalars(
        query.options(
            _hikes_with_covers(),
            contains_eager(HikeTranslation.hike)
            .defer(Hike.automation, raiseload=True)
            .joinedload(Hike.location),
        )
        .order_by(Hike.published, *_hike_order())
        .limit(limit)
        .offset(offset)
    ).all()
    # Drafts can select an English fallback alongside public rows in the requested language.
    locations = {row.hike.location.id: row.hike.location for row in page if row.hike.location}
    location_reads = read_locations(
        db, list(locations.values()), request, {r.locale_code for r in page}
    )
    localized = _localized_page(db, page)
    return Page(
        items=[
            _summary(
                row.hike,
                request,
                localized[row.hike_id],
                location_reads.get((row.hike.location_id, row.locale_code))
                if row.hike.location_id
                else None,
            )
            for row in page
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


def _hikes_with_covers() -> LoaderOption:
    return (
        contains_eager(HikeTranslation.hike)
        .defer(Hike.imported_candidates, raiseload=True)
        .defer(Hike.discovery_naming, raiseload=True)
        .joinedload(Hike.cover_image)
        .selectinload(HikeCover.assets, chunksize=500)
    )


def _collection(
    request: Request, db: Session, locale: str, *, drafts: bool
) -> list[CollectionHikeRead]:
    _require_locale(db, locale)
    english = (
        select(HikeTranslation.hike_id, HikeTranslation.title)
        .where(HikeTranslation.locale_code == SOURCE_LOCALE)
        .subquery()
    )
    english_label = aliased(HikeGeographicLabelTranslation)
    label = aliased(HikeGeographicLabelTranslation)
    names = select(LocationTranslation.location_id, LocationTranslation.name)
    english_place = names.where(LocationTranslation.locale_code == SOURCE_LOCALE).subquery()
    place = names.where(LocationTranslation.locale_code == locale).subquery()
    # Each join uses an owner/locale key. Only covers have multiple assets, loaded separately.
    rows = db.execute(
        select(
            HikeTranslation,
            HikeRouteCountries,
            confirmed_stay_condition(),
            english.c.title,
            english_label.geographic_label,
            label.geographic_label,
            english_place.c.name,
            place.c.name,
        )
        .select_from(HikeTranslation)
        .join(Hike)
        .outerjoin(HikeRouteCountries, HikeRouteCountries.hike_id == Hike.id)
        .outerjoin(english, english.c.hike_id == Hike.id)
        .outerjoin(
            english_label,
            and_(english_label.label_id == Hike.id, english_label.locale_code == SOURCE_LOCALE),
        )
        .outerjoin(
            label, and_(label.label_id == Hike.id, label.locale_code == HikeTranslation.locale_code)
        )
        .outerjoin(english_place, english_place.c.location_id == Hike.location_id)
        .outerjoin(place, place.c.location_id == Hike.location_id)
        .where(
            Hike.published.is_(not drafts),
            hike_locale_row_condition(db, locale, preview=drafts),
        )
        .options(
            load_only(HikeTranslation.locale_code, HikeTranslation.title, HikeTranslation.slug),
            _hikes_with_covers(),
        )
        .order_by(Hike.id)
    )
    rules = policies(db)
    zone_names = collection_zone_names(db)
    projected = []
    for row, snapshot, stay, en_title, en_label, label_text, en_name, name in rows:
        hike = row.hike
        text_locale = row.locale_code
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
                title=project_value(FIELDS["hike.title"], en_title, row.title, text_locale, rules)
                or "",
                geographic_label=project_value(
                    FIELDS["hike_geographic_label.geographic_label"],
                    en_label,
                    label_text,
                    text_locale,
                    rules,
                ),
                confirmed_stay=stay,
                zone_names=zone_names,
                country_codes=country_codes,
                location_name=project_value(FIELDS["location.name"], en_name, name, locale, rules)
                if hike.location_id
                else None,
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
    zone_names: frozenset[str],
    country_codes: list[str],
    location_name: str | None,
) -> CollectionHikeRead:
    hike = row.hike
    start, end = collection_period(hike)
    elapsed = collection_duration(start, end)
    kilometres = collection_distance(hike)
    overnight = collection_overnights(
        hike, start, end, confirmed_stay=confirmed_stay, zone_names=zone_names
    )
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


class HikeSectionPatch(TranslatedSectionPatch):
    confirm_route_replacement: bool = False
    confirm_calendar_reset: bool = False
    datasets: DatasetEdits | None = None
    automation: HikeAutomationEdits | None = None


@router.patch("/{hike_id}", response_model=HikeRead)
def patch_hike(
    hike_id: UUID, patch: HikeSectionPatch, request: Request, db: DatabaseSession
) -> HikeRead:
    with edit_hike(db, hike_id) as hike:
        datasets = (
            DatasetRequest(
                patch.datasets,
                fingerprint(patch, f"{hike_id}:actual-route-files", exclude_unset=True),
            )
            if patch.datasets is not None
            else None
        )
        changed = {change.path[0] for change in patch.changes}
        receipt = check_hike_patch(
            db,
            hike,
            changed,
            translation_changes=patch.translation_changes,
            datasets=datasets,
            automation=patch.automation,
        )
        if receipt is not None:
            result = get_hike(hike_id, request, db, True)
            result.dataset_outcomes = receipt.dataset_outcomes
            return result
        detail = get_hike(hike_id, request, db, True).model_dump(mode="json")
        values = patch.apply(
            editable_fields(DraftHikeWrite, detail),
            context={"published": hike.published, "status": hike.status.value},
        )
        saved = apply_hike_edits(
            db,
            hike,
            patch.validate_values(DraftHikeWrite, values),
            media_root=settings.media_root,
            changed=changed,
            confirmed=patch.protected_translation_removals,
            translation_changes=patch.translation_changes,
            confirm_replacement=patch.confirm_route_replacement,
            confirm_reset=patch.confirm_calendar_reset,
            datasets=datasets,
            automation=patch.automation.choices if patch.automation else None,
        )
        return _edit_response(db, hike, saved, request)


@router.put("/{hike_id}", response_model=HikeRead)
def replace_hike(
    hike_id: UUID,
    payload: HikeWrite,
    request: Request,
    db: DatabaseSession,
    confirm_route_replacement: bool = False,
    confirm_calendar_reset: bool = False,
) -> HikeRead:
    with edit_hike(db, hike_id) as hike:
        saved = apply_hike_edits(
            db,
            hike,
            payload,
            media_root=settings.media_root,
            confirm_replacement=confirm_route_replacement,
            confirm_reset=confirm_calendar_reset,
        )
        return _edit_response(db, hike, saved, request)


def _edit_response(db: Session, hike: Hike, saved: HikeEditResult, request: Request) -> HikeRead:
    result = _detail(db, hike, saved.english, request, admin=True)
    result.section_translations = [field_read(db, unit) for unit in saved.translations] or None
    result.final_mapshare_error = saved.final_mapshare_error
    result.dataset_outcomes = saved.dataset_outcomes
    return result


def _automation_response(db: Session, hike: Hike, request: Request) -> HikeRead:
    finalize_hike_edit(db, hike)
    english = hike_translation(db, hike.id, SOURCE_LOCALE)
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
    hike = lock_editor(db, hike_id, missing_message="Hike not found.")
    check_revision(hike, payload.expected)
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
    finally:
        preview.rollback()


@router.put("/{hike_id}/automation/{group}", response_model=HikeRead)
def set_hike_automation(
    hike_id: UUID, group: str, payload: WandChange, request: Request, db: DatabaseSession
) -> HikeRead:
    with edit_hike(db, hike_id, missing_message="Hike not found.") as hike:
        check_revision(hike, payload.expected)
        apply_hike_automation(db, hike, {group: payload}, datetime.now(UTC))
        return _automation_response(db, hike, request)


@router.post(
    "/{hike_id}/recalculate",
    dependencies=[Depends(require_admin_auth), Depends(require_local)],
    openapi_extra={"x-admin-only": True},
)
def recalculate(hike_id: UUID, expected: str, request: Request, db: DatabaseSession) -> HikeRead:
    with edit_hike(db, hike_id, missing_message="Hike not found.") as hike:
        check_revision(hike, expected)
        recalculate_hike(db, hike)
        return _automation_response(db, hike, request)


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


def _display_translation(
    db: Session, hike: Hike, locale: str, *, preview: bool = False
) -> HikeTranslation | None:
    if not preview and hike.published and not available_hike_locale(db, locale, hike):
        return None
    translation = hike_translation(db, hike.id, locale)
    if translation is None and not hike.published and locale != SOURCE_LOCALE:
        return hike_translation(db, hike.id, SOURCE_LOCALE)
    return translation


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
    hike: Hike, request: Request, translation: HikeLocalizedRead, location: LocationRead | None
) -> HikeSummaryRead:
    return HikeSummaryRead(
        duration_minutes=_duration_minutes(hike),
        time_zone=hike.time_zone,
        published=hike.published,
        id=hike.id,
        location=location,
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
        cover_sources=_cover_sources(hike, request, translation.locale),
        translation=translation,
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


def _localized_page(db: Session, rows: Sequence[HikeTranslation]) -> dict[UUID, HikeLocalizedRead]:
    if not rows:
        return {}
    targets = [row.hike_id for row in rows if row.locale_code != SOURCE_LOCALE]
    sources = (
        {
            row.hike_id: row
            for row in db.scalars(
                select(HikeTranslation).where(
                    HikeTranslation.hike_id.in_(targets),
                    HikeTranslation.locale_code == SOURCE_LOCALE,
                )
            )
        }
        if targets
        else {}
    )
    labels = {
        (label.label_id, label.locale_code): label
        for label in db.scalars(
            select(HikeGeographicLabelTranslation).where(
                HikeGeographicLabelTranslation.label_id.in_([row.hike_id for row in rows]),
                HikeGeographicLabelTranslation.locale_code.in_(
                    {SOURCE_LOCALE, *(r.locale_code for r in rows)}
                ),
            )
        )
    }
    rules = policies(db)
    return {
        row.hike_id: _localized_read(
            row,
            row.locale_code,
            row if row.locale_code == SOURCE_LOCALE else sources.get(row.hike_id),
            labels.get((row.hike_id, SOURCE_LOCALE)),
            labels.get((row.hike_id, row.locale_code)),
            rules,
        )
        for row in rows
    }


def _localized(
    db: Session, translation: HikeTranslation, locale: str | None = None
) -> HikeLocalizedRead:
    locale = locale or translation.locale_code
    source = (
        hike_translation(db, translation.hike_id, SOURCE_LOCALE)
        if locale != SOURCE_LOCALE
        else translation
    )
    return _localized_read(
        translation,
        locale,
        source,
        db.get(HikeGeographicLabelTranslation, (translation.hike_id, SOURCE_LOCALE)),
        db.get(HikeGeographicLabelTranslation, (translation.hike_id, locale)),
        policies(db),
    )


def _localized_read(
    translation: HikeTranslation,
    locale: str,
    source: HikeTranslation | None,
    english_label: HikeGeographicLabelTranslation | None,
    label: HikeGeographicLabelTranslation | None,
    rules: dict[str, str],
) -> HikeLocalizedRead:
    target = translation if translation.locale_code == locale else None
    text = project_row("hike", source, target, locale, rules)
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
