#!/usr/bin/env bash
# Configure curl with an existing editorial credential.
set +x
set -eu
umask 077

if [[ $# != 0 ]]; then
  printf 'Usage: %s (interactive)\n' "$0" >&2
  exit 2
fi
scripts=$(cd "$(dirname "$0")" && pwd)
directory="$HOME/.config/knut-vandrar/editorial"
printf 'Environment:\n  1) LOCAL\n  2) DEV\n  3) PROD\n'
read -r -p 'Select environment: ' selection
case "$selection" in
  1)
    environment=local
    workspace=${KV_PREVIEW_HOME:-"$HOME/projects/knut-vandrar-previews"}
    previews=()
    for checkout in "$workspace"/kv-*; do
      [[ -f "$checkout/.env.preview-ready" && -f "$checkout/.git" ]] || continue
      previews+=("$(basename "$checkout")")
    done
    if [[ ${#previews[@]} == 0 ]]; then
      printf 'No provisioned previews found. Check make dev/preview/list.\n' >&2
      exit 1
    fi
    printf 'Available previews: %s\n' "${previews[*]}"
    read -r -p 'Preview: ' ticket
    profile=$(printf '%s' "$ticket" | tr '[:upper:]' '[:lower:]')
    if [[ ! $profile =~ ^kv-[1-9][0-9]*$ || ! -f "$workspace/$profile/.env.preview-ready" ]]; then
      printf 'Choose an existing preview from the list.\n' >&2
      exit 1
    fi
    port=$(python3 - "$scripts" "$workspace/$profile" <<'PYPORT'
import sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
from preview import settings, worktree_branch
checkout = Path(sys.argv[2]).resolve()
worktree_branch(checkout)
print(int(settings(checkout)["BACKEND_PORT"]))
PYPORT
)
    printf 'API port: %s\n' "$port"
    origin="http://127.0.0.1:$port"
    ;;
  2) environment=dev; profile=dev; origin=https://dev.vandrar.se ;;
  3) environment=prod; profile=prod; origin=https://knut.vandrar.se ;;
  *) printf 'Choose 1, 2 or 3.\n' >&2; exit 1 ;;
esac
mkdir -p "$directory"
chmod 0700 "$directory"
config="$directory/$profile.curl"
if [[ -L $config || ( -e $config && ! -f $config ) ]]; then
  printf 'Choose a regular configuration file.\n' >&2
  exit 1
fi
replace=false
if [[ -e $config ]]; then
  read -r -p "Replace the existing $profile configuration? [y/N] " answer
  case "$answer" in
    y|Y|yes|YES) replace=true ;;
    *) printf 'Kept the existing configuration.\n'; exit 0 ;;
  esac
fi

work=$(mktemp -d "$directory/.setup.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
api="$origin/api/editorial/v1"
printf '# API: %s\n' "$api" > "$work/config"
if [[ $environment == local ]]; then
  printf 'noproxy = "127.0.0.1"\n' >> "$work/config"
fi
read -r -s -p 'API credential: ' credential
printf '\n' >&2
if [[ ! $credential =~ ^kve1\.[a-f0-9]{32}\.[A-Za-z0-9_-]{43}$ ]]; then
  printf 'Expected a credential copied from API access in administration.\n' >&2
  exit 1
fi
printf 'header = "Authorization: Bearer %s"\n' "$credential" >> "$work/config"
unset credential
if [[ $environment == dev ]]; then
  read -r -s -p 'DEV gate password: ' gate_password
  printf '\n' >&2
  status=$(printf '%s' "$gate_password" | curl -q --silent --show-error --no-location \
    --max-time 20 --header "Origin: $origin" --data-urlencode 'password@-' --data 'next=/' \
    --cookie-jar "$work/cookies" --output /dev/null --write-out '%{http_code}' "$origin/api/preview/login")
  unset gate_password
  if [[ $status != 303 ]] || ! grep -q $'\t__Host-dev_access\t' "$work/cookies"; then
    printf 'DEV gate login failed. Check the gate password.\n' >&2
    exit 1
  fi
fi
# Only send cookies issued for this origin. curl ignores an absent jar for LOCAL and PROD.
status=$(curl -q --config "$work/config" --no-location --silent --show-error --max-time 20 \
  --cookie "$work/cookies" --output "$work/context" --write-out '%{http_code}' "$api/context")
if [[ $status != 200 ]]; then
  printf 'Connection failed (HTTP %s). Check the selected environment and credential.\n' "$status" >&2
  exit 1
fi
grants=$(python3 - "$environment" "$work/context" <<'PYCONTEXT'
import json
import sys
labels = {"read_hikes": "Read hikes", "write_draft_hikes": "Write draft hikes",
          "write_published_hikes": "Write published hikes", "read_locations": "Read locations",
          "write_draft_locations": "Write draft locations",
          "write_published_locations": "Write published locations"}
try:
    with open(sys.argv[2]) as stream:
        context = json.load(stream)
    permissions = context["permissions"]
    if context["environment"] != sys.argv[1] or not {"read_hikes", "read_locations"}.intersection(permissions):
        raise ValueError
    print(", ".join(labels[key] for key in permissions))
except (KeyError, TypeError, ValueError):
    sys.exit("Unexpected environment or permissions. Configuration was not saved.")
PYCONTEXT
)
chmod 0600 "$work/config"
if [[ $replace == true ]]; then
  mv -f "$work/config" "$config"
else
  ln "$work/config" "$config"
fi
if [[ $environment == dev ]]; then
  mv -f "$work/cookies" "$directory/dev.cookies"
fi
printf 'Connection verified.\nGranted permissions: %s\nCredential configured successfully for %s.\n' "$grants" "$profile"
