"""Saudação → captura do pedido → STT → execução (um turno por confirmação)."""

from __future__ import annotations

import json
import os
import sys
import subprocess
import tempfile
import time
from pathlib import Path

import numpy as np

from audio_metricas import pipeline_ponto, salvar_wav_com_metricas
from eventos_voz import console_enxuto, emitir_estado, emitir_linha, emitir_tempos, ms_desde
from observabilidade import encerrar_turno, iniciar_turno, observar
from janela_pedido import JanelaPedido, LimitesPedido, decidir
from pcm_pipewire import fechar_captura, ler_quadro, tem_fala
from pedido_cli import consultar_pedido
from presenca_fala import avaliar_presenca
from sintese_pipewire import falar_seguro
from stt_remoto import transcrever_pedido


def _audio_tem_fala(amostras: np.ndarray) -> bool:
    """Presença de fala no pedido. Reusa o critério do clipe de confirmação."""
    return bool(amostras.size) and avaliar_presenca(amostras).fala


def capturar_pedido(
    captura: subprocess.Popen[bytes],
    limites: LimitesPedido,
    pico_fala: float,
    *,
    pre_cauda: np.ndarray | None = None,
    interromper=None,
) -> tuple[np.ndarray, str, object | None]:
    inicio = time.monotonic()
    janela = JanelaPedido(inicio=inicio)
    blocos: list[np.ndarray] = []
    # A cauda é anterior à saudação e permanece no áudio. Pico (fim da chamada
    # ou ruído) não inicia o pedido; só presença de fala arma o silêncio.
    if pre_cauda is not None and pre_cauda.size:
        blocos.append(pre_cauda.copy())
        if _audio_tem_fala(pre_cauda):
            janela.viu_fala = True
            janela.ultimo_fala = inicio
    vivo = np.zeros(0, dtype=np.int16)
    motivo = "interrupcao"
    lidos = 0
    while True:
        lidos += 1
        if interromper is not None and (lidos == 1 or lidos % 8 == 0):
            efeito = interromper()
            if efeito is not None and getattr(efeito, "acao", "manter") != "manter":
                return np.zeros(0, dtype=np.int16), "entrada", efeito
        quadro = ler_quadro(captura)
        agora = time.monotonic()
        if quadro is None:
            if interromper is not None:
                efeito = interromper()
                if efeito is not None and getattr(efeito, "acao", "manter") != "manter":
                    return np.zeros(0, dtype=np.int16), "entrada", efeito
            break
        copia = quadro.copy()
        blocos.append(copia)
        vivo = np.concatenate((vivo, copia))
        fala = tem_fala(copia, pico_fala)
        if fala and not janela.viu_fala:
            fala = _audio_tem_fala(vivo)
        decisao = decidir(janela, agora, fala, limites)
        if decisao is not None:
            motivo = decisao
            break
    if not blocos:
        return np.zeros(0, dtype=np.int16), motivo, None
    return np.concatenate(blocos), motivo, None


def ouvir_texto(obter_stt, amostras: np.ndarray, tempos: dict[str, int]) -> tuple[str, str | None]:
    trabalhador = obter_stt()
    if trabalhador is None:
        tempos["transcricaoMs"] = 0
        return "", "A transcrição não está disponível."
    t0 = time.perf_counter()
    try:
        return transcrever_pedido(trabalhador, amostras), None
    except Exception as exc:
        return "", str(exc).strip() or "Falha na transcrição."
    finally:
        tempos["transcricaoMs"] = ms_desde(t0)


def _aviso(mensagem: str) -> None:
    if console_enxuto():
        emitir_linha("erro", mensagem)
    else:
        print(mensagem, flush=True)


def falar_etapa(
    destino: str,
    fala: str,
    fase: str,
    tempos: dict[str, int],
    chave: str,
    pico: float,
    acertos: int,
    *,
    transcricao: str | None = None,
) -> None:
    emitir_estado(
        "falando" if fase == "falando" else fase,
        microfone="liberado",
        pico=pico,
        acertos=acertos,
        texto=transcricao,
    )
    t0 = time.perf_counter()
    erro = falar_seguro(destino, fala)
    tempos[chave] = ms_desde(t0)
    if erro is not None:
        _aviso(f"Falha na síntese: {erro}")


