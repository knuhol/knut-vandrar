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
  restore_state="${XDG_STATE_HOME:-$HOME/.local/state}/knut-vandrar"
  mkdir -p "$restore_state"
  # Same lock and directory as scripts/deploy.sh. Hold it in this process through restart.
  exec 9>"$restore_state/$environment.lock"
  if ! flock -n "$1" 9; then
    printf 'A %s deployment or restore is already running.\n' "$environment" >&2
    exit 1
  fi
  restore_hold="$restore_state/$environment.restore"
}

require_no_restore_hold() {
  if [[ -e "$restore_hold" ]]; then
    printf 'A %s restore maintenance hold needs owner reconciliation before another restore.\n' "$environment" >&2
    return 1
  fi
}

record_restore_hold() {
  # A daemon-owned helper can outlive the SSH session and its flock.
  python3 -c '
import json, os, sys
from pathlib import Path
path, operation, database, mode, *containers = sys.argv[1:]
with os.fdopen(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "w") as record:
    json.dump(dict(operation=operation, database=database, mode=mode, containers=containers), record)
    record.flush()
    os.fsync(record.fileno())
directory = os.open(Path(path).parent, os.O_RDONLY)
try:
    os.fsync(directory)
finally:
    os.close(directory)
' "$restore_hold" "$@"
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
  local -a runner=("${backend_runner[@]}")
  if [[ "$1" == cutover-quiesced ]]; then
    runner+=(--label "org.knut-vandrar.restore-operation=$2")
  fi
  "${compose[@]}" "${runner[@]}" backend python -m knut_vandrar_backend.media.endpoint "$1" "$revision" "${@:2}"
}

rotate_restore_predecessors() {
  local state_mount=/run/knut-vandrar-restore
  local -a backend_runner=("${backend_runner[@]}" --volume "$restore_state:$state_mount:ro")
  # The Docker helper can outlive this process. It must acquire the same lock itself
  # and refuse a hold created between this release and its acquisition.
  exec 9>&-
  if ! restore_backend restore-rotate "$environment" "$1" "$2" "$state_mount" </dev/null >/dev/null; then
    restore_notice 'Warning: Could not complete restore predecessor rotation. Review the retained copies.'
  fi
}

finish_held_restore() {
  local identity operation database helpers evidence outcome
  restore_lock -x
  identity="$(python3 -c '
import json, re, sys
from pathlib import Path
try:
    record = json.loads(Path(sys.argv[1]).read_text())
    operation = record["operation"]
    database = record["database"]
    if not re.fullmatch("[0-9a-f]{24}", operation) or not database or not database.isprintable():
        raise ValueError
except (OSError, KeyError, TypeError, ValueError, AttributeError):
    sys.exit("No readable restore hold for this environment. Check the recovery record.")
print(operation)
print(database)
' "$restore_hold")" || return
  operation="${identity%%$'\n'*}"
  database="${identity#*$'\n'}"
  helpers="$(docker ps --all --quiet --filter "label=org.knut-vandrar.restore-operation=$operation")" || return
  if [[ -n "$helpers" ]]; then
    printf 'A restore helper still exists. Keep the maintenance hold and reconcile the operation.\n' >&2
    return 1
  fi

  evidence="$(restore_backend restore-reconcile "$operation" "$database" "$environment" </dev/null)" || return
  outcome="$(python3 -c '
import json, sys
result = json.load(sys.stdin)
if result["cutover_in_progress"] or result["status"] not in {"before-cutover", "switched", "verified"}:
    sys.exit("The restore outcome is unresolved. Keep the maintenance hold and reconcile the operation.")
print(result["status"])
' <<<"$evidence")" || return
  rm -- "$restore_hold"
  printf 'Released the %s restore maintenance hold.\n' "$environment"
  case "$outcome" in
    verified) rotate_restore_predecessors "$operation" "$database" ;;
    switched) restore_notice 'Warning: The restored database has no final verification record. All predecessors were retained.' ;;
    before-cutover) restore_notice 'The original database is active. All predecessors were retained.' ;;
  esac
}

restore_container_state() {
  docker inspect --format '{{.State.Status}} {{.RestartCount}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$1"
}

