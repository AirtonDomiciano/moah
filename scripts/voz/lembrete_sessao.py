"""Lembrete local vencido durante a escuta. Não abre microfone."""

from __future__ import annotations

import json
import os
import sqlite3
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path

from agenda_avisos import anunciar_aviso_agenda, proximo_aviso
from eventos_voz import console_enxuto, emitir_estado, emitir_linha
from sintese_pipewire import falar_seguro

FASES_TURNO = frozenset({"saudacao", "captura", "transcricao", "execucao", "resposta"})


class EsperaLembrete:
    """Consulta a fila no máximo uma vez por segundo, só na espera da ativação."""

    def __init__(
        self,
        dominio: str = "pessoal",
        agora=None,
        relogio=None,
        banco: Path | None = None,
    ) -> None:
        self.dominio = dominio
        self.item: dict[str, str] | None = None
        self._ultimo = 0.0
        self._agora = agora or (lambda: datetime.now(timezone.utc))
        self._relogio = relogio or time.monotonic
        self.banco = banco

    def consultar(self) -> bool:
        instante = self._relogio()
        if instante - self._ultimo < 1:
            return False
        self._ultimo = instante
        achado = proximo_fala(agora=self._agora(), banco=self.banco, dominio=self.dominio)
        if achado is None:
            return False
        self.item = achado
        return True


class CoordenacaoLembrete:
    """Adia o aviso até a espera da ativação e descarta o snapshot se a fila mudou."""

    def __init__(
        self,
        dominio: str = "pessoal",
        agora=None,
        relogio=None,
        banco: Path | None = None,
        agenda=None,
    ) -> None:
        self.espera = EsperaLembrete(dominio, agora, relogio, banco)
        self.fase = "espera"
        self._reproduzindo = False
        self.agenda = agenda

    def entrar(self, fase: str) -> None:
        if fase != "espera" and fase not in FASES_TURNO:
            raise ValueError(fase)
        self.fase = fase
        pasta = diretorio_dados() / "agenda"
        try:
            pasta.mkdir(parents=True, exist_ok=True)
            (pasta / "turno.json").write_text(
                json.dumps({"fase": fase, "em": datetime.now(timezone.utc).isoformat()}),
                encoding="utf-8",
            )
        except OSError:
            return

    def consultar(self) -> bool:
        if self.fase != "espera" or self._reproduzindo:
            return False
        if self.agenda is not None:
            self.agenda.consultar()
        return self.espera.consultar()

    def tem_aviso(self) -> bool:
        return self.espera.item is not None

    def anunciar(self, destino: str, falar=None, registrar=None, registrar_aviso=None) -> bool:
        if self.fase != "espera" or self._reproduzindo:
            return False
        previsto = self.espera.item
        if previsto is None:
            return False
        atual = proximo_fala(
            agora=self.espera._agora(),
            banco=self.espera.banco,
            dominio=self.espera.dominio,
        )
        self.espera.item = None
        if atual is None or not _mesmo_aviso(previsto, atual):
            return False
        reproduzir = falar_seguro if falar is None else falar
        self._reproduzindo = True
        try:
            if atual.get("kind") == "aviso_agenda":
                gravar_aviso = registrar_aviso
                return anunciar_aviso_agenda(destino, atual, self.espera._agora(), reproduzir, gravar_aviso)
            gravar = registrar_resultado if registrar is None else registrar
            return anunciar_lembrete(destino, atual, reproduzir, gravar)
        finally:
            self._reproduzindo = False


def frase_lembrete(texto: str) -> str:
    corpo = " ".join(texto.split()).strip(" .")
    if not corpo:
        corpo = "lembrete"
    return f"Está na hora de {corpo}."


def diretorio_dados() -> Path:
    override = os.environ.get("MOAH_DATA_DIR", "").strip()
    if override:
        return Path(override).expanduser().resolve()
    xdg = os.environ.get("XDG_DATA_HOME", "").strip()
    if xdg:
        return Path(xdg).expanduser().resolve() / "moah"
    return Path.home() / ".local" / "share" / "moah"


