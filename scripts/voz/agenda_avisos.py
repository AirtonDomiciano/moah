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


def frase_do_item(item: dict[str, str], agora: datetime) -> str | None:
    modo = item.get("modo") or "antecedencia"
    titulo = item.get("title") or ""
    quando = (item.get("when") or "").strip()
    link = (item.get("link") or "").strip()
    inicio = _instante(item.get("start") or "")
    if inicio is None:
        return None
    sufixo = " O link está na notificação." if link else ""
    if modo in {"inicio", "atraso", "repeticao", "adiamento"}:
        minutos = _js_round((agora - inicio).total_seconds() / 60)
        nome = f"{titulo} das {quando}" if quando else titulo
        if minutos < 1:
            return f"Airton, sua reunião {nome} começou. Você vai participar?{sufixo}"
        ha = "há 1 minuto" if minutos == 1 else f"há {minutos} minutos"
        return f"Airton, a reunião {nome} começou {ha}. Você já entrou?{sufixo}"
    if inicio <= agora:
        return None
    base = frase_aviso_agenda(titulo, (inicio - agora).total_seconds() * 1000)
    if base is None:
        return None
    if quando and quando != "o dia inteiro":
        base = base[:-1] + f", às {quando}."
    return base + sufixo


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


def acompanhando(banco: Path) -> bool:
    arquivo = banco.parent / "agenda" / "acompanhar.json"
    if not arquivo.is_file():
        return False
    try:
        dados = json.loads(arquivo.read_text(encoding="utf-8"))
        em = _instante(str(dados.get("em") or ""))
    except (OSError, json.JSONDecodeError):
        return False
    if em is None:
        return False
    return (datetime.now(timezone.utc) - em).total_seconds() <= 8


def pedido_ceder(banco: Path | None = None) -> bool:
    arquivo = (banco or diretorio_dados()) / "agenda" / "ceder.json"
    return arquivo.is_file()


def fala_em_curso(banco: Path | None = None) -> bool:
    arquivo = (banco or diretorio_dados()) / "agenda" / "falando.json"
    if not arquivo.is_file():
        return False
    try:
        idade = time.time() - arquivo.stat().st_mtime
    except OSError:
        return False
    return idade < 120


def marcar_escuta(banco: Path | None = None) -> None:
    pasta = (banco or diretorio_dados()) / "agenda"
    try:
        pasta.mkdir(parents=True, exist_ok=True)
        (pasta / "escuta.json").write_text("{}\n", encoding="utf-8")
    except OSError:
        return


def limpar_escuta(banco: Path | None = None) -> None:
    arquivo = (banco or diretorio_dados()) / "agenda" / "escuta.json"
    try:
        arquivo.unlink(missing_ok=True)
    except OSError:
        return


def esperar_fim_da_fala(banco: Path | None = None, limite: float = 30) -> None:
    fim = time.monotonic() + limite
    while time.monotonic() < fim and (fala_em_curso(banco) or pedido_ceder(banco)):
        time.sleep(0.1)


def proximo_aviso(
    agora: datetime | None = None,
    banco: Path | None = None,
    dominio: str = "imex",
) -> dict[str, str] | None:
    caminho = banco or (diretorio_dados() / "moah.sqlite")
    if not caminho.is_file():
        return None
    if acompanhando(caminho):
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
            vencidos.append(
                (
                    disparo,
                    str(identificador),
                    str(payload.get("title") or ""),
                    inicio,
                    str(payload.get("eventId") or ""),
                    str(payload.get("modo") or "antecedencia"),
                    str(payload.get("when") or ""),
                    str(payload.get("link") or ""),
                )
            )
    if not vencidos:
        return None
    vencidos.sort()
    disparo, identificador, titulo, inicio, evento, modo, quando, link = vencidos[0]
    return {
        "kind": "aviso_agenda",
        "id": identificador,
        "title": titulo,
        "start": inicio,
        "fireAt": disparo,
        "eventId": evento,
        "modo": modo,
        "when": quando,
        "link": link,
    }


def anunciar_aviso_agenda(destino: str, item: dict[str, str], agora: datetime, falar=None, registrar=None) -> bool:
    reproduzir = falar_seguro if falar is None else falar
    gravar = registrar_aviso if registrar is None else registrar
    texto = frase_do_item(item, agora)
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
