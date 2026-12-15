#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../infra/observability"
exec docker compose logs -f --tail 100 "$@"
