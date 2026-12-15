"""Diagnóstico da ponte CLI: não abre microfone nem depende do runtime privado.
Requer as dependências Python já importadas pela ponte de voz.
"""
import io
import json
import unittest
from contextlib import redirect_stderr
from unittest.mock import patch

from pedido_cli import _publicar_diagnostico


class DiagnosticoModelo(unittest.TestCase):
    def test_falha_chega_sem_flag_e_remove_payload_privado(self):
        event = {"evento": "dialogo", "origem": "deterministico", "decisao": "degradado", "categoria": "conexao", "prompt": "SEGREDO", "endpoint": "http://segredo", "authorization": "TOKEN"}
        output = io.StringIO()
        with patch.dict("os.environ", {}, clear=True), redirect_stderr(output):
            _publicar_diagnostico(json.dumps(event))
        safe = json.loads(output.getvalue())
        self.assertEqual(safe["categoria"], "conexao")
        self.assertNotIn("SEGREDO", output.getvalue())
        self.assertNotIn("TOKEN", output.getvalue())
        self.assertNotIn("endpoint", safe)

    def test_ponte_preserva_codigo_e_tempos(self):
        event = {"evento": "dialogo", "origem": "modelo", "decisao": "degradado",
                 "categoria": "conexao", "codigoTransporte": "ECONNRESET", "confirmacao": False,
                 "interpretacaoMs": 15, "execucaoMs": 1, "intencao": "esclarecer", "contexto": "pessoal"}
        output = io.StringIO()
        with redirect_stderr(output):
            _publicar_diagnostico(json.dumps(event))
        self.assertEqual(json.loads(output.getvalue()), event)

    def test_sucesso_so_aparece_quando_solicitado(self):
        event = json.dumps({"evento": "dialogo", "origem": "modelo", "decisao": "resposta", "categoria": None})
        output = io.StringIO()
        with patch.dict("os.environ", {}, clear=True), redirect_stderr(output):
            _publicar_diagnostico(event)
        self.assertEqual(output.getvalue(), "")
        with patch.dict("os.environ", {"MOAH_DIALOGUE_DIAGNOSTICS": "1"}), redirect_stderr(output):
            _publicar_diagnostico(event)
        self.assertEqual(json.loads(output.getvalue())["origem"], "modelo")

    def test_consulta_de_agenda_fica_e_titulo_nao(self):
        event = {
            "evento": "dialogo",
            "origem": "deterministico",
            "decisao": "pedido",
            "consultaAgenda": "sim",
            "resultadoAgenda": "ok",
            "quantidade": 1,
            "titulo": "Reunião privada",
            "link": "https://meet.example/abc",
            "authorization": "TOKEN",
        }
        output = io.StringIO()
        with patch.dict("os.environ", {"MOAH_DIALOGUE_DIAGNOSTICS": "1"}), redirect_stderr(output):
            _publicar_diagnostico(json.dumps(event))
        safe = json.loads(output.getvalue())
        self.assertEqual(safe["consultaAgenda"], "sim")
        self.assertEqual(safe["resultadoAgenda"], "ok")
        self.assertEqual(safe["quantidade"], 1)
        self.assertNotIn("titulo", safe)
        self.assertNotIn("Reunião privada", output.getvalue())
        self.assertNotIn("TOKEN", output.getvalue())
        self.assertNotIn("meet.example", output.getvalue())


if __name__ == "__main__":
    unittest.main()
