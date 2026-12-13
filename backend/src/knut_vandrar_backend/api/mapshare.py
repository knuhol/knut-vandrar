"""Authenticated configuration and operational controls for Garmin MapShare."""

from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field
from sqlalchemy import func, literal, or_, select
from sqlalchemy.dialects.postgresql import insert

from knut_vandrar_backend.api.auth import require_admin_auth
from knut_vandrar_backend.api.editing import SectionPatch
from knut_vandrar_backend.api.hikes import DatabaseSession
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike, HikeTranslation
from knut_vandrar_backend.models.tracking import (
    DEFAULT_TRACKING_INTERVAL_MINUTES,
    GarminPoint,
    GarminSettings,
    GarminSync,
    HikeReplay,
)
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking.connection import (
    MapShareConnection,
    connection_revision,
    poll_target,
    remember_verification,
    require_connection,
    require_field_test,
    saved_verification,
    verify_connection,
)
from knut_vandrar_backend.tracking.credentials import GarminCredentialError
from knut_vandrar_backend.tracking.diagnostics import (
    PollDiagnostics,
    PollingHealth,
    describe_poll,
    poll_error_detail,
)
from knut_vandrar_backend.tracking.discovery import lock_tracking, reset_discovery
from knut_vandrar_backend.tracking.garmin import utc
from knut_vandrar_backend.tracking.replay import active_replay_id
from knut_vandrar_backend.tracking.worker import ongoing_hikes
from knut_vandrar_backend.translations.core import SOURCE_LOCALE


