#!/usr/bin/env bash
set -Eeuo pipefail

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
export KV_OPERATION_ROOT="$root"
export PYTHONPATH="$root/backend/src"
for argument in "$@"; do
  case "$argument" in
    --ssh|--ssh=*)
      exec python3 "$root/scripts/config.py" run local operations -- python3 -m knut_vandrar_backend.media.cli "$@"
      ;;
  esac
done
exec python3 -m knut_vandrar_backend.media.cli "$@"
