"""Telemetria opcional do pipeline de voz.

Não escreve no stdout nem no stderr. Com a observabilidade desligada,
as funções voltam imediatamente e não alteram o ambiente do processo.
"""

from __future__ import annotations

import json
import os
import re
import threading
import time
import urllib.error
import urllib.request
import uuid
from queue import Empty, Full, Queue
from urllib.parse import urlparse

_EVENTOS = {
    "voice.session",
    "voice.ready",
    "voice.microphone",
    "voice.wake",
    "voice.turn",
    "voice.shutdown",
    "voice.dispatch",
    "audio.capture",
    "audio.silence",
    "speech.transcribe",
    "speech.normalize",
    "speech.synthesize",
    "speech.playback",
}
_DOMINIOS = {"pessoal", "imex", "aluai"}
_STATUS = {"success", "error", "rejected", "blocked", "cancelled", "unavailable"}
_RESULTADOS = {"accepted", "rejected", "success", "error", "silence", "greeting", "reply", "padrao", "jbl", "camera"}
_ETAPAS = {"capture", "transcribe", "interpret", "execute", "synthesize", "wake", "silence", "total", "readiness", "microphone", "greeting", "playback", "normalize"}
_CATEGORIAS = {
    "conexao", "timeout", "autenticacao", "http", "contrato_invalido", "resposta_invalida",
    "modelo_indisponivel", "configuracao_invalida", "falha_inferencia", "cancelado", "outro",
}
_MODELO = re.compile(r"^[A-Za-z0-9._:+-]{1,64}$")
_UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

_fila: Queue[dict[str, object]] = Queue(maxsize=200)
_thread: threading.Thread | None = None
_captura: list[dict[str, object]] | None = None
_sessao = ""
_sessao_span = ""
_turno_span: str | None = None
_turno_inicio = 0.0
_dominio = ""
_inicio_sessao = 0.0
_fechado = False
_trava = threading.Lock()


def habilitada() -> bool:
    return os.environ.get("MOAH_OBSERVABILITY_ENABLED") == "true"


def definir_captura(destino: list[dict[str, object]] | None) -> None:
    """Teste: guarda o OTLP em memória em vez de abrir a rede."""
    global _captura
    _captura = destino


def reiniciar() -> None:
    global _sessao, _sessao_span, _turno_span, _fechado, _thread, _dominio
    _sessao = ""
    _sessao_span = ""
    _turno_span = None
    _dominio = ""
    _fechado = False
    _thread = None


def iniciar_sessao(entrada: str, dominio: str) -> None:
    if not habilitada():
        return
    try:
        _garantir_worker()
        global _sessao, _sessao_span, _inicio_sessao
        _sessao = _uuid_valido(os.environ.get("MOAH_SESSION_ID")) or str(uuid.uuid4())
        _sessao_span = _span()
        _inicio_sessao = time.perf_counter()
        os.environ["MOAH_SESSION_ID"] = _sessao
        observar("voice.session", etapa="total", status="success", dominio=dominio, parent=_sessao_span, proprio=True)
        observar("voice.microphone", etapa="microphone", status="success", resultado=entrada, dominio=dominio)
    except Exception:
        return


def encerrar_sessao() -> None:
    if not habilitada():
        return
    try:
        encerrar_turno()
        duracao = int((time.perf_counter() - _inicio_sessao) * 1000) if _inicio_sessao else 0
        observar("voice.shutdown", etapa="total", status="success", duracao_ms=duracao, parent=None, span=_sessao_span or None)
        _encerrar_worker()
    except Exception:
        return


def iniciar_turno(dominio: str) -> None:
    if not habilitada():
        return
    try:
        global _turno_span, _turno_inicio, _dominio
        _turno_span = _span()
        _turno_inicio = time.perf_counter()
        _dominio = dominio if dominio in _DOMINIOS else ""
        os.environ["MOAH_SESSION_ID"] = _sessao or _uuid_valido(os.environ.get("MOAH_SESSION_ID")) or str(uuid.uuid4())
        os.environ["MOAH_TURN_ID"] = str(uuid.uuid4())
        os.environ["MOAH_TRACE_ID"] = uuid.uuid4().hex
        os.environ["MOAH_PARENT_SPAN_ID"] = _turno_span
    except Exception:
        return


