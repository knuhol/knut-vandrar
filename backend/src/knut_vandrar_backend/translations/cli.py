"""Explicit, model-scoped translation submission from the command line."""

import argparse

from knut_vandrar_backend.database.session import SessionLocal
from knut_vandrar_backend.translations.field_queue import WorkloadExpanded, enqueue_model
from knut_vandrar_backend.translations.model_catalog import ModelCapabilityError


def main() -> int:
    parser = argparse.ArgumentParser(description="Submit eligible fields to a specific paid model.")
    parser.add_argument("--model", required=True)
    parser.add_argument("--confirm-paid", action="store_true", required=True)
    parser.add_argument("--authorized-count", type=int, required=True)
    args = parser.parse_args()
    if args.authorized_count < 1:
        parser.error("--authorized-count must be positive")
    try:
        with SessionLocal.begin() as db:
            queued, skipped = enqueue_model(db, args.model, args.authorized_count)
    except (WorkloadExpanded, ModelCapabilityError) as exc:
        parser.error(str(exc))
    print(f"Queued {queued} field translation job(s), skipped {skipped}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