start_restore_containers() {
  local id status health restarts initial deadline started index
  local -a selected=("$@")
  local -a counts=()
  for id in "${selected[@]}"; do
    docker start "$id" >/dev/null || return
    started=$SECONDS
    deadline=$((started + 60))
    initial=""
    while ((SECONDS < deadline)); do
      read -r status restarts health < <(restore_container_state "$id") || return
      if [[ -z "$initial" ]]; then initial="$restarts"; fi
      if [[ "$status" != running || "$restarts" != "$initial" ]]; then
        printf 'A DEV container failed to remain running after restore.\n' >&2
        return 1
      fi
      if [[ "$health" == healthy || ("$health" == none && $((SECONDS - started)) -ge 5) ]]; then break; fi
      sleep 1
    done
    if ((SECONDS >= deadline)); then
      printf 'A DEV container did not become healthy after restore.\n' >&2
      return 1
    fi
    counts+=("$initial")
  done
  for index in "${!counts[@]}"; do
    read -r status restarts health < <(restore_container_state "${selected[index]}") || return
    if [[ "$status" != running || "$restarts" != "${counts[index]}" || ("$health" != healthy && "$health" != none) ]]; then
      printf 'A restarted DEV container became unavailable before verification completed.\n' >&2
      return 1
    fi
  done
}

vps_cutover() {
  local operation="$1" database="$2" reopen="$3" protocol="$4"
  local active id response outcome status service_state=unchanged rotate=false
  local -a containers=()
  [[ "$reopen" == sanitized || "$reopen" == recovery ]] || return 2
  restore_lock -x
  require_no_restore_hold || return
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
  else
    check_maintenance || return
  fi

  record_restore_hold "$operation" "$database" "$reopen" "${containers[@]}"
  if [[ "$environment" == dev ]]; then
    if ((${#containers[@]})); then
      restore_notice "Stopping the running DEV application containers. Record these IDs for recovery: ${containers[*]}"
      trap 'if start_restore_containers "${containers[@]}"; then rm -- "$restore_hold"; fi; exit 130' INT
      if ! docker stop "${containers[@]}" >/dev/null || ! check_maintenance; then
        restore_notice 'This run did not attempt the database switch.'
        if start_restore_containers "${containers[@]}"; then
          rm -- "$restore_hold"
        else
          restore_notice 'DEV restart failed. Check the original database and container health.'
        fi
        return 1
      fi
      trap - INT
      service_state=stopped
    fi
  fi

  if ! check_maintenance; then
    if [[ "$service_state" == stopped ]]; then
      if start_restore_containers "${containers[@]}"; then
        rm -- "$restore_hold"
      else
        restore_notice 'DEV restart failed. Check the original database and container health.'
      fi
    fi
    return 1
  fi
  if response="$(restore_backend cutover-quiesced "$operation")"; then
    if [[ "$environment" == dev && "$reopen" == sanitized ]]; then
      if [[ "$service_state" == stopped ]]; then
        if start_restore_containers "${containers[@]}"; then
          service_state=restarted
        else
          service_state=restart-failed
        fi
      fi
      if [[ "$service_state" != restart-failed ]]; then
        rm -- "$restore_hold"
        rotate=true
      fi
    fi
    response="$(python3 -c 'import json, pathlib, sys; data = json.load(sys.stdin); data.update(services=sys.argv[1], maintenance_hold=pathlib.Path(sys.argv[2]).exists()); print(json.dumps(data))' "$service_state" "$restore_hold" <<<"$response")" || return
    if [[ "$rotate" == true ]]; then rotate_restore_predecessors "$operation" "$database"; fi
    printf '%s\n' "$response"
  else
    status=$?
    if [[ "$service_state" == stopped ]]; then
      outcome="$(restore_backend restore-reconcile "$operation" "$database" | python3 -c 'import json, sys; result = json.load(sys.stdin); print(result["status"] if not result["cutover_in_progress"] else "busy")')" || outcome=unknown
      if [[ "$outcome" == before-cutover ]]; then
        if start_restore_containers "${containers[@]}"; then
          rm -- "$restore_hold"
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
    if [[ "$action" == restore-rotate || "$service:$action" == backend:restore-finish ]]; then
      printf 'This operation requires the VPS restore maintenance workflow.\n' >&2
      exit 2
    fi
    if [[ "$service" == restore-backend ]]; then
      case "$environment" in
        dev|prod) ;;
        *) printf 'Standalone backend restores require a VPS destination.\n' >&2; exit 2 ;;
      esac
      case "$action" in
        check-maintenance) check_maintenance; exit ;;
        check-restore-hold) restore_lock -s; require_no_restore_hold; exit ;;
        restore-reconcile) restore_lock -s ;;
        identity|restore-schema|probe|cutover|restore-finish) ;;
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
    if [[ "$service:$action" == restore-backend:restore-reconcile ]]; then
      restore_backend "$action" "$@" | python3 -c 'import json, pathlib, sys; data = json.load(sys.stdin); data["maintenance_hold"] = pathlib.Path(sys.argv[1]).exists(); print(json.dumps(data))' "$restore_hold"
      exit
    fi
    if [[ "$service:$action" == restore-backend:restore-finish ]]; then
      if [[ $# != 0 ]]; then exit 2; fi
      finish_held_restore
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