def proximo_vencido(
    agora: datetime | None = None,
    banco: Path | None = None,
    dominio: str = "pessoal",
) -> dict[str, str] | None:
    caminho = banco or (diretorio_dados() / "moah.sqlite")
    if not caminho.is_file():
        return None
    instante = agora or datetime.now(timezone.utc)
    vencidos: list[tuple[str, str, str, str]] = []
    uri = f"file:{caminho}?mode=ro"
    with sqlite3.connect(uri, uri=True) as conexao:
        linhas = conexao.execute(
            "SELECT id, payload_json FROM jobs WHERE kind = ? AND state = 'pendente'",
            ("lembrete_local",),
        )
        for identificador, bruto in linhas:
            try:
                payload = json.loads(bruto)
            except json.JSONDecodeError:
                continue
            if str(payload.get("domain") or "") != dominio:
                continue
            texto = str(payload.get("texto") or "").strip()
            disparo = str(payload.get("fireAt") or "")
            prazo = _instante(disparo)
            if prazo is None or prazo > instante:
                continue
            recorrente = "sim" if payload.get("recorrente") is True else "nao"
            vencidos.append((disparo, str(identificador), texto, recorrente))
    if not vencidos:
        return None
    vencidos.sort()
    disparo, identificador, texto, recorrente = vencidos[0]
    return {"id": identificador, "texto": texto, "recorrente": recorrente, "fireAt": disparo}


def proximo_fala(
    agora: datetime | None = None,
    banco: Path | None = None,
    dominio: str = "pessoal",
) -> dict[str, str] | None:
    instante = agora or datetime.now(timezone.utc)
    candidatos: list[dict[str, str]] = []
    lembrete = proximo_vencido(agora=instante, banco=banco, dominio=dominio)
    if lembrete is not None:
        candidatos.append({**lembrete, "kind": "lembrete_local"})
    aviso = proximo_aviso(agora=instante, banco=banco, dominio=dominio)
    if aviso is not None:
        candidatos.append(aviso)
    if not candidatos:
        return None
    candidatos.sort(key=lambda item: (item.get("fireAt", ""), item.get("id", "")))
    return candidatos[0]


def _mesmo_aviso(previsto: dict[str, str] | None, atual: dict[str, str] | None) -> bool:
    if previsto is None or atual is None:
        return False
    if previsto.get("kind", "lembrete_local") != atual.get("kind", "lembrete_local"):
        return False
    if atual.get("kind") == "aviso_agenda":
        return (
            previsto.get("id") == atual.get("id")
            and previsto.get("start") == atual.get("start")
            and previsto.get("fireAt") == atual.get("fireAt")
            and previsto.get("title") == atual.get("title")
        )
    return (
        previsto.get("id") == atual.get("id")
        and previsto.get("texto") == atual.get("texto")
        and previsto.get("fireAt") == atual.get("fireAt")
        and previsto.get("recorrente") == atual.get("recorrente")
    )


def registrar_resultado(identificador: str, entregue: bool, erro: str | None = None, recorrente: bool = False) -> bool:
    repo = Path(__file__).resolve().parents[2]
    cli = repo / "dist" / "src" / "cli" / "main.js"
    if not cli.is_file():
        print("erro=Não registrei o lembrete: CLI não compilada.", flush=True)
        return False
    comando = [
        "node",
        "--disable-warning=ExperimentalWarning",
        str(cli),
        "voz",
        "lembrete",
        "--id",
        identificador,
        "--resultado",
        "proxima" if recorrente else "entregue" if entregue else "falha",
    ]
    if not entregue:
        comando.extend(["--erro", erro or "Falha na reprodução."])
    resultado = subprocess.run(comando, capture_output=True, text=True, env=os.environ.copy())
    if resultado.returncode != 0:
        detalhe = (resultado.stderr or resultado.stdout or "Falha ao registrar o lembrete.").strip()
        print(f"erro={detalhe}", flush=True)
        return False
    return True


def anunciar_lembrete(destino: str, item: dict[str, str], falar=falar_seguro, registrar=registrar_resultado) -> bool:
    texto = frase_lembrete(item.get("texto") or "")
    emitir_estado("falando", microfone="liberado")
    recorrente = item.get("recorrente") == "sim"
    erro = falar(destino, texto)
    if erro:
        print(f"erro={erro}", flush=True)
        registrar(item["id"], False, erro, recorrente)
        emitir_estado("aguardando", microfone="liberado")
        return False
    if console_enxuto():
        emitir_linha("resultado", texto)
    else:
        print(texto, flush=True)
    if not registrar(item["id"], True, None, recorrente):
        emitir_estado("aguardando", microfone="liberado")
        return False
    emitir_estado("aguardando", microfone="liberado")
    return True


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


