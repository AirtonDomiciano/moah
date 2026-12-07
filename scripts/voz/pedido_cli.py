"""Encaminha texto transcrito para `moah voz pedido`."""

from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path

from eventos_voz import console_enxuto, emitir_linha


DOMINIOS = ("pessoal", "imex", "aluai")


def consultar_pedido(
    texto: str,
    dominio: str = "pessoal",
    dialogo: Path | None = None,
) -> tuple[str | None, str | None, bool]:
    """Devolve fala, erro e se a sessão de conversa encerrou."""
    if dominio not in DOMINIOS:
        return None, f"Domínio inválido: {dominio}.", False
    repo = Path(__file__).resolve().parents[2]
    cli = repo / "dist" / "src" / "cli" / "main.js"
    if not cli.is_file():
        return None, "Consulta indisponível: CLI não compilada.", False
    comando = [
        "node",
        "--disable-warning=ExperimentalWarning",
        str(cli),
        "voz",
        "pedido",
        "--dominio",
        dominio,
        "--texto",
        texto,
    ]
    if dialogo is not None:
        comando.extend(["--dialogo", str(dialogo)])
    resultado = subprocess.run(
        comando,
        capture_output=True,
        text=True,
        env=os.environ.copy(),
    )
    bruto = (resultado.stdout or "").strip()
    if resultado.returncode != 0 or not bruto:
        erro = (resultado.stderr or "").strip() or bruto or "Falha ao consultar o catálogo."
        return None, erro, False
    try:
        payload = json.loads(bruto)
    except json.JSONDecodeError:
        return None, bruto, False
    terminal = str(payload.get("terminal") or "").strip()
    falar = payload.get("speak")
    fala = falar.strip() if isinstance(falar, str) else ""
    encerrar = payload.get("conversa") == "encerrada"
    if console_enxuto():
        if fala:
            emitir_linha("resultado", fala)
        elif terminal:
            emitir_linha("resultado", terminal)
    elif terminal:
        print(terminal, flush=True)
    if not fala:
        return None, None, encerrar
    return fala, None, encerrar