"""Encaminha texto transcrito para `moah voz pedido`."""

from __future__ import annotations

import json
import os
import subprocess
import sys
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
    _publicar_diagnostico(resultado.stderr or "")
    bruto = (resultado.stdout or "").strip()
    if resultado.returncode != 0 or not bruto:
        erro = _erro_sem_diagnostico(resultado.stderr or "") or bruto or "Falha ao consultar o catálogo."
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


_DIAG_CHAVES = (
    "evento",
    "origem",
    "decisao",
    "provedor",
    "modelo",
    "duracaoMs",
    "etapa",
    "categoria",
    "consultaAgenda",
    "resultadoAgenda",
    "quantidade",
    "intencao",
    "codigoTransporte",
    "interpretacaoMs",
    "execucaoMs",
    "ferramenta",
    "contexto",
    "confirmacao",
)


def _linhas_diagnostico(stderr: str) -> list[str]:
    """Só o JSON do diálogo, sem transcrição, raciocínio ou credencial."""
    linhas: list[str] = []
    for bruta in stderr.splitlines():
        texto = bruta.strip()
        if not texto.startswith("{"):
            continue
        try:
            payload = json.loads(texto)
        except json.JSONDecodeError:
            continue
        if not isinstance(payload, dict) or payload.get("evento") != "dialogo":
            continue
        seguro: dict[str, object] = {}
        for chave in _DIAG_CHAVES:
            if chave not in payload:
                continue
            valor = payload[chave]
            if isinstance(valor, bool):
                if chave == "confirmacao":
                    seguro[chave] = valor
                continue
            if valor is None:
                if chave in ("provedor", "modelo", "categoria", "resultadoAgenda", "ferramenta"):
                    seguro[chave] = None
                continue
            if isinstance(valor, (int, float)) and not isinstance(valor, bool):
                seguro[chave] = valor
                continue
            if isinstance(valor, str) and valor and len(valor) <= 80 and "\n" not in valor and "://" not in valor:
                seguro[chave] = valor
        if seguro.get("evento") == "dialogo" and "origem" in seguro and "decisao" in seguro:
            linhas.append(json.dumps(seguro, ensure_ascii=False))
    return linhas


def _publicar_diagnostico(stderr: str) -> None:
    for linha in _linhas_diagnostico(stderr):
        # Falhas precisam chegar ao operador mesmo no console diário.
        if os.environ.get("MOAH_DIALOGUE_DIAGNOSTICS") == "1" or json.loads(linha).get("categoria"):
            print(linha, file=sys.stderr, flush=True)


def _erro_sem_diagnostico(stderr: str) -> str:
    restantes: list[str] = []
    for bruta in stderr.splitlines():
        texto = bruta.strip()
        if not texto or _linhas_diagnostico(texto):
            continue
        restantes.append(texto)
    return "\n".join(restantes).strip()