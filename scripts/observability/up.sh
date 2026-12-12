#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../infra/observability"
env_file=".env.example"
if [[ -f .env ]]; then
  env_file=".env"
else
  echo "Usando .env.example. Para uma senha local própria, copie esse arquivo para .env."
fi
exec docker compose --env-file "$env_file" up -d "$@"
