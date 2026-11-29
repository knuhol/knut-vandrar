"""Reconstruct stage completions for a historical hike from a Garmin MapShare KML export."""

import argparse
from pathlib import Path
from uuid import UUID
from xml.etree.ElementTree import ParseError
from zoneinfo import ZoneInfo

from knut_vandrar_backend.database.session import SessionLocal
from knut_vandrar_backend.models.enums import HikeStatus
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.stages.service import project_crossings, reconcile
from knut_vandrar_backend.tracking.garmin import read_kml, utc
from knut_vandrar_backend.tracking.routes import compiled_route


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("hike_id", type=UUID)
    parser.add_argument("export", type=Path)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    if settings.deployment_environment not in {"local", "dev"}:
        parser.error("Historical reconstruction requires a development environment")
    try:
        fixes = read_kml(args.export)
    except (OSError, ValueError, ParseError) as exc:
        parser.error(f"Could not read the Garmin export ({type(exc).__name__})")

    with SessionLocal.begin() as db:
        hike = db.get(Hike, args.hike_id, with_for_update=not args.dry_run)
        if hike is None or hike.status not in (HikeStatus.COMPLETED, HikeStatus.ABORTED):
            parser.error("Select a completed or aborted hike")
        # The recorded hike times can be rounded relative to the export.
        # Keep all fixes on the hike's local dates, including start and finish.
        zone = ZoneInfo(hike.time_zone)
        start = hike.actual_start_at or hike.planned_start_at
        end = hike.actual_end_at
        first_day = utc(start).astimezone(zone).date() if start else None
        last_day = utc(end).astimezone(zone).date() if end else None
        fixes = [
            fix
            for fix in fixes
            if (first_day is None or fix.recorded_at.astimezone(zone).date() >= first_day)
            and (last_day is None or fix.recorded_at.astimezone(zone).date() <= last_day)
        ]
        if not any(fix.data["valid"] for fix in fixes):
            parser.error("The Garmin export has no valid fixes on the hike's dates")
        try:
            route = compiled_route(db, hike)
        except (OSError, ValueError) as exc:
            parser.error(str(exc))
        if not route.stages:
            parser.error("The hike has no staged route collection")
        count = (
            len(project_crossings(route, fixes))
            if args.dry_run
            else reconcile(db, hike, route, fixes)
        )
    action = "Would reconstruct" if args.dry_run else "Reconstructed"
    print(f"{action} {count} of {len(route.stages)} stage completions.")


if __name__ == "__main__":
    main()