def encerrar_turno() -> None:
    global _turno_span
    if not habilitada() or not _turno_span:
        return
    try:
        duracao = int((time.perf_counter() - _turno_inicio) * 1000)
        span = _turno_span
        _turno_span = None
        observar(
            "voice.turn",
            etapa="total",
            status="success",
            duracao_ms=duracao,
            dominio=_dominio or None,
            span=span,
            parent=_sessao_span or None,
        )
    except Exception:
        return


def observar(
    evento: str,
    *,
    etapa: str | None = None,
    status: str = "success",
    resultado: str | None = None,
    duracao_ms: int | None = None,
    categoria: str | None = None,
    dominio: str | None = None,
    provedor: str | None = None,
    modelo: str | None = None,
    span: str | None = None,
    parent: str | None = None,
    proprio: bool = False,
) -> None:
    if not habilitada() or evento not in _EVENTOS:
        return
    try:
        _garantir_worker()
        agora = time.time_ns()
        trace = _trace_atual()
        span_id = span or _span()
        parent_id = parent if parent is not None else (_turno_span or _sessao_span or None)
        if proprio:
            parent_id = None
            span_id = _sessao_span or span_id
        corpo = {
            "timestamp": time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime()) + f".{int(agora % 1_000_000_000 / 1_000_000):03d}Z",
            "level": "error" if status == "error" else "info",
            "service": _servico(),
            "component": "voice",
            "event": evento,
            "sessionId": _sessao or os.environ.get("MOAH_SESSION_ID") or "",
            "turnId": os.environ.get("MOAH_TURN_ID") or "",
            "traceId": trace,
            "spanId": span_id,
            "parentSpanId": parent_id,
            "status": status if status in _STATUS else "success",
            "stage": etapa if etapa in _ETAPAS else None,
            "result": resultado if resultado in _RESULTADOS else None,
            "durationMs": _ms(duracao_ms),
            "category": categoria if categoria in _CATEGORIAS else ("outro" if categoria else None),
            "domain": dominio if dominio in _DOMINIOS else None,
            "provider": provedor if provedor in {"simulator", "openai-compatible"} else None,
            "model": modelo if modelo and _MODELO.match(modelo) else ("outro" if modelo else None),
            "synthetic": os.environ.get("MOAH_OBSERVABILITY_SYNTHETIC") == "true",
        }
        _enfileirar({"tipo": "log", "nano": agora, "trace": trace, "span": span_id, "parent": parent_id, "corpo": corpo})
        _enfileirar({"tipo": "span", "nano": agora, "trace": trace, "span": span_id, "parent": parent_id, "corpo": corpo})
        _enfileirar({"tipo": "metric", "nano": agora, "corpo": corpo})
    except Exception:
        return


def _enfileirar(item: dict[str, object]) -> None:
    if _captura is not None:
        try:
            _enviar(item)
        except Exception:
            return
        return
    try:
        _fila.put_nowait(item)
    except Full:
        return


def _garantir_worker() -> None:
    global _thread
    with _trava:
        if _thread and _thread.is_alive():
            return
        _thread = threading.Thread(target=_loop, name="moah-observabilidade", daemon=True)
        _thread.start()


def _encerrar_worker() -> None:
    _enfileirar({"tipo": "fim"})
    if _thread:
        _thread.join(0.25)


def _loop() -> None:
    while True:
        try:
            item = _fila.get(timeout=0.2)
        except Empty:
            if _fechado:
                return
            continue
        if item.get("tipo") == "fim":
            return
        try:
            _enviar(item)
        except Exception:
            continue


