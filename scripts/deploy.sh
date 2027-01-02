#!/usr/bin/env bash
set -Eeuo pipefail

if [[ $# -ne 2 ]]; then
  echo "Usage: $0 <dev|prod> <commit-sha>" >&2
  exit 2
fi

environment="$1"
commit_sha="$2"
case "$environment" in
  dev) branch=dev ;;
  prod) branch=main ;;
  *) echo "Unsupported environment: $environment" >&2; exit 2 ;;
esac
if [[ ! "$commit_sha" =~ ^[0-9a-f]{40}$ ]]; then
  echo "Commit must be a full 40-character SHA" >&2
  exit 2
fi

# CI streams the selected release's script into its target checkout. Direct
# invocation still resolves the checkout from the script's location.
if [[ -n "${BASH_SOURCE[0]:-}" ]]; then
  repo_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
else
  repo_root="$(git rev-parse --show-toplevel)"
fi
lock_dir="${XDG_STATE_HOME:-$HOME/.local/state}/knut-vandrar"
mkdir -p "$lock_dir"
exec 9>"$lock_dir/$environment.lock"
flock -n 9 || { echo "A $environment deployment is already running" >&2; exit 1; }
if [[ -e "$lock_dir/$environment.restore" ]]; then
  echo "A $environment database restore maintenance hold requires owner reconciliation before deployment." >&2
  exit 1
fi

git -C "$repo_root" fetch --prune origin "+refs/heads/$branch:refs/remotes/origin/$branch"
if [[ "$(git -C "$repo_root" rev-parse "refs/remotes/origin/$branch")" != "$commit_sha" ]]; then
  echo "Deployment is stale. The selected commit no longer matches origin/$branch." >&2
  exit 1
fi

git -C "$repo_root" checkout --detach "$commit_sha"
cd "$repo_root"
source scripts/vps-compose.sh
select_vps_compose "$environment"

if [[ "$environment" == prod ]]; then
  # Building these images leaves the currently running services in place.
  "${compose[@]}" build
  deployment_id="$(python3 -c 'from uuid import uuid4; print(uuid4())')"
  maintenance_helper=/usr/local/sbin/knut-vandrar-deployment-maintenance
  sudo -n "$maintenance_helper" begin "$deployment_id"

  # Traefik reloads asynchronously. Confirm the deployment page is serving
  # before replacing the first running container.
  deployment_page_active() {
    curl --silent --show-error --head --max-time 3 \
      -H 'Accept: text/html' -H 'Sec-Fetch-Mode: navigate' -H 'Sec-Fetch-Dest: document' \
      https://knut.vandrar.se/en |
      awk '
        /^HTTP\// { unavailable = ($2 == 503); deployment = html = 0 }
        tolower($0) ~ /^x-knut-deployment:[[:space:]]+active[[:space:]]*$/ { deployment = 1 }
        tolower($0) ~ /^content-type:[[:space:]]+text\/html([[:space:];]|$)/ { html = 1 }
        END { exit !(unavailable && deployment && html) }
      '
  }
  for attempt in {1..10}; do
    if deployment_page_active; then
      break
    fi
    if [[ "$attempt" == 10 ]]; then
      echo "Deployment page could not be verified. The hold requires owner reconciliation." >&2
      exit 1
    fi
    sleep 1
  done
  # Failures and cancellation leave the hold active for owner reconciliation.
  trap 'exit 1' HUP INT TERM
  "${compose[@]}" up --no-build --detach --wait --wait-timeout 240 --remove-orphans
else
  "${compose[@]}" up --build --detach --wait --wait-timeout 240 --remove-orphans
fi
if ! "${compose[@]}" exec -T translation-worker sh -c 'test -n "$OPENAI_API_KEY"' </dev/null; then
  echo "Deployment requires a running translation-worker with an OpenAI API key." >&2
  exit 1
fi

echo "Verified translation-worker is running with a configured provider credential."
if [[ "$environment" == prod ]]; then
  sudo -n "$maintenance_helper" finish "$deployment_id"
fi
echo "Deployed $environment at $commit_sha"