def _testar_turno() -> None:
    from datetime import timedelta

    from sintese_pipewire import VOZ_PADRAO

    assert VOZ_PADRAO == "faber"
    assert anunciar_lembrete.__defaults__ is not None
    assert anunciar_lembrete.__defaults__[0] is falar_seguro

    class Relogio:
        def __init__(self) -> None:
            self.instante = datetime(2026, 11, 30, 15, 0, tzinfo=timezone.utc)
            self.mono = 10.0

        def agora(self) -> datetime:
            return self.instante

        def ler(self) -> float:
            return self.mono

        def pulsar(self, segundos: float = 1) -> None:
            self.mono += segundos
            self.instante += timedelta(seconds=segundos)

    def tabela(conexao: sqlite3.Connection) -> None:
        conexao.execute(
            """CREATE TABLE jobs (
                id TEXT PRIMARY KEY, kind TEXT, state TEXT, payload_json TEXT,
                attempts INTEGER, max_attempts INTEGER, error TEXT, checkpoint_json TEXT,
                idempotency_key TEXT, created_at TEXT, updated_at TEXT, started_at TEXT, finished_at TEXT
            )"""
        )

    def gravar(
        conexao: sqlite3.Connection,
        identificador: str,
        disparo: str,
        texto: str,
        dominio: str = "pessoal",
        recorrente: bool = False,
        estado: str = "pendente",
    ) -> None:
        payload = {"texto": texto, "fireAt": disparo, "domain": dominio, "recorrente": recorrente}
        if recorrente:
            payload["intervaloSegundos"] = 30
        conexao.execute(
            "INSERT INTO jobs VALUES (?, 'lembrete_local', ?, ?, 0, 8, NULL, NULL, NULL, ?, ?, NULL, NULL)",
            (identificador, estado, json.dumps(payload), disparo, disparo),
        )

    def substituir(banco: Path, identificador: str, payload: dict[str, object], estado: str = "pendente") -> None:
        with sqlite3.connect(banco) as conexao:
            conexao.execute(
                "UPDATE jobs SET state = ?, payload_json = ? WHERE id = ?",
                (estado, json.dumps(payload), identificador),
            )

    import tempfile

    with tempfile.TemporaryDirectory() as pasta:
        banco = Path(pasta) / "moah.sqlite"
        relogio = Relogio()
        with sqlite3.connect(banco) as conexao:
            tabela(conexao)
            gravar(conexao, "job_imex", "2026-11-30T14:50:00.000Z", "reunião", "imex")
            gravar(conexao, "job_agua", "2026-11-30T14:59:00.000Z", "beber água")
        pessoal = CoordenacaoLembrete("pessoal", relogio.agora, relogio.ler, banco)
        imex = CoordenacaoLembrete("imex", relogio.agora, relogio.ler, banco)
        assert pessoal.consultar() is True
        assert pessoal.espera.item is not None
        assert pessoal.espera.item["id"] == "job_agua"
        assert imex.consultar() is True
        assert imex.espera.item is not None
        assert imex.espera.item["texto"] == "reunião"

        falas: list[str] = []
        registros: list[tuple[str, bool, str | None, bool]] = []
        eventos: list[tuple[str, str]] = []

        def falar(_destino: str, fala: str) -> str | None:
            eventos.append(("inicio", fala))
            falas.append(fala)
            eventos.append(("fim", fala))
            return None

        def registrar(identificador: str, entregue: bool, erro: str | None = None, recorrente: bool = False) -> bool:
            if entregue:
                assert falas
                assert eventos[-1] == ("fim", falas[-1])
            registros.append((identificador, entregue, erro, recorrente))
            return True

        substituir(banco, "job_agua", {"texto": "beber água", "fireAt": "2026-11-30T14:59:00.000Z", "domain": "pessoal"}, "cancelada")
        assert pessoal.anunciar("jbl", falar, registrar) is False
        assert falas == []
        assert registros == []

        with sqlite3.connect(banco) as conexao:
            gravar(conexao, "job_novo", "2026-11-30T14:58:00.000Z", "beber água")
        relogio.pulsar()
        assert pessoal.consultar() is True
        substituir(
            banco,
            "job_novo",
            {
                "texto": "alongar",
                "fireAt": "2026-11-30T14:58:00.000Z",
                "domain": "pessoal",
                "recorrente": False,
            },
        )
        assert pessoal.anunciar("jbl", falar, registrar) is False
        assert falas == []
        relogio.pulsar()
        assert pessoal.consultar() is True
        assert pessoal.anunciar("jbl", falar, registrar) is True
        assert falas == ["Está na hora de alongar."]
        assert registros == [("job_novo", True, None, False)]

        fases = ("saudacao", "captura", "transcricao", "execucao", "resposta")
        falas.clear()
        registros.clear()
        eventos.clear()
        with sqlite3.connect(banco) as conexao:
            gravar(conexao, "job_turno", "2026-11-30T14:40:00.000Z", "caminhar")
        for fase in fases:
            pessoal.entrar(fase)
            if fase in ("saudacao", "resposta"):
                eventos.append(("inicio", fase))
            relogio.pulsar()
            assert pessoal.consultar() is False
            assert pessoal.anunciar("jbl", falar, registrar) is False
            if fase in ("saudacao", "resposta"):
                eventos.append(("fim", fase))
        assert falas == []
        assert registros == []
        pessoal.entrar("espera")
        relogio.pulsar()
        assert pessoal.consultar() is True
        assert pessoal.anunciar("jbl", falar, registrar) is True
        assert falas == ["Está na hora de caminhar."]
        assert eventos[-2] == ("inicio", "Está na hora de caminhar.")
        assert eventos[-1] == ("fim", "Está na hora de caminhar.")
        assert eventos.index(("fim", "resposta")) < eventos.index(("inicio", "Está na hora de caminhar."))
        assert eventos.index(("fim", "saudacao")) < eventos.index(("inicio", "Está na hora de caminhar."))
        abertos = 0
        for tipo, _rotulo in eventos:
            if tipo == "inicio":
                abertos += 1
                assert abertos == 1
            else:
                abertos -= 1
                assert abertos == 0
        assert registros == [("job_turno", True, None, False)]
        assert registros[0][1] is True

        falas.clear()
        registros.clear()

        def mudo(_destino: str, _fala: str) -> str:
            eventos.append(("inicio", "falha"))
            eventos.append(("fim", "falha"))
            return "pw-play caiu"

        with sqlite3.connect(banco) as conexao:
            gravar(conexao, "job_falha", "2026-11-30T14:30:00.000Z", "ligar")
        relogio.pulsar()
        assert pessoal.consultar() is True
        assert pessoal.anunciar("jbl", mudo, registrar) is False
        assert falas == []
        assert registros == [("job_falha", False, "pw-play caiu", False)]
        assert all(not item[1] for item in registros)

        with sqlite3.connect(banco) as conexao:
            gravar(
                conexao,
                "job_cada",
                "2026-11-30T14:00:00.000Z",
                "água",
                recorrente=True,
            )
        relogio.pulsar()
        falas.clear()
        registros.clear()
        assert pessoal.consultar() is True
        assert pessoal.anunciar("jbl", falar, registrar) is True
        assert falas == ["Está na hora de água."]
        assert registros == [("job_cada", True, None, True)]
        assert pessoal.anunciar("jbl", falar, registrar) is False
        assert len(falas) == 1


