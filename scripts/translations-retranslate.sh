#!/usr/bin/env bash
set -euo pipefail

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ $# -eq 0 || "${1:-}" == -h || "${1:-}" == --help ]]; then
  PYTHONPATH="$root/backend/src" exec python3 -m knut_vandrar_backend.translations.cli "$@"
fi
exec "$root/scripts/compose.sh" exec -T backend python -m knut_vandrar_backend.translations.cli "$@"
