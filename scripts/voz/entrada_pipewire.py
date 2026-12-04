"""Escolha do microfone pelo PipeWire, sem guardar id numérico.

A entrada padrão é `default.audio.source`. O alvo do `pw-record` é `node.name`.
Monitores (`*.monitor`) não são microfone. A saída de áudio não é decidida aqui.
"""

from __future__ import annotations

import json
import re
import subprocess
import time
from dataclasses import dataclass

MODOS = ("padrao", "jbl", "camera")
PADROES = {
    "jbl": re.compile(r"JBL Quantum 360", re.IGNORECASE),
    "camera": re.compile(r"REDRAGON Live Camera Analog", re.IGNORECASE),
}


@dataclass(frozen=True)
class Fonte:
    nome: str
    descricao: str


@dataclass(frozen=True)
class Inventario:
    fontes: tuple[Fonte, ...]
    padrao: str | None
    erro: str | None = None
    monitor: bool = False


@dataclass(frozen=True)
class EstadoCaptura:
    fonte: Fonte | None = None
    avisou_ausencia: bool = False


@dataclass(frozen=True)
class Efeito:
    estado: EstadoCaptura
    acao: str
    linhas: tuple[str, ...]
    limpar: bool
    encerrar: bool = False


def ler_pw_dump() -> str:
    processo = subprocess.run(
        ["pw-dump"],
        check=False,
        capture_output=True,
        text=True,
        timeout=3,
    )
    if processo.returncode != 0:
        detalhe = processo.stderr.strip() or "pw-dump falhou"
        raise RuntimeError(detalhe)
    return processo.stdout


def analisar_pw_dump(texto: str) -> Inventario:
    try:
        bruto = json.loads(texto)
    except json.JSONDecodeError as exc:
        raise RuntimeError("pw-dump não devolveu JSON.") from exc
    if not isinstance(bruto, list):
        raise RuntimeError("pw-dump não devolveu uma lista.")
    fontes: list[Fonte] = []
    padrao: str | None = None
    monitor = False
    for objeto in bruto:
        if not isinstance(objeto, dict):
            continue
        nome_padrao = _padrao_do_objeto(objeto)
        if nome_padrao is not None:
            if nome_padrao.endswith(".monitor"):
                monitor = True
                padrao = None
            else:
                padrao = nome_padrao
                monitor = False
        fonte = _fonte_do_objeto(objeto)
        if fonte is not None:
            fontes.append(fonte)
    nomes = {fonte.nome for fonte in fontes}
    if padrao is not None and padrao not in nomes:
        padrao = None
    return Inventario(tuple(fontes), padrao, None, monitor)


def escolher(inventario: Inventario, modo: str) -> tuple[Fonte | None, str]:
    if modo == "padrao":
        if inventario.erro and inventario.padrao is None:
            return None, inventario.erro
        if inventario.monitor and inventario.padrao is None:
            return None, "monitor"
        if inventario.padrao is None:
            return None, "ausente"
        for fonte in inventario.fontes:
            if fonte.nome == inventario.padrao:
                return fonte, "padrao"
        return None, "ausente"
    padrao = PADROES.get(modo)
    if padrao is None:
        raise ValueError(f"Seleção desconhecida: {modo}")
    achados = [
        fonte
        for fonte in inventario.fontes
        if padrao.search(fonte.descricao) or padrao.search(fonte.nome.replace("_", " "))
    ]
    if not achados:
        return None, "explicita_ausente"
    if len(achados) > 1:
        return None, "ambiguo"
    return achados[0], "explicita"


def aplicar_entrada(
    estado: EstadoCaptura,
    inventario: Inventario,
    modo: str,
    parcial: str | None,
) -> Efeito:
    fonte, motivo = escolher(inventario, modo)
    if fonte is None:
        if estado.avisou_ausencia and estado.fonte is None:
            return Efeito(estado, "aguardar", (), False)
        linhas = [linha_ausente(modo, motivo)]
        limpar = False
        if estado.fonte is not None or parcial in {"candidato", "pedido"}:
            anterior = estado.fonte or Fonte("ausente", "ausente")
            linhas.append(linha_descarte(parcial, _motivo_ausencia(motivo), anterior, None))
            limpar = True
        return Efeito(EstadoCaptura(None, True), "aguardar", tuple(linhas), limpar)
    if estado.fonte is not None and estado.fonte.nome == fonte.nome:
        return Efeito(EstadoCaptura(fonte, False), "manter", (), False)
    anterior = estado.fonte
    if anterior is None:
        anuncio = "reconectada" if estado.avisou_ausencia else motivo
        return Efeito(
            EstadoCaptura(fonte, False),
            "abrir",
            (linha_entrada(fonte, modo, anuncio, None),),
            True,
        )
    troca = "padrao_alterado" if modo == "padrao" else "explicita"
    return Efeito(
        EstadoCaptura(fonte, False),
        "trocar",
        (
            linha_entrada(fonte, modo, troca, anterior),
            linha_descarte(parcial, "entrada_trocada", anterior, fonte),
        ),
        True,
    )