def _testar_aviso_agenda() -> None:
    import tempfile

    from agenda_avisos import frase_aviso_agenda, testar_atualizacao

    assert frase_aviso_agenda("Daily", 10 * 60 * 1000) == "Airton, sua reunião Daily começa daqui a 10 minutos."
    assert frase_aviso_agenda("Daily", 7 * 60 * 1000) == "Airton, sua reunião Daily começa daqui a 7 minutos."
    assert frase_aviso_agenda("Daily", 0) is None
    testar_atualizacao()

    class Relogio:
        def __init__(self) -> None:
            self.instante = datetime(2026, 11, 30, 15, 3, tzinfo=timezone.utc)
            self.mono = 10.0

        def agora(self) -> datetime:
            return self.instante

        def ler(self) -> float:
            return self.mono

        def pulsar(self, segundos: float = 1) -> None:
            self.mono += segundos

    def tabela(conexao: sqlite3.Connection) -> None:
        conexao.execute(
            """CREATE TABLE jobs (
                id TEXT PRIMARY KEY, kind TEXT, state TEXT, payload_json TEXT,
                attempts INTEGER, max_attempts INTEGER, error TEXT, checkpoint_json TEXT,
                idempotency_key TEXT, created_at TEXT, updated_at TEXT, started_at TEXT, finished_at TEXT
            )"""
        )

    with tempfile.TemporaryDirectory() as pasta:
        banco = Path(pasta) / "moah.sqlite"
        relogio = Relogio()
        inicio = "2026-11-30T15:10:00.000Z"
        with sqlite3.connect(banco) as conexao:
            tabela(conexao)
            for identificador, disparo in (
                ("job_10", "2026-11-30T15:00:00.000Z"),
                ("job_2", "2026-11-30T15:08:00.000Z"),
            ):
                payload = {
                    "domain": "imex",
                    "eventId": "evt-daily",
                    "title": "Daily",
                    "start": inicio,
                    "fireAt": disparo,
                    "modo": "antecedencia",
                }
                conexao.execute(
                    "INSERT INTO jobs VALUES (?, 'aviso_agenda', 'pendente', ?, 0, 1, NULL, NULL, ?, ?, ?, NULL, NULL)",
                    (identificador, json.dumps(payload), identificador, disparo, disparo),
                )
        coordenacao = CoordenacaoLembrete("imex", relogio.agora, relogio.ler, banco)
        falas: list[str] = []
        registros: list[tuple[str, str]] = []

        def falar(_destino: str, fala: str) -> str | None:
            falas.append(fala)
            return None

        def registrar(identificador: str, resultado: str, erro: str | None = None) -> bool:
            registros.append((identificador, resultado))
            with sqlite3.connect(banco) as conexao:
                if resultado == "entregue":
                    conexao.execute("UPDATE jobs SET state = 'concluida' WHERE id = ?", (identificador,))
                    linhas = conexao.execute(
                        "SELECT id, payload_json FROM jobs WHERE kind = 'aviso_agenda' AND state = 'pendente'"
                    ).fetchall()
                    for outro, bruto in linhas:
                        payload = json.loads(bruto)
                        prazo = _instante(str(payload.get("fireAt") or ""))
                        if prazo is not None and prazo <= relogio.agora():
                            conexao.execute("UPDATE jobs SET state = 'concluida' WHERE id = ?", (outro,))
                elif resultado == "descartado":
                    conexao.execute("UPDATE jobs SET state = 'cancelada' WHERE id = ?", (identificador,))
                    linhas = conexao.execute(
                        "SELECT id, payload_json FROM jobs WHERE kind = 'aviso_agenda' AND state = 'pendente'"
                    ).fetchall()
                    for outro, bruto in linhas:
                        payload = json.loads(bruto)
                        if str(payload.get("eventId") or "") == "evt-daily":
                            conexao.execute("UPDATE jobs SET state = 'cancelada' WHERE id = ?", (outro,))
                else:
                    conexao.execute("UPDATE jobs SET state = 'falha' WHERE id = ?", (identificador,))
            return True

        coordenacao.entrar("captura")
        relogio.pulsar()
        assert coordenacao.consultar() is False
        assert coordenacao.anunciar("jbl", falar, registrar_aviso=registrar) is False
        assert falas == []
        coordenacao.entrar("espera")
        relogio.pulsar()
        assert coordenacao.consultar() is True
        assert coordenacao.anunciar("jbl", falar, registrar_aviso=registrar) is True
        assert falas == ["Airton, sua reunião Daily começa daqui a 7 minutos."]
        assert registros == [("job_10", "entregue")]
        relogio.instante = datetime(2026, 11, 30, 15, 11, tzinfo=timezone.utc)
        relogio.pulsar()
        assert coordenacao.consultar() is True
        assert coordenacao.anunciar("jbl", falar, registrar_aviso=registrar) is False
        assert falas == ["Airton, sua reunião Daily começa daqui a 7 minutos."]
        assert registros[-1] == ("job_2", "descartado")


