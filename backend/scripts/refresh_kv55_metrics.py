"""Refresh V58 candidates after evidence and media have been restored."""

import argparse
from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import select

from knut_vandrar_backend.database.session import SessionLocal
from knut_vandrar_backend.hikes.metrics import refresh_hike_metrics
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.tracking.discovery import lock_tracking


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--hike", type=UUID, help="Limit verification to one hike UUID.")
    parser.add_argument("--apply", action="store_true", help="Persist the verified metric changes.")
    args = parser.parse_args()
    with SessionLocal() as db:
        lock_tracking(db)
        candidates = select(Hike.id).order_by(Hike.id)
        if args.hike:
            candidates = candidates.where(Hike.id == args.hike)
        ids = db.scalars(candidates).all()
        if args.hike and not ids:
            parser.error("The selected hike does not exist.")
        changed = 0
        now = datetime.now(UTC)
        for hike_id in ids:
            hike = db.get_one(Hike, hike_id, with_for_update=True)
            before = (hike.distance_km, hike.ascent_m, hike.automation)
            try:
                refresh_hike_metrics(db, hike, now)
            except (OSError, ValueError) as error:
                raise RuntimeError(f"Unable to refresh hike {hike_id}: {error}") from error
            changed += before != (hike.distance_km, hike.ascent_m, hike.automation)
            db.flush()
        if args.apply:
            db.commit()
        else:
            db.rollback()
        print(
            f"{'Applied' if args.apply else 'Rehearsed'} metric refresh for {len(ids)} hikes. "
            f"{changed} had revised values or candidates."
        )


if __name__ == "__main__":
    main()
