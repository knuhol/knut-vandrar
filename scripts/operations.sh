#!/usr/bin/env bash
set -Eeuo pipefail

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
# Only this path is needed on the invoking machine. Credentials remain at the endpoint.
if [[ -z "${MEDIA_REMOTE_CHECKOUTS_DIR:-}" && -r "$root/.env" ]]; then
  MEDIA_REMOTE_CHECKOUTS_DIR="$(source "$root/.env"; printf '%s' "${MEDIA_REMOTE_CHECKOUTS_DIR:-}")"
  export MEDIA_REMOTE_CHECKOUTS_DIR
fi
export KV_OPERATION_ROOT="$root"
export PYTHONPATH="$root/backend/src${PYTHONPATH:+:$PYTHONPATH}"
exec python3 -m knut_vandrar_backend.media.cli "$@"
