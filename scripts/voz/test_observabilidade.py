"""A voz não emite segredo e não fala com o coletor quando a telemetria está desligada."""

from __future__ import annotations

import os
import unittest

from observabilidade import definir_captura, encerrar_turno, habilitada, iniciar_turno, observar, reiniciar


class ObservabilidadeVoz(unittest.TestCase):
    def tearDown(self) -> None:
        os.environ.pop("MOAH_OBSERVABILITY_ENABLED", None)
        os.environ.pop("MOAH_TRACE_ID", None)
        os.environ.pop("MOAH_PARENT_SPAN_ID", None)
        os.environ.pop("MOAH_TURN_ID", None)
        definir_captura(None)
        reiniciar()

    def test_desligada_nao_altera_ambiente(self) -> None:
        os.environ["MOAH_OBSERVABILITY_ENABLED"] = "false"
        antes = dict(os.environ)
        observar("voice.turn", etapa="total", status="success", duracao_ms=10)
        iniciar_turno("pessoal")
        self.assertEqual(os.environ.get("MOAH_TRACE_ID"), antes.get("MOAH_TRACE_ID"))
        self.assertFalse(habilitada())

    def test_nao_grava_fala_nem_segredo(self) -> None:
        os.environ["MOAH_OBSERVABILITY_ENABLED"] = "true"
        capturados: list[dict[str, object]] = []
        definir_captura(capturados)
        reiniciar()
        iniciar_turno("imex")
        observar(
            "speech.transcribe",
            etapa="transcribe",
            status="success",
            duracao_ms=40,
            modelo="qwen3.5:9b",
            provedor="openai-compatible",
        )
        encerrar_turno()
        texto = str(capturados)
        self.assertNotIn("Bearer", texto)
        self.assertNotIn("segredo", texto)
        self.assertNotIn("Que horas", texto)
        self.assertTrue(any(item.get("path") == "/v1/logs" for item in capturados))
        metricas = [item for item in capturados if item.get("path") == "/v1/metrics"]
        self.assertTrue(metricas)
        bruto = str(metricas)
        self.assertNotIn("sessionId", bruto)
        self.assertNotIn("traceId", bruto)
        self.assertIn("moah_voice_transcription_duration_seconds", bruto)


if __name__ == "__main__":
    unittest.main()
