"""Exact elapsed time and local overnight cutoffs on the supported databases."""

from datetime import datetime
from functools import cache
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError, available_timezones

from sqlalchemy import ARRAY, Boolean, String, any_, case, literal, text
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session
from sqlalchemy.sql.compiler import SQLCompiler
from sqlalchemy.sql.elements import ColumnElement, SQLColumnExpression
from sqlalchemy.sql.functions import FunctionElement

from knut_vandrar_backend.hikes.lifecycle import instant
from knut_vandrar_backend.overnights.detect import POLICY, next_confirmation_boundary


def crosses_confirmation(start: datetime, end: datetime, zone: str | None) -> bool | None:
    if zone is None:
        return None
    try:
        local_zone = ZoneInfo(zone)
    except (ZoneInfoNotFoundError, ValueError):
        return None
    return next_confirmation_boundary(start, local_zone)[1] <= end


def sqlite_elapsed_seconds(start: str | None, end: str | None) -> float | None:
    if start is None or end is None:
        return None
    return (
        instant(datetime.fromisoformat(end)) - instant(datetime.fromisoformat(start))
    ).total_seconds()


def sqlite_crosses_confirmation(
    start: str | None, end: str | None, zone: str | None
) -> bool | None:
    if start is None or end is None:
        return None
    return crosses_confirmation(
        instant(datetime.fromisoformat(start)), instant(datetime.fromisoformat(end)), zone
    )


@cache
def _iana_names() -> frozenset[str]:
    """The application tzdata shipped with this process, shared by every catalogue read."""
    return frozenset(available_timezones())


def _shared_zone_names(db: Session) -> list[str]:
    # Each pooled connection uses the timezone files of its own PostgreSQL server.
    # Read that server's available filenames once, including after a reconnect.
    connection = db.connection()
    native_names = connection.info.get("collection_tzfile_names")
    if native_names is None:
        native_names = frozenset(
            connection.scalars(text("SELECT name FROM pg_catalog.pg_timezone_names"))
        )
        connection.info["collection_tzfile_names"] = native_names
    return sorted(_iana_names().intersection(native_names))


def postgres_crosses_confirmation(
    db: Session,
    start: ColumnElement[datetime],
    end: ColumnElement[datetime],
    zone: SQLColumnExpression[str | None],
) -> ColumnElement[bool]:
    known = zone == any_(literal(_shared_zone_names(db), type_=ARRAY(String)))
    # A bare CET (among other valid IANA links) resolves to a fixed PostgreSQL
    # abbreviation. The leading colon tells its timezone loader to open the named
    # tzfile, preserving both seasonal transitions and historical local offsets.
    return case((known, CrossesConfirmation(start, end, ":" + zone)))


class CrossesConfirmation(FunctionElement[bool]):
    type = Boolean()
    inherit_cache = True


@compiles(CrossesConfirmation, "sqlite")
def _sqlite_boundary(element: CrossesConfirmation, compiler: SQLCompiler, **kwargs: Any) -> str:
    return f"crosses_confirmation({compiler.process(element.clauses, **kwargs)})"


@compiles(CrossesConfirmation, "postgresql")
def _postgres_boundary(element: CrossesConfirmation, compiler: SQLCompiler, **kwargs: Any) -> str:
    start, end, zone = [compiler.process(arg, **kwargs) for arg in element.clauses]
    # PostgreSQL picks the later offset when a wall time repeats. The detector
    # uses fold=0. Test the previous day's offset to select the earlier occurrence.
    # An unrecognized stored zone produces NULL and cannot abort a whole page.
    return f"""(SELECT min(cutoff.at) FILTER (WHERE cutoff.at > bounds.start_at) <= {end}
        FROM (VALUES ({start}, {zone})) AS bounds(start_at, zone)
        CROSS JOIN (VALUES (0), (1)) AS day_offset(days)
        CROSS JOIN LATERAL (VALUES (
            ((bounds.start_at AT TIME ZONE bounds.zone)::date + day_offset.days)
            + make_time({POLICY.confirmation_hour}, 0, 0)
        )) AS night(wall_time)
        CROSS JOIN LATERAL (VALUES (
            night.wall_time AT TIME ZONE bounds.zone,
            ((night.wall_time - interval '24 hours') AT TIME ZONE bounds.zone) + interval '24 hours'
        )) AS candidate(standard, previous_offset)
        CROSS JOIN LATERAL (VALUES (
            CASE WHEN candidate.previous_offset < candidate.standard
                  AND candidate.previous_offset AT TIME ZONE bounds.zone = night.wall_time
                 THEN candidate.previous_offset ELSE candidate.standard END
        )) AS cutoff(at))"""
