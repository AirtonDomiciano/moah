#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../infra/observability"
docker compose ps
echo
docker stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}' $(docker compose ps -q) 2>/dev/null || true
