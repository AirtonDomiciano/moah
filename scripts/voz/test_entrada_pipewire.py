"""Seleção de microfone simulada. Não abre PipeWire, JBL nem webcam."""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from entrada_pipewire import ObservadorEntrada, aguardar_fonte

CAMERA = "REDRAGON Live Camera Analog Stereo"
JBL = "JBL Quantum 360 Wireless Mono"
NODE_CAMERA = "alsa_input.usb-REDRAGON_Live_Camera.analog-stereo"
NODE_JBL = "alsa_input.usb-JBL_Quantum_360.mono"
NODE_MONITOR = "alsa_output.pci-hdmi.monitor"


def dump(fontes: list[tuple[str, str, int]], padrao: str | None) -> str:
    objetos: list[dict] = []
    for nome, descricao, identificador in fontes:
        objetos.append(
            {
                "id": identificador,
                "type": "PipeWire:Interface:Node",
                "info": {
                    "props": {
                        "media.class": "Audio/Source",
                        "node.name": nome,
                        "node.description": descricao,
                        "object.serial": identificador + 500,
                    }
                },
            }
        )
    valor = {"name": padrao} if padrao else {"name": ""}
    objetos.append(
        {
            "id": 1,
            "type": "PipeWire:Interface:Metadata",
            "props": {"metadata.name": "default"},
            "metadata": [
                {
                    "key": "default.audio.source",
                    "type": "Spa:String:JSON",
                    "value": valor if padrao else json.dumps({"name": ""}),
                }
            ],
        }
    )
    return json.dumps(objetos)


def dump_texto_padrao(nome: str) -> str:
    """O valor da metadata também chega como texto JSON."""
    return json.dumps(
        [
            {
                "id": 70,
                "type": "PipeWire:Interface:Node",
                "info": {
                    "props": {
                        "media.class": "Audio/Source",
                        "node.name": nome,
                        "node.description": CAMERA,
                        "object.serial": 900,
                    }
                },
            },
            {
                "id": 2,
                "type": "PipeWire:Interface:Metadata",
                "props": {"metadata.name": "default"},
                "metadata": [
                    {
                        "key": "default.audio.source",
                        "type": "Spa:String:JSON",
                        "value": json.dumps({"name": nome}),
                    }
                ],
            },
        ]
    )


class _Porta:
    def __init__(self) -> None:
        self.alvo: str | None = None
        self.abertas = 0
        self.pico = 0
        self.historico: list[str | None] = []

    def aplicar(self, efeito) -> None:
        if efeito.acao == "manter":
            self.historico.append(self.alvo)
            return
        if self.abertas:
            self.abertas -= 1
            self.alvo = None
        if efeito.acao in {"abrir", "trocar"} and efeito.estado.fonte is not None:
            if self.abertas:
                raise AssertionError("duas capturas ao mesmo tempo")
            self.abertas = 1
            self.pico = max(self.pico, self.abertas)
            self.alvo = efeito.estado.fonte.nome
        self.historico.append(self.alvo)
        if self.abertas > 1:
            raise AssertionError("mais de uma captura")


def _correr(modo: str, passos: list[tuple[str, str | None]]) -> tuple[list[str], _Porta, bool]:
    fila = [texto for texto, _parcial in passos]
    parcial = [item[1] for item in passos]

    def ler() -> str:
        if not fila:
            raise AssertionError("leitura além dos passos")
        return fila.pop(0)

    observador = ObservadorEntrada(modo, ler=ler, relogio=lambda: 0.0, intervalo=0)
    porta = _Porta()
    linhas: list[str] = []
    encerrou = False
    for etapa in parcial:
        efeito = observador.consultar(etapa)
        if efeito.encerrar:
            encerrou = True
        linhas.extend(efeito.linhas)
        porta.aplicar(efeito)
        if efeito.limpar and efeito.acao == "manter":
            raise AssertionError("manter não limpa detector")
    return linhas, porta, encerrou


def test_padrao_ignora_id_e_nao_escolhe_o_jbl() -> None:
    camera = dump([(NODE_CAMERA, CAMERA, 60), (NODE_JBL, JBL, 62)], NODE_CAMERA)
    outro_id = dump([(NODE_CAMERA, CAMERA, 88), (NODE_JBL, JBL, 91)], NODE_CAMERA)
    linhas, porta, encerrou = _correr("padrao", [(camera, None), (outro_id, None)])
    assert encerrou is False
    assert len(linhas) == 1
    assert f"entrada={CAMERA}" in linhas[0]
    assert f"node={NODE_CAMERA}" in linhas[0]
    assert "modo=padrao" in linhas[0]
    assert "60" not in linhas[0]
    assert "62" not in linhas[0]
    assert porta.alvo == NODE_CAMERA
    assert porta.pico == 1
    assert JBL not in " ".join(linhas)


def test_metadata_em_texto() -> None:
    linhas, porta, _encerrou = _correr("padrao", [(dump_texto_padrao(NODE_CAMERA), None)])
    assert porta.alvo == NODE_CAMERA
    assert CAMERA in linhas[0]


