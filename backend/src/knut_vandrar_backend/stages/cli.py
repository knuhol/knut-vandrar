"""Reconstruct stage completions for a historical hike from a Garmin MapShare KML export."""

import argparse
from pathlib import Path
from uuid import UUID
from xml.etree.ElementTree import ParseError


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("hike_id", type=UUID)
    parser.add_argument("export", type=Path)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    from knut_vandrar_backend.database.revision import require_current_schema
    from knut_vandrar_backend.database.session import SessionLocal
    from knut_vandrar_backend.hikes.lifecycle import tracking_window
    from knut_vandrar_backend.models.enums import HikeStatus
    from knut_vandrar_backend.models.hike import Hike
    from knut_vandrar_backend.settings import settings
    from knut_vandrar_backend.stages.service import project_crossings, reconcile
    from knut_vandrar_backend.tracking.garmin import read_kml
    from knut_vandrar_backend.tracking.routes import compiled_route
    from knut_vandrar_backend.tracking.store import source_fixes

    if settings.deployment_environment not in {"local", "dev"}:
        parser.error("Historical reconstruction requires a development environment")

    try:
        fixes = read_kml(args.export)
    except (OSError, ValueError, ParseError) as exc:
        parser.error(f"Could not read the Garmin export ({type(exc).__name__})")

    with SessionLocal.begin() as db:
        require_current_schema(db.connection())
        hike = db.get(Hike, args.hike_id, with_for_update=not args.dry_run)
        if hike is None or hike.status not in (HikeStatus.COMPLETED, HikeStatus.ABORTED):
            parser.error("Select a completed or aborted hike")

        start, end = tracking_window(hike)
        fixes = [
            fix
            for fix in fixes
            if (start is None or fix.recorded_at >= start)
            and (end is None or fix.recorded_at <= end)
        ]
        if not any(fix.data["valid"] for fix in fixes):
            parser.error("The Garmin export has no valid fixes on the hike's dates")

        try:
            route = compiled_route(db, hike)
        except (OSError, ValueError) as exc:
            parser.error(str(exc))
        if not route.stages:
            parser.error("The hike has no staged route collection")

        count = len(project_crossings(route, fixes))
        if not args.dry_run:
            reconcile(db, hike, route, source_fixes(db, hike, "recorded"), fixes, "mapshare")

    if args.dry_run:
        action = "Would reconstruct"
    else:
        action = "Reconstructed"

    print(f"{action} {count} of {len(route.stages)} stage completions.")


if __name__ == "__main__":
    main()