def _self_test() -> None:
    import tempfile

    os.environ["MOAH_DATA_DIR"] = tempfile.mkdtemp()
    assert frase_lembrete("beber água") == "Está na hora de beber água."
    assert frase_lembrete("  ") == "Está na hora de lembrete."
    agora = datetime(2026, 11, 25, 18, 0, tzinfo=timezone.utc)
    import tempfile

    with tempfile.TemporaryDirectory() as pasta:
        banco = Path(pasta) / "moah.sqlite"
        with sqlite3.connect(banco) as conexao:
            conexao.execute(
                """CREATE TABLE jobs (
                    id TEXT PRIMARY KEY, kind TEXT, state TEXT, payload_json TEXT,
                    attempts INTEGER, max_attempts INTEGER, error TEXT, checkpoint_json TEXT,
                    idempotency_key TEXT, created_at TEXT, updated_at TEXT, started_at TEXT, finished_at TEXT
                )"""
            )
            def gravar(
                identificador: str,
                estado: str,
                disparo: str,
                texto: str,
                dominio: str = "pessoal",
                recorrente: bool = False,
            ) -> None:
                payload = {"texto": texto, "fireAt": disparo, "domain": dominio, "recorrente": recorrente}
                conexao.execute(
                    "INSERT INTO jobs VALUES (?, 'lembrete_local', ?, ?, 0, 8, NULL, NULL, NULL, ?, ?, NULL, NULL)",
                    (identificador, estado, json.dumps(payload), disparo, disparo),
                )

            gravar("job_futuro", "pendente", "2026-11-25T18:05:00.000Z", "depois")
            gravar("job_feito", "concluida", "2026-11-25T17:00:00.000Z", "já falado")
            gravar("job_falha", "falha", "2026-11-25T17:00:00.000Z", "não saiu")
            gravar("job_vence", "pendente", "2026-11-25T17:58:00.000Z", "beber água")
            gravar("job_imex", "pendente", "2026-11-25T17:50:00.000Z", "reunião", "imex")
        achado = proximo_vencido(agora, banco)
        assert achado == {
            "id": "job_vence",
            "texto": "beber água",
            "recorrente": "nao",
            "fireAt": "2026-11-25T17:58:00.000Z",
        }
        falas: list[str] = []
        registros: list[tuple[str, bool, str | None]] = []

        def ouvir(_destino: str, fala: str) -> str | None:
            falas.append(fala)
            return None

        def registrar(identificador: str, entregue: bool, erro: str | None = None, _recorrente: bool = False) -> bool:
            registros.append((identificador, entregue, erro))
            return True

        assert anunciar_lembrete("jbl", achado, ouvir, registrar)
        assert falas == ["Está na hora de beber água."]
        assert registros == [("job_vence", True, None)]
        registros.clear()

        def mudo(_destino: str, _fala: str) -> str:
            return "pw-play caiu"

        assert anunciar_lembrete("jbl", achado, mudo, registrar) is False
        assert registros == [("job_vence", False, "pw-play caiu")]
        assert proximo_vencido(agora, banco, "imex") == {
            "id": "job_imex",
            "texto": "reunião",
            "recorrente": "nao",
            "fireAt": "2026-11-25T17:50:00.000Z",
        }
        with sqlite3.connect(banco) as conexao:
            conexao.execute(
                "INSERT INTO jobs VALUES (?, 'lembrete_local', 'pendente', ?, 0, 8, NULL, NULL, NULL, ?, ?, NULL, NULL)",
                (
                    "job_repete",
                    json.dumps(
                        {
                            "texto": "água",
                            "fireAt": "2026-11-25T16:00:00.000Z",
                            "domain": "pessoal",
                            "recorrente": True,
                        }
                    ),
                    "2026-11-25T16:00:00.000Z",
                    "2026-11-25T16:00:00.000Z",
                ),
            )
        atrasado = proximo_vencido(agora, banco)
        assert atrasado == {
            "id": "job_repete",
            "texto": "água",
            "recorrente": "sim",
            "fireAt": "2026-11-25T16:00:00.000Z",
        }
        with sqlite3.connect(banco) as conexao:
            conexao.execute(
                "UPDATE jobs SET payload_json = ? WHERE id = ?",
                (
                    json.dumps(
                        {
                            "texto": "água",
                            "fireAt": "2026-11-25T18:00:30.000Z",
                            "domain": "pessoal",
                            "recorrente": True,
                        }
                    ),
                    "job_repete",
                ),
            )
        assert proximo_vencido(agora, banco) == {
            "id": "job_vence",
            "texto": "beber água",
            "recorrente": "nao",
            "fireAt": "2026-11-25T17:58:00.000Z",
        }
    _testar_turno()
    _testar_aviso_agenda()
    print("ok")


if __name__ == "__main__":
    _self_test()
