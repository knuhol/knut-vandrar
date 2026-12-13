"""Explicit, model-scoped translation submission from the command line."""

import argparse


def main() -> int:
    parser = argparse.ArgumentParser(description="Submit eligible fields to a specific paid model.")
    parser.add_argument("--model", required=True, help="exact configured provider model ID")
    parser.add_argument(
        "--confirm-paid", action="store_true", required=True, help="confirm paid provider work"
    )
    parser.add_argument(
        "--authorized-count",
        type=int,
        required=True,
        help="maximum number of fields authorized for this submission",
    )
    args = parser.parse_args()
    if args.authorized_count < 1:
        parser.error("--authorized-count must be positive")

    from knut_vandrar_backend.database.revision import require_current_schema
    from knut_vandrar_backend.database.session import SessionLocal
    from knut_vandrar_backend.translations.field_queue import WorkloadExpanded, enqueue_model
    from knut_vandrar_backend.translations.model_catalog import ModelCapabilityError

    try:
        with SessionLocal.begin() as db:
            require_current_schema(db.connection())
            queued, skipped = enqueue_model(db, args.model, args.authorized_count)
    except (WorkloadExpanded, ModelCapabilityError) as exc:
        parser.error(str(exc))
    print(f"Queued {queued} field translation job(s), skipped {skipped}.")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
