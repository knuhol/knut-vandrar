#!/usr/bin/env bash
set -eu

source_dir=$(cd "$(dirname "$0")/../tools/editorial/deliver-hike" && pwd)
destination="$HOME/.agents/skills/deliver-hike"
mkdir -p "$destination"
cp "$source_dir/SKILL.md" "$source_dir/operations.md" "$destination/"
printf 'Installed deliver-hike in %s\n' "$destination"