def _enviar(item: dict[str, object]) -> None:
    tipo = item.get("tipo")
    if tipo == "log":
        payload = _log(item)
        path = "/v1/logs"
    elif tipo == "span":
        payload = _trace(item)
        path = "/v1/traces"
    elif tipo == "metric":
        payload = _metricas(item)
        path = "/v1/metrics"
        if payload is None:
            return
    else:
        return
    if _captura is not None:
        _captura.append({"path": path, "payload": payload})
        return
    endpoint = _endpoint()
    if endpoint is None:
        return
    dados = json.dumps(payload).encode("utf-8")
    pedido = urllib.request.Request(
        endpoint + path,
        data=dados,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(pedido, timeout=0.2) as resposta:
            resposta.read()
    except (urllib.error.URLError, TimeoutError, OSError):
        return


def _log(item: dict[str, object]) -> dict[str, object]:
    corpo = item["corpo"]
    assert isinstance(corpo, dict)
    return {
        "resourceLogs": [{
            "resource": {"attributes": [_texto("service.name", _servico())]},
            "scopeLogs": [{
                "scope": {"name": "moah.voice"},
                "logRecords": [{
                    "timeUnixNano": str(item["nano"]),
                    "severityNumber": 17 if corpo.get("status") == "error" else 9,
                    "severityText": "ERROR" if corpo.get("status") == "error" else "INFO",
                    "body": {"stringValue": json.dumps(corpo, ensure_ascii=False)},
                    "attributes": [
                        _texto("component", "voice"),
                        _texto("level", "error" if corpo.get("status") == "error" else "info"),
                        _texto("loki.attribute.labels", "component,level"),
                    ],
                    "traceId": corpo.get("traceId") or "",
                    "spanId": corpo.get("spanId") or "",
                    "flags": 1,
                }],
            }],
        }],
    }


def _trace(item: dict[str, object]) -> dict[str, object]:
    corpo = item["corpo"]
    assert isinstance(corpo, dict)
    nano = int(item["nano"])
    duracao = int(corpo.get("durationMs") or 0) * 1_000_000
    atributos = [_texto("component", "voice"), _texto("event", str(corpo.get("event")))]
    for chave in ("status", "stage", "result", "category", "domain", "provider", "model"):
        valor = corpo.get(chave)
        if isinstance(valor, str):
            atributos.append(_texto(chave, valor))
    if isinstance(corpo.get("sessionId"), str) and corpo.get("sessionId"):
        atributos.append(_texto("sessionId", str(corpo["sessionId"])))
    if isinstance(corpo.get("turnId"), str) and corpo.get("turnId"):
        atributos.append(_texto("turnId", str(corpo["turnId"])))
    span: dict[str, object] = {
        "traceId": corpo.get("traceId") or "",
        "spanId": corpo.get("spanId") or "",
        "name": corpo.get("event") or "voice.turn",
        "startTimeUnixNano": str(max(0, nano - duracao)),
        "endTimeUnixNano": str(nano),
        "attributes": atributos,
        "status": {"code": 2 if corpo.get("status") == "error" else 1},
    }
    if isinstance(corpo.get("parentSpanId"), str) and corpo.get("parentSpanId"):
        span["parentSpanId"] = corpo["parentSpanId"]
    return {
        "resourceSpans": [{
            "resource": {"attributes": [_texto("service.name", _servico())]},
            "scopeSpans": [{"scope": {"name": "moah.voice"}, "spans": [span]}],
        }],
    }


def _metricas(item: dict[str, object]) -> dict[str, object] | None:
    corpo = item["corpo"]
    assert isinstance(corpo, dict)
    evento = str(corpo.get("event"))
    sintetico = "true" if corpo.get("synthetic") else "false"
    duracao = corpo.get("durationMs")
    segundos = None if not isinstance(duracao, int) else duracao / 1000
    pontos: list[dict[str, object]] = []
    if evento == "voice.session":
        pontos.append(_soma("moah_voice_sessions", 1, {"domain": str(corpo.get("domain") or "none"), "synthetic": sintetico}))
    if evento == "voice.turn":
        pontos.append(_soma("moah_voice_turns", 1, {"status": str(corpo.get("status") or "success"), "synthetic": sintetico}))
        if segundos is not None:
            pontos.append(_histograma("moah_voice_pipeline_duration_seconds", segundos, {"synthetic": sintetico}))
    if evento == "voice.wake":
        pontos.append(_soma("moah_voice_wake_word", 1, {"result": str(corpo.get("result") or "rejected"), "synthetic": sintetico}))
    if evento == "audio.capture" and segundos is not None:
        pontos.append(_histograma("moah_voice_stage_duration_seconds", segundos, {"stage": "capture", "synthetic": sintetico}))
    if evento == "audio.silence" and segundos is not None:
        pontos.append(_histograma("moah_voice_stage_duration_seconds", segundos, {"stage": "silence", "synthetic": sintetico}))
    if evento == "speech.transcribe" and segundos is not None:
        pontos.append(_histograma("moah_voice_transcription_duration_seconds", segundos, {"synthetic": sintetico}))
        pontos.append(_histograma("moah_voice_stage_duration_seconds", segundos, {"stage": "transcribe", "synthetic": sintetico}))
    if evento == "speech.synthesize" and segundos is not None:
        etapa = "greeting" if corpo.get("stage") == "greeting" else "synthesize"
        pontos.append(_histograma("moah_voice_synthesis_duration_seconds", segundos, {"synthetic": sintetico}))
        pontos.append(_histograma("moah_voice_stage_duration_seconds", segundos, {"stage": etapa, "synthetic": sintetico}))
    if evento == "voice.dispatch" and segundos is not None:
        pontos.append(_histograma("moah_voice_stage_duration_seconds", segundos, {"stage": "execute", "synthetic": sintetico}))
    if not pontos:
        return None
    return {
        "resourceMetrics": [{
            "resource": {"attributes": [_texto("service.name", _servico())]},
            "scopeMetrics": [{"scope": {"name": "moah.voice"}, "metrics": pontos}],
        }],
    }


def _soma(nome: str, valor: int, labels: dict[str, str]) -> dict[str, object]:
    return {
        "name": nome,
        "sum": {
            "aggregationTemporality": 1,
            "isMonotonic": True,
            "dataPoints": [{
                "asInt": str(valor),
                "startTimeUnixNano": str(time.time_ns()),
                "timeUnixNano": str(time.time_ns()),
                "attributes": [_texto(chave, item) for chave, item in labels.items()],
            }],
        },
    }


def _histograma(nome: str, valor: float, labels: dict[str, str]) -> dict[str, object]:
    import math
    positivo: dict[str, object]
    if valor <= 0:
        positivo = {"offset": 0, "bucketCounts": []}
        zero = "1"
        escala = 0
    else:
        indice = math.floor(math.log2(valor))
        positivo = {"offset": indice, "bucketCounts": ["1"]}
        zero = "0"
        escala = 0
    return {
        "name": nome,
        "exponentialHistogram": {
            "aggregationTemporality": 1,
            "dataPoints": [{
                "startTimeUnixNano": str(time.time_ns()),
                "timeUnixNano": str(time.time_ns()),
                "count": "1",
                "sum": valor,
                "scale": escala,
                "zeroCount": zero,
                "positive": positivo,
                "attributes": [_texto(chave, item) for chave, item in labels.items()],
            }],
        },
    }


def _texto(chave: str, valor: str) -> dict[str, object]:
    return {"key": chave, "value": {"stringValue": valor}}


def _endpoint() -> str | None:
    bruto = os.environ.get("MOAH_OTEL_ENDPOINT", "http://127.0.0.1:4318").strip().rstrip("/")
    try:
        url = urlparse(bruto)
    except ValueError:
        return None
    if url.scheme not in {"http", "https"} or url.username or url.password:
        return None
    return bruto


def _servico() -> str:
    nome = os.environ.get("MOAH_OTEL_SERVICE_NAME", "moah")
    return nome if re.fullmatch(r"[a-z0-9_-]{1,32}", nome) else "moah"


def _trace_atual() -> str:
    atual = os.environ.get("MOAH_TRACE_ID", "")
    if re.fullmatch(r"[0-9a-f]{32}", atual):
        return atual
    novo = uuid.uuid4().hex
    os.environ["MOAH_TRACE_ID"] = novo
    return novo


def _uuid_valido(valor: str | None) -> str | None:
    if valor and _UUID.match(valor):
        return valor.lower()
    return None


def _span() -> str:
    return uuid.uuid4().hex[:16]


def _ms(valor: int | None) -> int | None:
    if valor is None:
        return None
    try:
        numero = int(valor)
    except (TypeError, ValueError):
        return None
    if numero < 0 or numero > 600_000:
        return None
    return numero
