#!/usr/bin/env bash
set -eu

source_dir=$(cd "$(dirname "$0")/../tools/editorial" && pwd)
for skill in deliver-hike deliver-location; do
  destination="$HOME/.agents/skills/$skill"
  mkdir -p "$destination"
  cp "$source_dir/$skill/SKILL.md" "$source_dir/$skill/operations.md" "$destination/"
  printf 'Installed %s in %s\n' "$skill" "$destination"
done
