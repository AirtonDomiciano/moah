#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT/infra/observability"
falhas=0

ok() { printf 'ok  %s\n' "$1"; }
ruim() { printf 'falha  %s\n' "$1"; falhas=1; }

if docker info >/dev/null 2>&1; then ok "Docker responde"; else ruim "Docker não responde"; fi

if docker compose ps --format '{{.Service}} {{.Status}}' | grep -q .; then
  docker compose ps
  ok "Compose listou os serviços"
else
  ruim "Nenhum serviço do Compose está de pé. Rode npm run observability:up"
fi

checar() {
  local nome="$1" url="$2"
  if curl -fsS --max-time 3 "$url" >/dev/null; then ok "$nome"; else ruim "$nome em $url"; fi
}

checar "Grafana" "http://127.0.0.1:3001/api/health"
checar "Loki" "http://127.0.0.1:3100/ready"
checar "Prometheus" "http://127.0.0.1:9090/-/ready"
checar "Tempo" "http://127.0.0.1:3200/ready"
checar "Alloy" "http://127.0.0.1:12345/-/ready"

senha="${GRAFANA_ADMIN_PASSWORD:-moah-local}"
usuario="${GRAFANA_ADMIN_USER:-admin}"
if [[ -f .env ]]; then
  # shellcheck disable=SC1091
  set -a
  source .env
  set +a
  senha="${GRAFANA_ADMIN_PASSWORD:-$senha}"
  usuario="${GRAFANA_ADMIN_USER:-$usuario}"
fi
if curl -fsS --max-time 3 -u "$usuario:$senha" http://127.0.0.1:3001/api/datasources | grep -q '"name":"Prometheus"'; then
  ok "Datasources do Grafana"
else
  ruim "Datasources do Grafana"
fi
if curl -fsS --max-time 3 -u "$usuario:$senha" 'http://127.0.0.1:3001/api/search?query=MOAH' | grep -q 'moah-visao-geral'; then
  ok "Dashboards provisionados"
else
  ruim "Dashboards provisionados"
fi

if [[ ! -f "$ROOT/dist/src/bootstrap/observability.js" ]]; then
  ruim "Build ausente. Rode npm run build antes da sonda"
else
  if (cd "$ROOT" && node scripts/observability/probe.mjs); then
    ok "Sonda enviada"
  else
    ruim "Sonda não foi enviada"
  fi
fi

esperar() {
  local nome="$1" url="$2"
  local i
  for i in 1 2 3 4 5 6 7 8; do
    if [[ -n "$3" ]]; then
      if [[ "$url" == *query_range* ]]; then
        local agora inicio
        agora="$(date +%s)"
        inicio="$((agora - 900))"
        corpo="$(curl -fsS --max-time 3 -G "$url" --data-urlencode "$3" --data-urlencode "start=${inicio}000000000" --data-urlencode "end=${agora}000000000" --data-urlencode "limit=5" || true)"
      else
        corpo="$(curl -fsS --max-time 3 -G "$url" --data-urlencode "$3" || true)"
      fi
    else
      corpo="$(curl -fsS --max-time 3 "$url" || true)"
    fi
    if printf '%s' "$corpo" | grep -Eq "$4"; then
      ok "$nome"
      return
    fi
    sleep 2
  done
  ruim "$nome"
}

esperar "Loki recebeu a sonda" "http://127.0.0.1:3100/loki/api/v1/query_range" 'query={service_name="moah"} |~ "llm.inference"' 'llm.inference'
esperar "Prometheus recebeu a sonda" "http://127.0.0.1:9090/api/v1/query" 'query=moah_llm_requests_total{synthetic="true",model="probe"}' 'probe'
esperar "Tempo recebeu a sonda" "http://127.0.0.1:3200/api/search?q=%7Bresource.service.name%3D%22moah%22%7D&limit=5" '' 'moah|traces|traceID'

if docker compose ps --format '{{.Service}}' | grep -qx node-exporter; then
  ok "Perfil hardware: node-exporter presente"
else
  echo "aviso  perfil hardware desligado. CPU, memória e disco não estão sendo coletados."
fi
if docker info 2>/dev/null | grep -qi nvidia; then
  ok "Runtime NVIDIA visível no Docker"
else
  echo "aviso  o Docker desta máquina não tem runtime NVIDIA. GPU, VRAM e temperatura ficam sem série até o toolkit ser instalado manualmente. O doctor não altera driver."
fi

docker stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}' $(docker compose ps -q) || true
exit "$falhas"
