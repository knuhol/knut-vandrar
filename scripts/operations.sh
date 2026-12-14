#!/usr/bin/env bash
set -Eeuo pipefail

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
# Help and argument discovery never need a database or credentials.
case "${1:-}" in
  db-dump|db-restore|media-export|media-import|media-sync|media-cleanup|media-backfill-gallery) ;;
  *) exec env PYTHONPATH="$root/backend/src" python3 -m knut_vandrar_backend.media.cli "$@" ;;
esac
for argument in "$@"; do
  case "$argument" in
    -h|--help) exec env PYTHONPATH="$root/backend/src" python3 -m knut_vandrar_backend.media.cli "$@" ;;
  esac
done
exec python3 "$root/scripts/config.py" run local operations -- python3 -m knut_vandrar_backend.media.cli "$@"
