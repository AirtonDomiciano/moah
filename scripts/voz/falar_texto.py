#!/usr/bin/env python3
"""Fala um texto na saída informada. O texto entra pela entrada padrão."""

from __future__ import annotations

import argparse
import sys

from sintese_pipewire import falar_seguro


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--destino", required=True)
    args = parser.parse_args()
    texto = sys.stdin.read().strip()
    if not texto:
        print("erro=Texto vazio.", file=sys.stderr)
        return 1
    erro = falar_seguro(args.destino, texto)
    if erro:
        print(erro, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