def conduzir_pedido(
    *,
    destino: str,
    abrir,
    limites: LimitesPedido,
    pico_fala: float,
    obter_stt,
    pico: float,
    acertos: int,
    score: float,
    tempos: dict[str, int],
    modelo: str | None = None,
    limiar: float | None = None,
    pre_cauda: np.ndarray | None = None,
    voz_dir: Path | None = None,
    salvar_wavs: bool = False,
    imprimir_pipeline: bool = False,
    dominio: str = "pessoal",
    ao_entrar_fase=None,
    interromper=None,
    ao_trocar_entrada=None,
) -> None:
    captura: subprocess.Popen[bytes] | None = None
    descritor, nome_dialogo = tempfile.mkstemp(prefix="moah-dialogo-", suffix=".json")
    os.close(descritor)
    dialogo = Path(nome_dialogo)

    def entrar(nome: str) -> None:
        if ao_entrar_fase is not None:
            ao_entrar_fase(nome)

    def voltar_a_espera(texto_turno: str | None = None) -> None:
        emitir_tempos(tempos)
        emitir_estado(
            "aguardando",
            microfone="liberado",
            pico=pico,
            acertos=acertos,
            texto=texto_turno,
        )

    try:
        emitir_estado(
            "saudacao",
            microfone="liberado",
            pico=pico,
            score=score,
            acertos=acertos,
            modelo=modelo,
            limiar=limiar,
        )
        pipeline_ponto("saudacao_inicio", imprimir=imprimir_pipeline, destino=destino)
        entrar("saudacao")
        t_saudacao = time.perf_counter()
        erro_saudacao = falar_seguro(destino, "Opa, Airton! Pode falar.")
        tempos["saudacaoMs"] = ms_desde(t_saudacao)
        observar(
            "speech.synthesize",
            etapa="greeting",
            status="error" if erro_saudacao is not None else "success",
            resultado="greeting",
            duracao_ms=tempos["saudacaoMs"],
            categoria="falha_inferencia" if erro_saudacao is not None else None,
        )
        if erro_saudacao is not None:
            _aviso(f"Falha na saudação: {erro_saudacao}")
            voltar_a_espera()
            return
        cauda = pre_cauda
        while True:
            encerrar_turno()
            iniciar_turno(dominio)
            pipeline_ponto("captura_pedido_reaberta", imprimir=imprimir_pipeline, origem="microfone")
            entrar("captura")
            emitir_estado("ouvindo", microfone="retido", pico=pico, acertos=acertos, score=score)
            captura = abrir()
            if captura is None:
                voltar_a_espera()
                return
            t_pedido = time.perf_counter()
            amostras, motivo, efeito_entrada = capturar_pedido(
                captura,
                limites,
                pico_fala,
                pre_cauda=cauda,
                interromper=interromper,
            )
            tempos["escutaMs"] = ms_desde(t_pedido)
            observar("audio.capture", etapa="capture", status="success", duracao_ms=tempos["escutaMs"], dominio=dominio)
            fechar_captura(captura)
            captura = None
            cauda_usada = cauda
            cauda = None
            if motivo == "entrada":
                for linha in getattr(efeito_entrada, "linhas", ()):
                    print(linha, flush=True)
                if ao_trocar_entrada is not None:
                    ao_trocar_entrada(efeito_entrada)
                voltar_a_espera()
                return
            tem_pedido = _audio_tem_fala(amostras)
            if not console_enxuto():
                print(
                    f"pedido motivo={motivo} amostras={amostras.size} "
                    f"presenca={'fala' if tem_pedido else 'sem_fala'}",
                    flush=True,
                )
            maximo = None if limites.maximo_s == float("inf") else limites.maximo_s
            pipeline_ponto(
                "pedido_capturado",
                amostras=amostras,
                imprimir=imprimir_pipeline,
                motivoEncerramento=motivo,
                limites={
                    "esperaS": limites.espera_s,
                    "silencioS": limites.silencio_s,
                    "maximoS": maximo,
                    "picoFala": pico_fala,
                },
                caudaPreAmostras=int(cauda_usada.size) if cauda_usada is not None else 0,
            )
            if salvar_wavs and voz_dir is not None:
                caminho_ped, meta_ped = salvar_wav_com_metricas(
                    voz_dir,
                    "pedido-stt",
                    "pedido",
                    amostras,
                    extras={
                        "motivoEncerramento": motivo,
                        "caudaPreAmostras": int(cauda_usada.size) if cauda_usada is not None else 0,
                    },
                )
                print(f"diagnostico wav pedido-stt={caminho_ped} meta={meta_ped.get('metricas')}", flush=True)
            if not tem_pedido:
                observar("audio.silence", etapa="silence", status="success", resultado="silence", duracao_ms=tempos["escutaMs"])
                # Inatividade da sessão: sem aviso falado. Ruído não chega aqui como fala.
                voltar_a_espera()
                return
            inicio_resposta = time.perf_counter()
            tempos["execucaoMs"] = tempos["falaMs"] = 0
            entrar("transcricao")
            emitir_estado("transcrevendo", microfone="liberado", pico=pico, acertos=acertos, score=score)
            pipeline_ponto("stt_entrada", amostras=amostras, imprimir=imprimir_pipeline)
            texto, erro_stt = ouvir_texto(obter_stt, amostras, tempos)
            observar(
                "speech.transcribe",
                etapa="transcribe",
                status="error" if erro_stt is not None else "success",
                duracao_ms=tempos.get("transcricaoMs", 0),
                categoria="falha_inferencia" if erro_stt is not None else None,
            )
            pipeline_ponto("stt_saida", imprimir=imprimir_pipeline, texto=texto, erro=erro_stt)
            if not console_enxuto():
                print(
                    f"diagnostico stt etapa=pedido texto={texto!r} erro={erro_stt!r} "
                    f"encaminhaConsulta={'sim' if texto.strip() and erro_stt is None else 'nao'}",
                    flush=True,
                )
            del amostras
            if texto and console_enxuto():
                emitir_linha("pedido", texto)
            elif texto:
                print(texto, flush=True)
            if erro_stt is not None:
                _aviso(erro_stt)
                if console_enxuto():
                    emitir_linha("resultado", "Não consegui transcrever.")
                entrar("resposta")
                falar_etapa(destino, "Não consegui transcrever.", "falando", tempos, "falaMs", pico, acertos)
                continue
            if not texto.strip():
                if console_enxuto():
                    emitir_linha("resultado", "Não ouvi o pedido.")
                entrar("resposta")
                falar_etapa(destino, "Não ouvi o pedido.", "falando", tempos, "falaMs", pico, acertos)
                continue
            pipeline_ponto("execucao_entrada", imprimir=imprimir_pipeline, texto=texto)
            entrar("execucao")
            emitir_estado("executando", microfone="liberado", pico=pico, acertos=acertos, texto=texto, score=score)
            t_exec = time.perf_counter()
            falar, erro_consulta, encerrar = consultar_pedido(texto, dominio, dialogo)
            tempos["execucaoMs"] = ms_desde(t_exec)
            observar(
                "voice.dispatch",
                etapa="execute",
                status="error" if erro_consulta is not None else "success",
                duracao_ms=tempos["execucaoMs"],
                categoria="falha_inferencia" if erro_consulta is not None else None,
                dominio=dominio,
            )
            if erro_consulta is not None:
                _aviso(erro_consulta)
                if not falar:
                    falar = "Não consegui consultar o pedido."
                    if console_enxuto():
                        emitir_linha("resultado", falar)

            if falar:
                entrar("resposta")
                falar_etapa(destino,falar,"falando",tempos,"falaMs",pico,acertos,transcricao=texto)
                observar("speech.synthesize", etapa="synthesize", status="success", resultado="reply", duracao_ms=tempos.get("falaMs", 0))

            if os.environ.get("MOAH_DIALOGUE_DIAGNOSTICS") == "1":
                print(json.dumps({
                    "evento": "turno_voz", "transcricaoMs": tempos["transcricaoMs"],
                    "cliMs": tempos["execucaoMs"], "falaMs": tempos["falaMs"],
                    "totalMs": ms_desde(inicio_resposta),
                }), file=sys.stderr, flush=True)
                
            if encerrar:
                voltar_a_espera(texto)
                return
    finally:
        encerrar_turno()
        fechar_captura(captura)
        dialogo.unlink(missing_ok=True)
        entrar("espera")