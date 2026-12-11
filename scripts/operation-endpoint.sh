#!/usr/bin/env bash
set -Eeuo pipefail

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
environment="$1"
service="$2"
shift 2
# The transport builder alone consumes the workstation checkout parent.
unset MEDIA_REMOTE_CHECKOUTS_DIR
case "$environment" in
  local) compose=("$root/scripts/compose.sh") ;;
  dev|prod)
    if [[ "$environment" == dev ]]; then name=development; else name=production; fi
    compose=(python3 "$root/scripts/config.py" run "$name" compose -- docker compose --project-name "knut-vandrar-$environment" -f docker-compose.vps.yml -f "docker-compose.vps.$environment.yml")
    ;;
  *) printf 'Invalid deployment environment.\n' >&2; exit 2 ;;
esac
case "$service" in
  backend)
    revision="$(git rev-parse HEAD)"
    if [[ -n "$(git status --porcelain -- backend)" ]]; then revision="$revision-dirty"; fi
    action="$1"
    shift
    exec "${compose[@]}" exec -T backend python -m knut_vandrar_backend.media.endpoint "$action" "$revision" "$@"
    ;;
  postgres)
    case "$1" in pg_dump|pg_restore|createdb|dropdb) ;; *) exit 2 ;; esac
    exec "${compose[@]}" exec -T postgres sh -c '
      export PGUSER="$POSTGRES_USER" PGPASSWORD="$POSTGRES_PASSWORD"
      exec "$@"
    ' operation-postgres "$@"
    ;;
  *) exit 2 ;;
esac
