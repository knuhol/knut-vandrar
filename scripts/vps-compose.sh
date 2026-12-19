#!/usr/bin/env bash
# Both callers run from the selected checkout. Keep deployment and operations
# on the same project even while its public routes are held for maintenance.
select_vps_compose() {
  local config_name project state_dir routes
  local -a files
  files=(-f docker-compose.vps.yml)

  case "$1" in
    dev)
      config_name=development
      project=knut-vandrar-dev-beta-001
      files+=(-f docker-compose.vps.dev.yml)
      state_dir="${XDG_STATE_HOME:-$HOME/.local/state}/knut-vandrar"
      routes="$state_dir/$project.routes-enabled"
      if [[ -f "$routes" && ! -L "$routes" ]]; then
        files+=(-f docker-compose.vps.dev.routes.yml)
      fi
      ;;
    prod)
      config_name=production
      project=knut-vandrar-prod
      files+=(-f docker-compose.vps.prod.yml)
      ;;
    *) echo "Unsupported deployment environment." >&2; return 2 ;;
  esac

  compose=(python3 scripts/config.py run "$config_name" compose -- docker compose
    --profile translations --project-name "$project" "${files[@]}")
}