class ObservadorEntrada:
    """Relê o PipeWire no intervalo e aplica uma entrada por vez."""

    def __init__(
        self,
        modo: str,
        ler=None,
        relogio=None,
        intervalo: float = 0.6,
    ) -> None:
        if modo not in MODOS:
            raise ValueError(f"Seleção desconhecida: {modo}")
        self.modo = modo
        self._ler = ler or ler_pw_dump
        self._relogio = relogio or time.monotonic
        self._intervalo = intervalo
        self._proxima = 0.0
        self._inventario: Inventario | None = None
        self.estado = EstadoCaptura()

    def consultar(self, parcial: str | None = None) -> Efeito:
        agora = self._relogio()
        if self._inventario is None or agora >= self._proxima:
            self._proxima = agora + self._intervalo
            try:
                self._inventario = analisar_pw_dump(self._ler())
            except (OSError, RuntimeError, subprocess.TimeoutExpired):
                if self._inventario is None:
                    self._inventario = Inventario((), None, "leitura", False)
        assert self._inventario is not None
        efeito = aplicar_entrada(self.estado, self._inventario, self.modo, parcial)
        self.estado = efeito.estado
        return efeito


def aguardar_fonte(modo: str, ler=None, dormir=None) -> Fonte:
    """Espera uma entrada. Não encerra enquanto ela não aparecer."""
    observador = ObservadorEntrada(modo, ler=ler, intervalo=0)
    pausa = dormir or (lambda: time.sleep(0.5))
    while True:
        efeito = observador.consultar(None)
        for linha in efeito.linhas:
            print(linha, flush=True)
        if efeito.encerrar:
            raise RuntimeError("A espera da entrada não encerra o processo.")
        if efeito.estado.fonte is not None:
            return efeito.estado.fonte
        pausa()


def linha_entrada(fonte: Fonte, modo: str, motivo: str, anterior: Fonte | None) -> str:
    texto = f"entrada={fonte.descricao} node={fonte.nome} {_modo_txt(modo)}"
    if motivo == "padrao_alterado" and anterior is not None:
        return f"{texto} motivo=padrao_alterado anterior={anterior.descricao}"
    if motivo == "explicita" and anterior is not None:
        return f"{texto} motivo=explicita anterior={anterior.descricao}"
    if motivo == "reconectada":
        return f"{texto} motivo=reconectada"
    return texto


def linha_ausente(modo: str, motivo: str) -> str:
    if modo == "padrao":
        if motivo == "ausente":
            return "entrada=ausente modo=padrao"
        return f"entrada=ausente modo=padrao motivo={motivo}"
    return f"entrada=ausente modo=explicita escolha={modo} motivo={motivo}"


def linha_descarte(parcial: str | None, motivo: str, anterior: Fonte, atual: Fonte | None) -> str:
    if parcial == "candidato":
        etapa, verbo = "candidato", "descartado"
    elif parcial == "pedido":
        etapa, verbo = "pedido", "descartado"
    else:
        etapa, verbo = "escuta", "reiniciada"
    destino = atual.descricao if atual is not None else "ausente"
    return f"{etapa} {verbo} motivo={motivo} anterior={anterior.descricao} atual={destino}"


def _modo_txt(modo: str) -> str:
    if modo == "padrao":
        return "modo=padrao"
    return f"modo=explicita escolha={modo}"


def _motivo_ausencia(motivo: str) -> str:
    if motivo == "leitura":
        return "leitura"
    return "entrada_ausente"


def _padrao_do_objeto(objeto: dict) -> str | None:
    if objeto.get("type") != "PipeWire:Interface:Metadata":
        return None
    props = objeto.get("props")
    if not isinstance(props, dict) or props.get("metadata.name") != "default":
        return None
    metadados = objeto.get("metadata")
    if not isinstance(metadados, list):
        return None
    for item in metadados:
        if not isinstance(item, dict) or item.get("key") != "default.audio.source":
            continue
        valor = item.get("value")
        if isinstance(valor, str):
            try:
                valor = json.loads(valor)
            except json.JSONDecodeError:
                return None
        if isinstance(valor, dict):
            nome = valor.get("name")
            if isinstance(nome, str) and nome.strip():
                return nome.strip()
    return None


def _fonte_do_objeto(objeto: dict) -> Fonte | None:
    if objeto.get("type") != "PipeWire:Interface:Node":
        return None
    info = objeto.get("info") if isinstance(objeto.get("info"), dict) else {}
    props = info.get("props") if isinstance(info, dict) and isinstance(info.get("props"), dict) else None
    if props is None and isinstance(objeto.get("props"), dict):
        props = objeto["props"]
    if not isinstance(props, dict):
        return None
    classe = str(props.get("media.class") or "")
    if not classe.startswith("Audio/Source"):
        return None
    nome = str(props.get("node.name") or "").strip()
    if not nome or nome.endswith(".monitor"):
        return None
    descricao = str(props.get("node.description") or nome).strip()
    return Fonte(nome, descricao)
