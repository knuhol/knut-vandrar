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

restore_notice() {
  printf 'KV_OPERATION_EVENT {"notice":"%s"}\n' "$1" >&2
}

restore_lock() {
  local lock_dir="${XDG_STATE_HOME:-$HOME/.local/state}/knut-vandrar"
  mkdir -p "$lock_dir"
  # Same lock and directory as scripts/deploy.sh. Hold it in this process through restart.
  exec 9>"$lock_dir/$environment.lock"
  if ! flock -n "$1" 9; then
    printf 'A %s deployment or restore is already running.\n' "$environment" >&2
    exit 1
  fi
}

check_maintenance() {
  local active
  active="$("${compose[@]}" ps --quiet backend translation-worker)" || return
  if [[ -n "$active" ]]; then
    printf 'Stop the destination backend and translation worker before switching. Keep PostgreSQL running.\n' >&2
    return 1
  fi
}

restore_backend() {
  "${compose[@]}" "${backend_runner[@]}" backend python -m knut_vandrar_backend.media.endpoint "$1" "$revision" "${@:2}"
}

start_restore_containers() {
  local id status deadline
  for id in "$@"; do
    docker start "$id" >/dev/null || return
    deadline=$((SECONDS + 60))
    while ((SECONDS < deadline)); do
      status="$(docker inspect --format '{{.State.Status}}{{if .State.Health}} {{.State.Health.Status}}{{end}}' "$id")" || return
      case "$status" in
        running|'running healthy') break ;;
        running\ *) sleep 1 ;;
        *) printf 'A DEV container failed to remain running after restore.\n' >&2; return 1 ;;
      esac
    done
    if ((SECONDS >= deadline)); then
      printf 'A DEV container did not become healthy after restore.\n' >&2
      return 1
    fi
  done
}

vps_cutover() {
  local operation="$1" database="$2" reopen="$3" protocol="$4"
  local active id response outcome status service_state=unchanged
  local -a containers=()
  [[ "$reopen" == sanitized || "$reopen" == recovery ]] || return 2
  restore_lock -x
  if ! restore_backend restore-schema </dev/null | python3 -c 'import json, sys; data = json.load(sys.stdin); sys.exit(data.get("restore_protocol") != int(sys.argv[1]) or data.get("database") != sys.argv[2])' "$protocol" "$database"; then
    printf 'The destination identity or restore capability changed. Cutover refused.\n' >&2
    return 1
  fi

  if [[ "$environment" == dev ]]; then
    # Read backend first so it is healthy before restarting a previously running worker.
    active="$("${compose[@]}" ps --quiet backend)"$'\n' || return
    active+="$("${compose[@]}" ps --quiet translation-worker)" || return
    while IFS= read -r id; do
      if [[ -n "$id" ]]; then
        [[ "$id" =~ ^[0-9a-f]{12,64}$ ]] || return 2
        containers+=("$id")
      fi
    done <<<"$active"
    if ((${#containers[@]})); then
      restore_notice "Stopping the running DEV application containers. Record these IDs for recovery: ${containers[*]}"
      trap 'start_restore_containers "${containers[@]}" || true; exit 130' INT
      if ! docker stop "${containers[@]}" >/dev/null || ! check_maintenance; then
        restore_notice 'This run did not attempt the database switch.'
        start_restore_containers "${containers[@]}" || restore_notice 'DEV restart failed. Check the original database and container health.'
        return 1
      fi
      trap - INT
      service_state=stopped
    fi
  fi

  if ! check_maintenance; then
    if [[ "$service_state" == stopped ]]; then
      start_restore_containers "${containers[@]}" || restore_notice 'DEV restart failed. Check the original database and container health.'
    fi
    return 1
  fi
  if response="$(restore_backend cutover-quiesced "$operation")"; then
    if [[ "$service_state" == stopped && "$reopen" == sanitized ]]; then
      if start_restore_containers "${containers[@]}"; then
        service_state=restarted
      else
        service_state=restart-failed
      fi
    fi
    printf '%s\n' "$response" | python3 -c 'import json, sys; data = json.load(sys.stdin); data["services"] = sys.argv[1]; print(json.dumps(data))' "$service_state"
  else
    status=$?
    if [[ "$service_state" == stopped ]]; then
      outcome="$(restore_backend restore-reconcile "$operation" "$database" | python3 -c 'import json, sys; result = json.load(sys.stdin); print(result["status"] if not result["cutover_in_progress"] else "busy")')" || outcome=unknown
      if [[ "$outcome" == before-cutover ]]; then
        if start_restore_containers "${containers[@]}"; then
          restore_notice 'The original database is active. The previously running DEV containers were restarted.'
        else
          restore_notice 'The original database is active. DEV restart failed; check the reported containers.'
          return 1
        fi
      else
        restore_notice 'DEV containers remain stopped. Reconcile the cutover before restarting them.'
      fi
    fi
    return "$status"
  fi
}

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
        check-maintenance) check_maintenance; exit ;;
        restore-reconcile) restore_lock -s ;;
        identity|restore-schema|probe|cutover) ;;
        *) printf 'Unsupported standalone restore operation.\n' >&2; exit 2 ;;
      esac
      backend_runner=(run --rm --no-deps --pull never --label traefik.enable=false -T)
    fi
    revision="$(git rev-parse HEAD)"
    if [[ -n "$(git status --porcelain -- backend)" ]]; then revision="$revision-dirty"; fi
    if [[ "$service:$action" == restore-backend:cutover ]]; then
      vps_cutover "$@"
      exit
    fi
    exec "${compose[@]}" "${backend_runner[@]}" backend python -m knut_vandrar_backend.media.endpoint "$action" "$revision" "$@"
    ;;
  postgres)
    case "$1" in pg_dump|pg_restore|createdb|dropdb) ;; *) exit 2 ;; esac
    exec "${compose[@]}" exec -T postgres sh -c '
      export PGUSER="$POSTGRES_USER" PGPASSWORD="$POSTGRES_PASSWORD"
      exec "$@"
    ' operation-postgres "$@"
    ;;
  restrict-staging)
    if [[ $# != 1 || ! "$1" =~ ^kv_restore_[0-9a-f]{24}$ ]]; then
      printf 'Invalid database for staging protection.\n' >&2
      exit 2
    fi
    exec "${compose[@]}" exec -T postgres sh -c '
      export PGUSER="$POSTGRES_USER" PGPASSWORD="$POSTGRES_PASSWORD"
      exec psql -X -v ON_ERROR_STOP=1 --dbname=postgres \
        --command="REVOKE CONNECT ON DATABASE \"$1\" FROM PUBLIC"
    ' operation-restrict "$@"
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
