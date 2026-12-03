"""Explicit, model-scoped translation submission from the command line."""

import argparse

from knut_vandrar_backend.database.session import SessionLocal
from knut_vandrar_backend.translations.field_queue import enqueue_model


def main() -> int:
    parser = argparse.ArgumentParser(description="Submit eligible fields to a specific paid model.")
    parser.add_argument("--model", required=True)
    parser.add_argument("--confirm-paid", action="store_true", required=True)
    args = parser.parse_args()
    with SessionLocal.begin() as db:
        queued, skipped = enqueue_model(db, args.model)
    print(f"Queued {queued} field translation job(s), skipped {skipped}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
