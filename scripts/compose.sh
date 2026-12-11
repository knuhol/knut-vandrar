#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
export NODE_VERSION="$(<"$repo_root/.nvmrc")"
export PYTHON_VERSION="$(<"$repo_root/.python-version")"

cd "$repo_root"
# Global project/file overrides would check one binding and execute against another.
options=()
while [[ "${1:-}" == --profile ]]; do
  [[ $# -ge 2 ]] || { printf 'A Compose profile name is required.\n' >&2; exit 2; }
  options+=(--profile "$2")
  shift 2
done
[[ "${1:-}" != -* ]] || { printf 'Use the checkout-bound Compose project and files.\n' >&2; exit 2; }
case "${1:-}" in
  config|build|version) ;; # No persistent service is accessed.
  *) python3 scripts/local_storage.py check ;;
esac
exec docker compose -f docker-compose.yml -f docker-compose.override.yml "${options[@]+"${options[@]}"}" "$@"
