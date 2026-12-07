"""Limites de tempo e janelas do pipeline de escuta (sem I/O)."""

from __future__ import annotations

TAXA = 16_000
QUADRO = 1280
CANAIS = 1
FORMATO = "s16"
PEDIDO_MAX_S = 8.0
# Silêncio contínuo sem fala do usuário enquanto a sessão espera a próxima frase.
ESPERA_S = 30.0
SILENCIO_S = 0.7
PICO_FALA = 200.0
PICO_MUDO = 50.0
ARRANQUE_S = 1.7
DIAGNOSTICO_S = 1.0
CONFIRMACAO_QUADROS = 20
DIAGNOSTICO_MAX = 3
PRE_CONFIRMACAO_S = 2.0
POS_CONFIRMACAO_S = 1.2
PRE_CONFIRMACAO_QUADROS = int(PRE_CONFIRMACAO_S * TAXA / QUADRO) + 1
POS_CONFIRMACAO_QUADROS = int(POS_CONFIRMACAO_S * TAXA / QUADRO) + 1