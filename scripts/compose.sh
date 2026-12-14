#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
export NODE_VERSION="$(<.nvmrc)"
export PYTHON_VERSION="$(<.python-version)"
exec python3 scripts/config.py local-compose -- "$@"
