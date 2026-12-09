#!/usr/bin/env bash
# Installs the documented local engine/model in the user's account, then verifies MOAH.
# Run on Airton's Debian; this script is not a claim of installation by ChatGPT.
set -euo pipefail
umask 077

moah_repo="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
moah_runtime="${XDG_DATA_HOME:-$HOME/.local/share}/moah/ollama"
moah_models="/media/projetos/models/ollama"
moah_model="qwen3.5:9b"
moah_unit_dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
moah_temporary=""
trap 'if [[ -n "$moah_temporary" ]]; then rm -rf -- "$moah_temporary"; fi' EXIT

for moah_command in curl tar python3 systemctl npm nvidia-smi; do
  command -v "$moah_command" >/dev/null || { echo "Falta o comando: $moah_command. Instale essa dependência e repita." >&2; exit 1; }
done
[[ "$(uname -s)" == Linux && "$(uname -m)" == x86_64 ]] || { echo 'Este roteiro é para o Debian x86_64 com NVIDIA.' >&2; exit 1; }
node -e 'const [a,b]=process.versions.node.split(".").map(Number); if(a!==22 || b<16) { console.error("Use Node 22.16+ da linha 22 antes de continuar."); process.exit(1); }'
nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader
systemctl --user show-environment >/dev/null
mkdir -p -- "$moah_runtime" "$moah_models" "$moah_unit_dir"
# Refuse a partial download caused by known lack of space; do not delete user files.
python3 - "$moah_runtime" "$moah_models" <<'PY'
import os, shutil, sys
requirements = {}
for directory, minimum_gib in [(sys.argv[1], 6), (sys.argv[2], 12)]:
    device = os.stat(directory).st_dev
    previous = requirements.get(device, (directory, 0))
    requirements[device] = (directory, previous[1] + minimum_gib)
for directory, minimum_gib in requirements.values():
    if shutil.disk_usage(directory).free < minimum_gib * 1024**3:
        raise SystemExit(f'Espaço insuficiente: requer pelo menos {minimum_gib} GiB livres no volume de {directory}.')
PY

if command -v ollama >/dev/null; then
  moah_ollama="$(command -v ollama)"
elif [[ -x "$moah_runtime/bin/ollama" && -f "$moah_runtime/.moah-runtime-ready" ]]; then
  moah_ollama="$moah_runtime/bin/ollama"
else
  command -v zstd >/dev/null || { echo 'Falta zstd para extrair o pacote oficial. Instale zstd e repita.' >&2; exit 1; }
  moah_temporary="$(mktemp -d "$moah_runtime/.instalacao-XXXXXX")"
  echo 'Baixando o pacote Linux NVIDIA pelo endereço oficial do Ollama…'
  curl --fail --show-error --location --proto '=https' --tlsv1.2 \
    https://ollama.com/download/ollama-linux-amd64.tar.zst \
    --output "$moah_temporary/ollama.tar.zst"
  # Extract the official bin/ and lib/ layout without system-wide changes or sudo.
  tar --zstd -xf "$moah_temporary/ollama.tar.zst" -C "$moah_runtime" --no-same-owner
  moah_ollama="$moah_runtime/bin/ollama"
  [[ -x "$moah_ollama" ]] || { echo 'Pacote extraído sem bin/ollama; confira o formato publicado pelo fornecedor.' >&2; exit 1; }
  touch "$moah_runtime/.moah-runtime-ready"
  rm -rf -- "$moah_temporary"
  moah_temporary=""
fi

if ! curl --silent --fail --max-time 3 http://127.0.0.1:11434/api/tags >/dev/null; then
  python3 - "$moah_unit_dir/moah-llm.service" "$moah_ollama" "$moah_models" <<'PY'
from pathlib import Path
import sys
unit = Path(sys.argv[1])
marker = '# Managed by MOAH local LLM setup'
if unit.exists() and not unit.read_text().startswith(marker):
    raise SystemExit('A unidade moah-llm.service já existe e não foi criada por este roteiro. Preserve-a e confira a configuração.')
def quote(value):
    return '"' + value.replace('\\', '\\\\').replace('"', '\\"').replace('%', '%%') + '"'
unit.write_text(marker + '\n[Unit]\nDescription=MOAH local language model (Ollama)\nAfter=network-online.target\n\n[Service]\n'
    + 'ExecStart=' + quote(sys.argv[2]) + ' serve\n'
    + 'Environment="OLLAMA_HOST=127.0.0.1:11434"\n'
    + 'Environment=' + quote('OLLAMA_MODELS=' + sys.argv[3]) + '\n'
    + 'Environment="OLLAMA_CONTEXT_LENGTH=4096"\n'
    + 'Environment="OLLAMA_NUM_PARALLEL=1"\nRestart=on-failure\nRestartSec=3\n\n[Install]\nWantedBy=default.target\n')
PY
  systemctl --user daemon-reload
  systemctl --user enable --now moah-llm.service
  # Bounded readiness check. This does not retry a user action or submit a conversation.
  moah_ready=false
  for ((moah_attempt=0; moah_attempt<30; moah_attempt++)); do
    if curl --silent --fail --max-time 1 http://127.0.0.1:11434/api/tags >/dev/null; then moah_ready=true; break; fi
    sleep 1
  done
  [[ "$moah_ready" == true ]] || { echo 'Ollama não iniciou. Confira: journalctl --user -u moah-llm.service -n 50' >&2; exit 1; }
fi

echo 'Baixando/verificando o modelo local documentado; pode levar vários minutos…'
OLLAMA_HOST=127.0.0.1:11434 "$moah_ollama" pull "$moah_model"
cd -- "$moah_repo"
npm run typecheck
npm run build
npm run moah -- voz preparar --modelo "$moah_model"
npm run moah -- voz diagnostico
OLLAMA_HOST=127.0.0.1:11434 "$moah_ollama" ps
printf '\nModelo preparado e contrato verificado. Próximo teste: npm run moah -- voz uso\n'