def prevent_credential_caching(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(
    prefix="/api/settings/mapshare",
    tags=["tracking"],
    dependencies=[Depends(require_admin_auth), Depends(prevent_credential_caching)],
)


class MapShareSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    password: str = Field(max_length=256, repr=False)
    tracking_interval_minutes: int = Field(
        default=DEFAULT_TRACKING_INTERVAL_MINUTES, strict=True, gt=0, le=2_147_483_647
    )


class MapShareConfigurationRead(MapShareSettings):
    configuration_revision: str


def read_settings(config: GarminSettings | None) -> MapShareSettings:
    if config is None:
        return MapShareSettings(password="")
    return MapShareSettings(
        password=config.password,
        tracking_interval_minutes=config.tracking_interval_minutes,
    )


@router.get("", openapi_extra={"x-admin-only": True})
def get_mapshare_settings(db: DatabaseSession) -> MapShareConfigurationRead:
    configuration = read_settings(db.get(GarminSettings, 1))
    return MapShareConfigurationRead(
        **configuration.model_dump(),
        configuration_revision=connection_revision(configuration.password),
    )


def lock_settings(db: DatabaseSession) -> GarminSettings:
    lock_tracking(db)
    db.execute(insert(GarminSettings).values(id=1).on_conflict_do_nothing())
    config = db.get(GarminSettings, 1, with_for_update=True)
    assert config is not None
    return config


@router.patch("")
def patch_mapshare_settings(patch: SectionPatch, db: DatabaseSession) -> MapShareSettings:
    config = lock_settings(db)
    current = read_settings(config).model_dump()
    return save_settings(
        patch.validate_values(MapShareSettings, patch.apply(current, private_fields=("password",))),
        config,
        db,
    )


@router.put("")
def put_mapshare_settings(body: MapShareSettings, db: DatabaseSession) -> MapShareSettings:
    return save_settings(body, lock_settings(db), db)


def save_settings(
    body: MapShareSettings, config: GarminSettings, db: DatabaseSession
) -> MapShareSettings:
    if config.password != body.password:
        if active_replay_id(db):
            raise HTTPException(
                409, "Finish the operational replay before changing the MapShare password."
            )
        hikes = ongoing_hikes(db)
        verification = require_connection(body.password) if hikes or config.armed_at else None
        try:
            config.password = body.password
        except GarminCredentialError as exc:
            raise HTTPException(503, str(exc)) from None
        config.verification = None
        if verification:
            remember_verification(config, verification)
            config.discovery_next_poll = None
            if hikes and (sync := db.get(GarminSync, hikes[0].id)):
                sync.retry_after = None
    if (
        "tracking_interval_minutes" in body.model_fields_set
        and config.tracking_interval_minutes != body.tracking_interval_minutes
    ):
        config.tracking_interval_minutes = body.tracking_interval_minutes
        if config.verification:
            config.verification = {**config.verification, "field_test": None}
    saved = read_settings(config)
    db.commit()
    return saved


class ConnectionTestRequest(BaseModel):
    configuration_revision: str


@router.post("/connection-test")
def test_connection(
    db: DatabaseSession,
    body: ConnectionTestRequest | None = None,
    configuration_revision: str | None = None,
) -> MapShareConnection:
    config = lock_settings(db)
    if active_replay_id(db):
        raise HTTPException(409, "MapShare testing is unavailable during an operational replay.")
    check_revision(config.password, body.configuration_revision if body else configuration_revision)
    result = verify_connection(config.password)
    remember_verification(config, result, field_test=True)
    db.commit()
    return result


class DiscoveryState(BaseModel):
    ongoing: bool
    armed_at: datetime | None
    can_arm: bool


class DiscoverySetting(BaseModel):
    armed: bool
    expected_armed_at: AwareDatetime | None = None
    configuration_revision: str | None = None


def configured(config: GarminSettings | None) -> bool:
    return bool(config and config.password.strip() and settings.garmin_feed_url)


def discovery_state(config: GarminSettings | None, ongoing: bool) -> DiscoveryState:
    return DiscoveryState(
        ongoing=ongoing,
        armed_at=utc(config.armed_at) if config and config.armed_at else None,
        can_arm=configured(config) and not ongoing,
    )


def check_revision(password: str, expected: str | None) -> None:
    if expected is not None and expected != connection_revision(password):
        raise HTTPException(
            409, "The saved MapShare configuration changed. Review it and try again."
        )


@router.get("/discovery", openapi_extra={"x-admin-only": True})
def get_discovery(db: DatabaseSession) -> DiscoveryState:
    return discovery_state(db.get(GarminSettings, 1), bool(ongoing_hikes(db)))


@router.put("/discovery")
def set_discovery(body: DiscoverySetting, db: DatabaseSession) -> DiscoveryState:
    return change_discovery(body, db)


def change_discovery(
    body: DiscoverySetting, db: DatabaseSession, *, field: bool = False
) -> DiscoveryState:
    lock_tracking(db)
    config = db.get(GarminSettings, 1, with_for_update=True)
    state = discovery_state(config, bool(ongoing_hikes(db)))
    if "expected_armed_at" in body.model_fields_set and body.expected_armed_at != state.armed_at:
        raise HTTPException(409, "Discovery state changed. Review the current state and try again.")
    if body.armed:
        password = config.password if config else ""
        if state.ongoing:
            raise HTTPException(409, "Finish the ongoing hike before arming discovery.")
        if field:
            require_field_test(config, body.configuration_revision)
        else:
            check_revision(password, body.configuration_revision)
        result = require_connection(password)
        if field:
            require_field_test(config)
        assert config is not None
        remember_verification(config, result)
    if config and body.armed != bool(state.armed_at):
        reset_discovery(config, datetime.now(UTC) if body.armed else None)
        if body.armed:
            config.poll_target = None
    current = discovery_state(config, state.ongoing)
    db.commit()
    return current


class PollingHike(BaseModel):
    id: UUID
    name: str | None


class MapShareOperations(BaseModel):
    tracking_interval_minutes: int
    configuration_revision: str
    mapshare_url: str | None
    polling_interval_seconds: int
    discovery: DiscoveryState
    ongoing_hike: PollingHike | None
    polling_expected: bool
    polling: PollDiagnostics
    polling_health: PollingHealth
    poll_error: str | None
    last_poll_attempt: datetime | None
    last_successful_poll: datetime | None
    last_tracking_point: datetime | None
    verification: MapShareConnection | None


@router.get("/operations", openapi_extra={"x-admin-only": True})
def get_operations(db: DatabaseSession) -> MapShareOperations:
    operations, _ = read_operations(db)
    if operations.polling.mode == "replay":
        # Field uses this point on the simulated clock. It is never a live reading.
        operations.last_tracking_point = None
    return operations


def read_operations(db: DatabaseSession) -> tuple[MapShareOperations, GarminSettings | None]:
    # Read the trigger and its diagnostics in one snapshot, including during discovery handoff.
    singleton = select(literal(1).label("id")).subquery()
    valid_fixes = (
        select(GarminPoint.recorded_at)
        .where(
            GarminPoint.hike_id == Hike.id,
            GarminPoint.source == "live",
            GarminPoint.data["valid"].as_boolean().is_(True),
            or_(
                func.coalesce(Hike.tracking_start_at, Hike.planned_start_at).is_(None),
                GarminPoint.recorded_at
                >= func.coalesce(Hike.tracking_start_at, Hike.planned_start_at),
            ),
            or_(Hike.tracking_end_at.is_(None), GarminPoint.recorded_at <= Hike.tracking_end_at),
        )
        .correlate(Hike, GarminSync)
    )
    last_fix = valid_fixes.order_by(GarminPoint.recorded_at.desc()).limit(1).scalar_subquery()
    # Overlapping windows can return only duplicates, or a new fix older than the latest.
    received = valid_fixes.where(GarminPoint.retrieved_at >= GarminSync.succeeded_at).exists()
    rows = db.execute(
        select(
            GarminSettings,
            Hike.id,
            HikeTranslation.title,
            GarminSync,
            last_fix,
            received,
            HikeReplay.hike_id,
        )
        .select_from(singleton)
        .outerjoin(GarminSettings, GarminSettings.id == singleton.c.id)
        .outerjoin(Hike, Hike.status == HikeStatus.ONGOING)
        .outerjoin(
            HikeTranslation,
            (HikeTranslation.hike_id == Hike.id) & (HikeTranslation.locale_code == SOURCE_LOCALE),
        )
        .outerjoin(GarminSync, GarminSync.hike_id == Hike.id)
        .outerjoin(HikeReplay, HikeReplay.hike_id == Hike.id)
        .limit(2)
    ).all()
    if len(rows) != 1:
        raise HTTPException(
            409,
            "More than one hike is ongoing. Resolve the lifecycle conflict in standard administration.",
        )
    config, hike_id, title, sync, point, has_new_fix, replay = rows[0]
    discovery = discovery_state(config, hike_id is not None)
    trigger = str(hike_id) if hike_id else "discovery" if discovery.armed_at else None
    password = config.password if config else ""
    revision = connection_revision(password)
    current = (
        config
        if replay is None
        and trigger
        and config
        and config.poll_target == poll_target(password, trigger)
        else None
    )
    attempted = current.poll_attempted_at if current else None
    succeeded = current.poll_succeeded_at if current else None
    error = poll_error_detail(current.poll_error) if current else None
    scheduled = config.discovery_next_poll if config and discovery.armed_at else None
    cursor = config.discovery_cursor if config and discovery.armed_at else None
    polling = describe_poll(
        ongoing=hike_id is not None,
        replay=replay is not None,
        armed_at=discovery.armed_at,
        available=configured(config),
        attempted=attempted,
        succeeded=succeeded,
        error=error,
        received=has_new_fix,
        covered=sync.covered_until if sync else cursor,
        scheduled=sync.retry_after if sync else scheduled,
        interval=settings.garmin_poll_seconds,
        now=datetime.now(UTC),
    )
    # The idle control room shows fixed historical timestamps, never a live health claim.
    if not trigger and config:
        attempted = config.poll_attempted_at
        succeeded = config.poll_succeeded_at
    operations = MapShareOperations(
        tracking_interval_minutes=(
            config.tracking_interval_minutes if config else DEFAULT_TRACKING_INTERVAL_MINUTES
        ),
        configuration_revision=revision,
        mapshare_url=settings.garmin_mapshare_url,
        polling_interval_seconds=polling.interval_seconds,
        discovery=discovery,
        ongoing_hike=PollingHike(id=hike_id, name=title) if hike_id else None,
        polling_expected=bool(trigger) and replay is None,
        polling=polling,
        polling_health=polling.health,
        poll_error=error,
        last_poll_attempt=utc(attempted) if attempted else None,
        last_successful_poll=utc(succeeded) if succeeded else None,
        last_tracking_point=utc(point) if point else None,
        verification=saved_verification(config, revision),
    )
    return operations, config
