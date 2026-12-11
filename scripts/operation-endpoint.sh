#!/usr/bin/env bash
set -Eeuo pipefail

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
environment="$1"
service="$2"
shift 2
export NODE_VERSION="$(<.nvmrc)"
export PYTHON_VERSION="$(<.python-version)"

compose=(docker compose)
case "$environment" in
  local)
    config=.env
    compose=("$root/scripts/compose.sh")
    ;;
  dev|prod)
    if [[ "$environment" == dev ]]; then name=development; else name=production; fi
    config="${DEPLOY_CONFIG_DIR:-/etc/knut-vandrar}/$name.env"
    if [[ ! -r "$config" ]]; then config=".env.vps.$name"; fi
    compose+=(--project-name "knut-vandrar-$environment" -f docker-compose.vps.yml -f "docker-compose.vps.$environment.yml")
    export NEXT_PUBLIC_SOURCE_REVISION="$(git rev-parse HEAD)"
    ;;
  *) printf 'Invalid deployment environment.\n' >&2; exit 2 ;;
esac
[[ -r "$config" ]] || { printf 'Missing configuration for %s.\n' "$environment" >&2; exit 1; }
if [[ "$environment" != local ]]; then compose+=(--env-file "$config"); fi
case "$service" in
  backend)
    revision="$(git rev-parse HEAD)"
    if [[ -n "$(git status --porcelain -- backend)" ]]; then revision="$revision-dirty"; fi
    action="$1"
    shift
    exec "${compose[@]}" exec -T backend python -m knut_vandrar_backend.media.endpoint "$action" "$revision" "$@"
    ;;
  postgres)
    # This file is maintained by the operator. Credentials stay in the container environment.
    source "$config"
    port="${POSTGRES_INTERNAL_PORT:?Set the PostgreSQL internal port}"
    [[ "$port" =~ ^[0-9]+$ ]] || { printf 'Invalid PostgreSQL internal port.\n' >&2; exit 2; }
    case "$1" in pg_dump|pg_restore|createdb|dropdb) ;; *) exit 2 ;; esac
    exec "${compose[@]}" exec -T -e PGPORT="$port" postgres sh -c '
      export PGUSER="$POSTGRES_USER" PGPASSWORD="$POSTGRES_PASSWORD"
      exec "$@"
    ' operation-postgres "$@"
    ;;
  *) exit 2 ;;
esac
