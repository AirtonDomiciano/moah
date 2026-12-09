"""Sessão falada contínua, sem microfone.

O laço reabre a escuta depois da resposta. A espera de 30 s e o silêncio curto
são os mesmos de janela_pedido.py. Este arquivo não abre o dispositivo.
"""

from __future__ import annotations

import io
import time
from contextlib import redirect_stdout

import numpy as np

import sintese_pipewire
import turno_pedido
from janela_pedido import LimitesPedido
from test_turno_escuta import QUADRO, _Captura, _mudo, _quadros_fala, _ruido


def _fases(saida: str) -> list[str]:
    fases: list[str] = []
    for linha in saida.splitlines():
        if '"fase"' not in linha or not linha.startswith("{"):
            continue
        fase = linha.split('"fase": "', 1)[1].split('"', 1)[0]
        fases.append(fase)
    return fases


def _rodar(
    quadros: list[np.ndarray],
    respostas: dict[str, tuple[str | None, bool]],
    *,
    espera_s: float,
    silencio_s: float,
    pausa_s: float,
    atraso_s: float = 0.0,
) -> tuple[str, list[str], list[str]]:
    falas: list[str] = []
    textos: list[str] = []

    def gravar(_destino: str, fala: str) -> None:
        falas.append(fala)

    fila = list(respostas)

    class _Fila:
        def transcrever_pcm(self, _audio: np.ndarray) -> str:
            if not fila:
                return ""
            texto = fila.pop(0)
            textos.append(texto)
            return texto

    def consultar(texto: str, _dominio: str = "pessoal", _dialogo=None):
        if atraso_s:
            time.sleep(atraso_s)
        fala, encerrar = respostas[texto]
        return fala, None, encerrar

    sintese_pipewire.falar = gravar
    original = turno_pedido.consultar_pedido
    turno_pedido.consultar_pedido = consultar
    fonte = _Captura(list(quadros), pausa_s)
    buffer = io.StringIO()
    try:
        with redirect_stdout(buffer):
            turno_pedido.conduzir_pedido(
                destino="destino-simulado",
                abrir=lambda: fonte,
                limites=LimitesPedido(espera_s=espera_s, silencio_s=silencio_s, maximo_s=float("inf")),
                pico_fala=200,
                obter_stt=lambda: _Fila(),
                pico=0.9,
                acertos=1,
                score=0.9,
                tempos={},
            )
    finally:
        turno_pedido.consultar_pedido = original
    return buffer.getvalue(), falas, textos


def _self_test() -> None:
    pausa = 0.02
    silencio = 0.18
    primeira = _quadros_fala("que horas são")
    segunda = _quadros_fala("abre a porta")
    mudos = [_mudo() for _ in range(12)]
    saida, falas, textos = _rodar(
        [*primeira, *mudos, *segunda, *mudos],
        {
            "que horas são": ("São dez horas.", False),
            "abre a porta": ("Ainda não.", False),
        },
        espera_s=1.2,
        silencio_s=silencio,
        pausa_s=pausa,
    )
    assert textos == ["que horas são", "abre a porta"], textos
    assert falas[0] == "Opa, Airton! Pode falar."
    assert falas[1:] == ["São dez horas.", "Ainda não."], falas
    assert _fases(saida).count("ouvindo") >= 2
    assert "MOAH" not in " ".join(textos)

    # Pausa menor que a espera, depois a frase. O silêncio curto fecha o turno.
    curta = [_mudo() for _ in range(8)]
    saida, falas, textos = _rodar(
        [*curta, *primeira, *mudos],
        {"que horas são": ("São dez horas.", False)},
        espera_s=0.5,
        silencio_s=silencio,
        pausa_s=pausa,
    )
    assert textos == ["que horas são"], textos
    assert "motivo=silencio" in saida

    # Silêncio contínuo encerra sem aviso.
    saida, falas, textos = _rodar(
        [_mudo() for _ in range(20)],
        {},
        espera_s=0.2,
        silencio_s=silencio,
        pausa_s=pausa,
    )
    assert textos == []
    assert falas == ["Opa, Airton! Pode falar."], falas
    assert "motivo=espera" in saida
    assert "Não ouvi o pedido." not in saida

    # Fala iniciada antes do limite e continuada além dele.
    antes = [_mudo() for _ in range(2)]
    saida, _falas, textos = _rodar(
        [*antes, *primeira, *mudos],
        {"que horas são": ("São dez horas.", False)},
        espera_s=0.45,
        silencio_s=silencio,
        pausa_s=pausa,
    )
    assert textos == ["que horas são"], textos
    assert "motivo=silencio" in saida

    # Ruído não chama a transcrição nem adia a espera.
    ruido = _ruido(8 * QUADRO, semente=3)
    quadros_ruido = [ruido[i : i + QUADRO] for i in range(0, ruido.size, QUADRO)]
    saida, falas, textos = _rodar(
        [*quadros_ruido, *[_mudo() for _ in range(16)]],
        {"ruido": ("não deveria", False)},
        espera_s=0.25,
        silencio_s=0.08,
        pausa_s=pausa,
    )
    assert textos == [], textos
    assert falas == ["Opa, Airton! Pode falar."]
    assert "motivo=espera" in saida

    # A execução demorada não conta na espera: a frase seguinte ainda entra.
    saida, falas, textos = _rodar(
        [*primeira, *mudos, *segunda, *mudos],
        {
            "que horas são": ("São dez horas.", False),
            "abre a porta": ("Ainda não.", False),
        },
        espera_s=0.12,
        silencio_s=silencio,
        pausa_s=pausa,
        atraso_s=0.3,
    )
    assert textos == ["que horas são", "abre a porta"], textos
    assert falas[1:] == ["São dez horas.", "Ainda não."]

    # Encerramento explícito fala uma vez e não consome a frase seguinte.
    saida, falas, textos = _rodar(
        [*primeira, *mudos, *segunda, *mudos],
        {
            "que horas são": ("Até depois.", True),
            "abre a porta": ("não deveria", False),
        },
        espera_s=1.2,
        silencio_s=silencio,
        pausa_s=pausa,
    )
    assert textos == ["que horas são"], textos
    assert falas == ["Opa, Airton! Pode falar.", "Até depois."], falas
    assert _fases(saida)[-1] == "aguardando"
    print("ok")


if __name__ == "__main__":
    _self_test()
