"""Reconstruct finalized hikes from Garmin MapShare KML exports."""

import argparse
from pathlib import Path
from uuid import UUID
from xml.etree.ElementTree import ParseError


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("hike_id", type=UUID)
    parser.add_argument("export", type=Path)
    args = parser.parse_args()

    from knut_vandrar_backend.database.revision import require_current_schema
    from knut_vandrar_backend.database.session import SessionLocal
    from knut_vandrar_backend.models.enums import HikeStatus
    from knut_vandrar_backend.models.hike import Hike
    from knut_vandrar_backend.overnights.service import reconcile
    from knut_vandrar_backend.settings import settings
    from knut_vandrar_backend.tracking.garmin import read_kml

    if settings.deployment_environment not in {"local", "dev"}:
        parser.error("Historical reconstruction requires a development environment")
    try:
        fixes = read_kml(args.export)
    except (OSError, ValueError, ParseError) as exc:
        parser.error(f"Could not read the Garmin export ({type(exc).__name__})")
    final_point = next((fix for fix in reversed(fixes) if fix.data["valid"]), None)
    if final_point is None:
        parser.error("The Garmin export contains no valid GPS fixes")

    with SessionLocal.begin() as db:
        require_current_schema(db.connection())
        hike = db.get(Hike, args.hike_id, with_for_update=True)
        if hike is None or hike.status not in (HikeStatus.COMPLETED, HikeStatus.ABORTED):
            parser.error("Select a completed or aborted hike")
        stays = reconcile(db, hike, fixes, final_point.recorded_at, live=False)
        num_nights = sum(stay.night_count for stay in stays)
    print(f"Reconstructed {num_nights} nights across {len(stays)} stays.")


if __name__ == "__main__":
    main()