def test_troca_desconexao_e_reconexao() -> None:
    ambos = dump([(NODE_CAMERA, CAMERA, 60), (NODE_JBL, JBL, 62)], NODE_CAMERA)
    jbl = dump([(NODE_CAMERA, CAMERA, 61), (NODE_JBL, JBL, 63)], NODE_JBL)
    vazio = dump([], None)
    volta = dump([(NODE_JBL, JBL, 120)], NODE_JBL)
    linhas, porta, encerrou = _correr(
        "padrao",
        [
            (ambos, None),
            (jbl, "candidato"),
            (vazio, "pedido"),
            (vazio, None),
            (volta, None),
        ],
    )
    assert encerrou is False
    texto = "\n".join(linhas)
    assert "motivo=padrao_alterado" in texto
    assert "candidato descartado motivo=entrada_trocada" in texto
    assert f"anterior={CAMERA}" in texto
    assert "pedido descartado motivo=entrada_ausente" in texto
    assert texto.count("entrada=ausente modo=padrao") == 1
    assert "motivo=reconectada" in texto
    assert porta.alvo == NODE_JBL
    assert porta.pico == 1
    assert porta.abertas == 1
    assert all(item in {None, NODE_CAMERA, NODE_JBL} for item in porta.historico)


def test_explicita_nao_cai_no_padrao() -> None:
    camera = dump([(NODE_CAMERA, CAMERA, 60)], NODE_CAMERA)
    ambos = dump([(NODE_CAMERA, CAMERA, 60), (NODE_JBL, JBL, 62)], NODE_CAMERA)
    sem_jbl = dump([(NODE_CAMERA, CAMERA, 70)], NODE_CAMERA)
    linhas, porta, encerrou = _correr(
        "jbl",
        [(camera, None), (camera, "pedido"), (ambos, None), (sem_jbl, "candidato")],
    )
    assert encerrou is False
    texto = "\n".join(linhas)
    assert "escolha=jbl motivo=explicita_ausente" in texto
    assert f"entrada={CAMERA}" not in texto
    assert f"entrada={JBL}" in texto
    assert "candidato descartado motivo=entrada_ausente" in texto
    assert porta.alvo is None
    assert NODE_CAMERA not in porta.historico


def test_monitor_nao_e_microfone() -> None:
    texto = dump(
        [
            (NODE_MONITOR, "Monitor of HDMI", 40),
            (NODE_CAMERA, CAMERA, 60),
        ],
        NODE_MONITOR,
    )
    linhas, porta, _encerrou = _correr("padrao", [(texto, None)])
    assert porta.alvo is None
    assert linhas == ["entrada=ausente modo=padrao motivo=monitor"]


def test_ambiguo_espera() -> None:
    texto = dump(
        [
            (NODE_JBL, JBL, 62),
            ("alsa_input.usb-JBL_Quantum_360.extra", "JBL Quantum 360 Wireless Mono extra", 63),
        ],
        NODE_JBL,
    )
    linhas, porta, _encerrou = _correr("jbl", [(texto, None)])
    assert porta.alvo is None
    assert "motivo=ambiguo" in linhas[0]


def test_leitura_falha_espera_sem_trocar() -> None:
    def ler() -> str:
        raise OSError("pw-dump ausente")

    observador = ObservadorEntrada("padrao", ler=ler, relogio=lambda: 0.0, intervalo=0)
    primeiro = observador.consultar(None)
    segundo = observador.consultar(None)
    assert primeiro.encerrar is False
    assert primeiro.acao == "aguardar"
    assert "motivo=leitura" in primeiro.linhas[0]
    assert segundo.linhas == ()
    assert observador.estado.fonte is None


def test_espera_retoma_e_explicita_nao_retorna_outra() -> None:
    passos = {"n": 0}
    vazio = dump([], None)
    camera = dump([(NODE_CAMERA, CAMERA, 10)], NODE_CAMERA)

    def ler() -> str:
        return vazio if passos["n"] < 2 else camera

    def dormir() -> None:
        passos["n"] += 1

    fonte = aguardar_fonte("padrao", ler, dormir)
    assert fonte.nome == NODE_CAMERA
    assert passos["n"] >= 2

    chamadas = {"n": 0}

    def ler_jbl() -> str:
        return camera

    def parar() -> None:
        chamadas["n"] += 1
        if chamadas["n"] >= 2:
            raise StopIteration

    try:
        aguardar_fonte("jbl", ler_jbl, parar)
    except StopIteration:
        return
    raise AssertionError("a seleção explícita ausente não podia devolver a câmera")


def test_uma_captura_na_troca() -> None:
    camera = dump([(NODE_CAMERA, CAMERA, 1), (NODE_JBL, JBL, 2)], NODE_CAMERA)
    jbl = dump([(NODE_CAMERA, CAMERA, 3), (NODE_JBL, JBL, 4)], NODE_JBL)
    _linhas, porta, _encerrou = _correr("padrao", [(camera, "pedido"), (jbl, "pedido")])
    assert porta.pico == 1
    assert porta.alvo == NODE_JBL
    assert "pedido descartado" in "\n".join(_linhas)


if __name__ == "__main__":
    test_padrao_ignora_id_e_nao_escolhe_o_jbl()
    test_metadata_em_texto()
    test_troca_desconexao_e_reconexao()
    test_explicita_nao_cai_no_padrao()
    test_monitor_nao_e_microfone()
    test_ambiguo_espera()
    test_leitura_falha_espera_sem_trocar()
    test_espera_retoma_e_explicita_nao_retorna_outra()
    test_uma_captura_na_troca()
    print("ok")
