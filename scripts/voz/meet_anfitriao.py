#!/usr/bin/env python3
"""Anfitrião nativo do Chrome. Só aceita o estado da página do Meet."""

from __future__ import annotations

import json
import struct
import subprocess
import sys
from pathlib import Path


def ler() -> dict | None:
    bruto = sys.stdin.buffer.read(4)
    if len(bruto) < 4:
        return None
    tamanho = struct.unpack("<I", bruto)[0]
    if tamanho <= 0 or tamanho > 1024:
        return None
    corpo = sys.stdin.buffer.read(tamanho)
    if len(corpo) != tamanho:
        return None
    try:
        dados = json.loads(corpo.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return None
    return dados if isinstance(dados, dict) else None


def responder(mensagem: dict) -> None:
    corpo = json.dumps(mensagem).encode("utf-8")
    sys.stdout.buffer.write(struct.pack("<I", len(corpo)))
    sys.stdout.buffer.write(corpo)
    sys.stdout.buffer.flush()


def main() -> int:
    dados = ler()
    if not isinstance(dados, dict):
        responder({"aceito": False, "motivo": "invalido"})
        return 1
    cli = Path(__file__).resolve().parents[2] / "dist" / "src" / "cli" / "main.js"
    if not cli.is_file():
        responder({"aceito": False, "motivo": "cli"})
        return 1
    comando = [
        "node",
        "--disable-warning=ExperimentalWarning",
        str(cli),
        "reuniao",
        "participacao",
        "--codigo",
        str(dados.get("codigo") or ""),
        "--estado",
        str(dados.get("estado") or ""),
        "--instante",
        str(dados.get("instante") or ""),
    ]
    resultado = subprocess.run(comando, capture_output=True, text=True)
    if resultado.returncode != 0:
        responder({"aceito": False, "motivo": "rejeitado"})
        return 1
    try:
        corpo = json.loads(resultado.stdout)
    except json.JSONDecodeError:
        responder({"aceito": False, "motivo": "resposta"})
        return 1
    responder({"aceito": True, "participacao": corpo.get("participacao"), "encerrado": corpo.get("encerrado")})
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
