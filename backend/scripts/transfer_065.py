"""Inspect a frozen 065 restore, then stage or verify one offline Beta generation."""

import argparse
import json
import os
import re
import sys
from contextlib import ExitStack
from pathlib import Path
from uuid import UUID

from sqlalchemy import URL, create_engine
from sqlalchemy.pool import NullPool

from knut_vandrar_backend.media.manifest import unique_object
from scripts.preservation.capture import Inputs, Plan, database_digest, identity, row_inventory
from scripts.preservation.conversion import convert, lookup_profile, prepare
from scripts.preservation.rows import source_snapshot


def endpoint(socket: Path, port: int, user: str, database: str) -> URL:
    """The CLI has no network mode, service lookup, connection strings or password flags."""
    if (
        not socket.is_absolute()
        or socket.resolve(strict=True) != socket
        or not socket.is_dir()
        or socket.stat().st_uid != os.getuid()
        or socket.stat().st_mode & 0o077
        or "," in str(socket)
        or not 1 <= port <= 65535
        or not re.fullmatch(r"[a-zA-Z0-9_-]+", database)
        or any(
            name in os.environ
            for name in (
                "PGHOSTADDR",
                "PGHOST",
                "PGSERVICE",
                "PGSERVICEFILE",
                "PGOPTIONS",
                "PGPORT",
                "PGUSER",
                "PGDATABASE",
                "PGPASSWORD",
                "PGPASSFILE",
            )
        )
    ):
        raise ValueError("Require one private local socket and a clean libpq environment")
    return URL.create(
        "postgresql+psycopg2",
        username=user,
        port=port,
        database=database,
        query={"host": str(socket)},
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "action", choices=("fingerprint", "prepare", "convert", "verify", "profile")
    )
    parser.add_argument(
        "inputs",
        type=Path,
        help="restored database name for fingerprint, review.json for profile, otherwise owner-only inputs JSON",
    )
    parser.add_argument("--socket", type=Path, required=True)
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--user", required=True)
    parser.add_argument("--review", help="independently accepted SHA-256 from prepare")
    parser.add_argument("--profile-id", type=UUID)
    parser.add_argument(
        "--restored-db", help="fresh private Alpha restore used for profile retrieval"
    )
    parser.add_argument("--archive", type=Path, help="retained Alpha dump for profile retrieval")
    args = parser.parse_args()
    if (args.action in {"fingerprint", "prepare"}) != (args.review is None):
        parser.error("Provide --review only for convert, verify or profile")
    for option in (args.profile_id, args.archive, args.restored_db):
        if (args.action == "profile") != (option is not None):
            parser.error(
                "Profile requires a review record, --profile-id, --archive and --restored-db"
            )
    try:
        path: Path = args.inputs
        if args.action == "fingerprint":
            name = str(path)
            url = endpoint(args.socket, args.port, args.user, name)
            with source_snapshot(
                create_engine(url, hide_parameters=True, poolclass=NullPool)
            ) as db:
                identity(db, name)
                print("Frozen rows SHA-256", database_digest(db, row_inventory(db)))
            return 0
        if (
            not path.is_file()
            or path.is_symlink()
            or path.stat().st_uid != os.getuid()
            or path.stat().st_mode & 0o077
        ):
            raise ValueError("Expected private input file")
        if args.action == "profile":
            url = endpoint(args.socket, args.port, args.user, args.restored_db)
            with source_snapshot(
                create_engine(url, hide_parameters=True, poolclass=NullPool)
            ) as db:
                identity(db, args.restored_db)
                lookup_profile(db, args.archive, path.read_bytes(), args.review, args.profile_id)
            print("Archived profile and ordered glossary verified.")
            return 0
        inputs = Inputs.model_validate(
            json.loads(path.read_bytes(), object_pairs_hook=unique_object)
        )
        with ExitStack() as stack:
            engines = []
            for name in (inputs.source, inputs.target):
                url = endpoint(args.socket, args.port, args.user, name)
                engine = create_engine(url, hide_parameters=True, poolclass=NullPool)
                stack.callback(engine.dispose)
                engines.append(engine)
            plan = Plan(engines[0], engines[1], inputs, args.review or "")
            if args.action == "prepare":
                print("Private review record SHA-256", prepare(plan))
            else:
                convert(plan, verify_only=args.action == "verify")
                print("Offline pair verified. No active stores were switched.")
    except Exception:
        # Even a native connection error can contain private paths, credentials or row values.
        print(
            "Offline transfer stopped. Retain both generations and inspect the private record.",
            file=sys.stderr,
        )
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
