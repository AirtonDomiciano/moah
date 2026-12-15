#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../infra/observability"
args=()
if [[ -f .env ]]; then
  args+=(--env-file .env)
fi
exec docker compose "${args[@]}" down "$@"
