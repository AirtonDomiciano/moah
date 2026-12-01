"""Avisos da agenda Imex no laço de voz. A consulta não roda a cada minuto."""

from __future__ import annotations

import json
import os
import sqlite3
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path

from eventos_voz import console_enxuto, emitir_estado, emitir_linha
from sintese_pipewire import falar_seguro


def frase_aviso_agenda(titulo: str, restante_ms: float) -> str | None:
    if restante_ms <= 0:
        return None
    corpo = " ".join(titulo.split()).strip() or "reunião"
    segundos = _js_round(restante_ms / 1000)
    if segundos < 45:
        quando = "menos de 1 minuto"
    else:
        minutos = max(1, _js_round(segundos / 60))
        quando = "1 minuto" if minutos == 1 else f"{minutos} minutos"
    return f"Airton, sua reunião {corpo} começa daqui a {quando}."


def proximo_aviso(
    agora: datetime | None = None,
    banco: Path | None = None,
    dominio: str = "imex",
) -> dict[str, str] | None:
    caminho = banco or (diretorio_dados() / "moah.sqlite")
    if not caminho.is_file():
        return None
    instante = agora or datetime.now(timezone.utc)
    vencidos: list[tuple[str, str, str, str, str]] = []
    uri = f"file:{caminho}?mode=ro"
    with sqlite3.connect(uri, uri=True) as conexao:
        linhas = conexao.execute(
            "SELECT id, payload_json FROM jobs WHERE kind = ? AND state = 'pendente'",
            ("aviso_agenda",),
        )
        for identificador, bruto in linhas:
            try:
                payload = json.loads(bruto)
            except json.JSONDecodeError:
                continue
            if str(payload.get("domain") or "") != dominio:
                continue
            disparo = str(payload.get("fireAt") or "")
            prazo = _instante(disparo)
            inicio = str(payload.get("start") or "")
            if prazo is None or prazo > instante or not inicio:
                continue
            vencidos.append((disparo, str(identificador), str(payload.get("title") or ""), inicio, str(payload.get("eventId") or "")))
    if not vencidos:
        return None
    vencidos.sort()
    disparo, identificador, titulo, inicio, evento = vencidos[0]
    return {
        "kind": "aviso_agenda",
        "id": identificador,
        "title": titulo,
        "start": inicio,
        "fireAt": disparo,
        "eventId": evento,
    }


def anunciar_aviso_agenda(destino: str, item: dict[str, str], agora: datetime, falar=None, registrar=None) -> bool:
    inicio = _instante(item.get("start") or "")
    reproduzir = falar_seguro if falar is None else falar
    gravar = registrar_aviso if registrar is None else registrar
    if inicio is None or inicio <= agora:
        gravar(item["id"], "descartado", None)
        return False
    texto = frase_aviso_agenda(item.get("title") or "", (inicio - agora).total_seconds() * 1000)
    if texto is None:
        gravar(item["id"], "descartado", None)
        return False
    emitir_estado("falando", microfone="liberado")
    erro = reproduzir(destino, texto)
    if erro:
        print(f"erro={erro}", flush=True)
        gravar(item["id"], "falha", erro)
        emitir_estado("aguardando", microfone="liberado")
        return False
    if console_enxuto():
        emitir_linha("resultado", texto)
    else:
        print(texto, flush=True)
    if not gravar(item["id"], "entregue", None):
        emitir_estado("aguardando", microfone="liberado")
        return False
    emitir_estado("aguardando", microfone="liberado")
    return True


def registrar_aviso(identificador: str, resultado: str, erro: str | None = None) -> bool:
    cli = Path(__file__).resolve().parents[2] / "dist" / "src" / "cli" / "main.js"
    if not cli.is_file():
        print("erro=Não registrei o aviso da agenda: CLI não compilada.", flush=True)
        return False
    comando = [
        "node",
        "--disable-warning=ExperimentalWarning",
        str(cli),
        "voz",
        "aviso",
        "--id",
        identificador,
        "--resultado",
        resultado,
    ]
    if resultado == "falha":
        comando.extend(["--erro", erro or "Falha na reprodução."])
    resultado_cli = subprocess.run(comando, capture_output=True, text=True, env=os.environ.copy())
    if resultado_cli.returncode != 0:
        detalhe = (resultado_cli.stderr or resultado_cli.stdout or "Falha ao registrar o aviso.").strip()
        print(f"erro={detalhe}", flush=True)
        return False
    return True


