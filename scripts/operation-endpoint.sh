#!/usr/bin/env bash
set -Eeuo pipefail

# An inline invocation starts in the deployed checkout selected by the SSH client.
root="$PWD"
if [[ -n "${BASH_SOURCE[0]:-}" ]]; then
  root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
  cd "$root"
fi
environment="$1"
service="$2"
shift 2
# The transport builder alone consumes the workstation checkout parent.
unset MEDIA_REMOTE_CHECKOUTS_DIR
case "$environment" in
  local) compose=("$root/scripts/compose.sh") ;;
  dev|prod)
    source scripts/vps-compose.sh
    select_vps_compose "$environment"
    ;;
  *) printf 'Invalid deployment environment.\n' >&2; exit 2 ;;
esac
case "$service" in
  backend|restore-backend)
    action="$1"
    shift
    backend_runner=(exec -T)
    if [[ "$service" == restore-backend ]]; then
      case "$environment" in
        dev|prod) ;;
        *) printf 'Standalone backend restores require a VPS destination.\n' >&2; exit 2 ;;
      esac
      case "$action" in
        maintenance-lock|active-services|stop-services|start-services)
          if [[ "$environment" != dev ]]; then
            printf 'Automatic restore maintenance is limited to DEV.\n' >&2
            exit 2
          fi
          case "$action" in
            maintenance-lock)
              # Keep this session open until the caller closes stdin.
              exec "${compose[@]}" exec -T postgres sh -c '
                export PGUSER="$POSTGRES_USER" PGPASSWORD="$POSTGRES_PASSWORD"
                exec psql -X -qAt -v ON_ERROR_STOP=1 --dbname=postgres \
                  --command="SELECT pg_try_advisory_lock(hashtextextended('\''knut-vandrar dev restore maintenance'\'', 0));" \
                  --file=-
              '
              ;;
            active-services)
              exec "${compose[@]}" ps --format '{{.Service}}' backend translation-worker
              ;;
          esac
          if [[ $# == 0 ]]; then exit 2; fi
          for name in "$@"; do
            case "$name" in backend|translation-worker) ;; *) exit 2 ;; esac
          done
          if [[ "$action" == stop-services ]]; then
            exec "${compose[@]}" stop "$@"
          fi
          exec "${compose[@]}" start --wait --wait-timeout 60 "$@"
          ;;
        check-maintenance)
          active="$("${compose[@]}" ps --quiet backend translation-worker)"
          if [[ -n "$active" ]]; then
            printf 'Stop the destination backend and translation worker before restoring. Keep PostgreSQL running.\n' >&2
            exit 1
          fi
          exit 0
          ;;
        identity|restore-schema|probe|cutover|restore-reconcile) ;;
        *) printf 'Unsupported standalone restore operation.\n' >&2; exit 2 ;;
      esac
      backend_runner=(run --rm --no-deps --pull never --label traefik.enable=false -T)
    fi
    revision="$(git rev-parse HEAD)"
    if [[ -n "$(git status --porcelain -- backend)" ]]; then revision="$revision-dirty"; fi
    exec "${compose[@]}" "${backend_runner[@]}" backend python -m knut_vandrar_backend.media.endpoint "$action" "$revision" "$@"
    ;;
  postgres)
    case "$1" in pg_dump|pg_restore|createdb|dropdb) ;; *) exit 2 ;; esac
    exec "${compose[@]}" exec -T postgres sh -c '
      export PGUSER="$POSTGRES_USER" PGPASSWORD="$POSTGRES_PASSWORD"
      exec "$@"
    ' operation-postgres "$@"
    ;;
  sanitize-restore)
    if [[ $# != 2 || ! "$1" =~ ^kv_restore_[0-9a-f]{24}$ || ! "$2" =~ ^[a-zA-Z0-9_]{1,32}$ ]]; then
      printf 'Invalid staging database or schema for restore cleanup.\n' >&2
      exit 2
    fi
    exec "${compose[@]}" exec -T postgres sh -c '
      export PGUSER="$POSTGRES_USER" PGPASSWORD="$POSTGRES_PASSWORD"
      exec psql -X -v ON_ERROR_STOP=1 --dbname="$1" \
        --command="SET kv.preview_schema TO '\''$2'\''" --file=-
    ' operation-sanitize "$@"
    ;;
  *) exit 2 ;;
esac
