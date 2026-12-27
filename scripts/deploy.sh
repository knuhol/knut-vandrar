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
"${compose[@]}" up --build --detach --wait --wait-timeout 240 --remove-orphans
if ! "${compose[@]}" exec -T translation-worker sh -c 'test -n "$OPENAI_API_KEY"' </dev/null; then
  echo "Deployment requires a running translation-worker with an OpenAI API key." >&2
  exit 1
fi

echo "Verified translation-worker is running with a configured provider credential."
echo "Deployed $environment at $commit_sha"