class AtualizacaoAgenda:
    """Consulta a agenda no início e, depois, no intervalo devolvido pela CLI."""

    def __init__(self, dominio: str, relogio=None, sincronizar=None, emitir=None) -> None:
        self.dominio = dominio
        self._relogio = relogio or time.time
        self._sincronizar = sincronizar or (lambda: sincronizar_cli(dominio))
        self._emitir = emitir or (lambda linha: print(linha, flush=True))
        self._proxima = 0.0
        self._avisou = False

    def consultar(self) -> None:
        if self.dominio != "imex":
            return
        agora = float(self._relogio())
        if agora < self._proxima:
            return
        try:
            resultado = self._sincronizar()
        except Exception:
            resultado = {"stale": True, "proximaConsultaSegundos": 300}
        if not isinstance(resultado, dict):
            resultado = {"stale": True, "proximaConsultaSegundos": 300}
        espera = float(resultado.get("proximaConsultaSegundos") or 3600)
        self._proxima = float(self._relogio()) + max(espera, 1)
        if resultado.get("stale"):
            if not self._avisou:
                self._emitir("agenda=desatualizada")
                self._avisou = True
        else:
            self._avisou = False


def sincronizar_cli(dominio: str) -> dict[str, object]:
    cli = Path(__file__).resolve().parents[2] / "dist" / "src" / "cli" / "main.js"
    if not cli.is_file():
        return {"stale": True, "proximaConsultaSegundos": 300}
    resultado = subprocess.run(
        ["node", "--disable-warning=ExperimentalWarning", str(cli), "voz", "avisos", "--dominio", dominio],
        capture_output=True,
        text=True,
        env=os.environ.copy(),
    )
    if resultado.returncode != 0:
        return {"stale": True, "proximaConsultaSegundos": 300}
    try:
        corpo = json.loads(resultado.stdout)
    except json.JSONDecodeError:
        return {"stale": True, "proximaConsultaSegundos": 300}
    return corpo if isinstance(corpo, dict) else {"stale": True, "proximaConsultaSegundos": 300}


def diretorio_dados() -> Path:
    override = os.environ.get("MOAH_DATA_DIR", "").strip()
    if override:
        return Path(override).expanduser().resolve()
    xdg = os.environ.get("XDG_DATA_HOME", "").strip()
    if xdg:
        return Path(xdg).expanduser().resolve() / "moah"
    return Path.home() / ".local" / "share" / "moah"


def _js_round(value: float) -> int:
    return int(value + 0.5) if value >= 0 else int(value - 0.5)


def _instante(valor: str) -> datetime | None:
    texto = valor.strip()
    if not texto:
        return None
    if texto.endswith("Z"):
        texto = f"{texto[:-1]}+00:00"
    try:
        instante = datetime.fromisoformat(texto)
    except ValueError:
        return None
    if instante.tzinfo is None:
        instante = instante.replace(tzinfo=timezone.utc)
    return instante.astimezone(timezone.utc)


def testar_atualizacao() -> None:
    chamadas: list[int] = []
    linhas: list[str] = []
    relogio = {"t": 1_000.0}

    def sincronizar() -> dict[str, object]:
        chamadas.append(1)
        return {"stale": False, "proximaConsultaSegundos": 3600}

    agenda = AtualizacaoAgenda("imex", relogio=lambda: relogio["t"], sincronizar=sincronizar, emitir=linhas.append)
    agenda.consultar()
    agenda.consultar()
    relogio["t"] = 4_599.0
    agenda.consultar()
    assert chamadas == [1]
    relogio["t"] = 4_600.0
    agenda.consultar()
    assert chamadas == [1, 1]
    pessoal = AtualizacaoAgenda("pessoal", relogio=lambda: relogio["t"], sincronizar=sincronizar, emitir=linhas.append)
    pessoal.consultar()
    assert chamadas == [1, 1]

    def falha() -> dict[str, object]:
        chamadas.append(2)
        return {"stale": True, "proximaConsultaSegundos": 300}

    relogio["t"] = 10_000.0
    atrasada = AtualizacaoAgenda("imex", relogio=lambda: relogio["t"], sincronizar=falha, emitir=linhas.append)
    atrasada.consultar()
    atrasada.consultar()
    relogio["t"] = 10_299.0
    atrasada.consultar()
    assert linhas == ["agenda=desatualizada"]
    assert chamadas.count(2) == 1


if __name__ == "__main__":
    assert frase_aviso_agenda("Daily", 10 * 60 * 1000) == "Airton, sua reunião Daily começa daqui a 10 minutos."
    assert frase_aviso_agenda("Daily", 0) is None
    testar_atualizacao()
    print("ok")
