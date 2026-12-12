import fs from "node:fs";
import { completenessIntent } from "../domain/completeness.js";
import path from "node:path";
import { settleAgendaNotice, syncImexAgendaNotices } from "../application/agenda/agenda-notices.js";
import { continueRecurringReminder, settlePendingReminder } from "../application/runtime/jobs.js";
import { answerSpokenRequest } from "../application/agenda/day-routine.js";
import { emptyDialogue, executeDialogueTurn, readDialogueFile, writeDialogueFile } from "../application/voice/voice-dialogue.js";
import { VoiceSession, type VoicePorts } from "../application/voice/voice-session.js";
import { isDomain, type Domain } from "../domain/constants.js";
import { AppError } from "../domain/errors.js";
import { publishSession, recordVoice } from "../domain/observability.js";
import { fixtureWakeDetector, unavailableWakeDetector, voicePanel, type VoiceSample } from "../domain/voice.js";
import { playbackTarget, probeHeadset } from "../infrastructure/audio/audio-probe.js";
import { loadConfig, resolveReviewSettings } from "../infrastructure/config.js";
import { cursorReviewExecutor, cursorReviewProbe } from "../infrastructure/review/cursor-review.js";
import { voiceReadiness } from "../bootstrap/voice-readiness.js";
import { resolveVoiceModel } from "../bootstrap/voice-model.js";
import { resolveDirs } from "../infrastructure/paths.js";
import { validateSessions } from "../infrastructure/audio/voice-validate.js";
import { correctedModelPath, runVoiceScript, trainedModelPath, voiceDirectory } from "../infrastructure/audio/wake-command.js";
import { one, rejectUnknown, type ParsedArgs } from "./parse-args.js";
import { printJson } from "./present.js";

export async function handleVoice(parsed: ParsedArgs): Promise<boolean> {
  if (parsed.positionals[0] !== "voz") {
    return false;
  }
  let action = parsed.positionals[1] ?? "estado";
  if (action === "estado") {
    rejectUnknown(parsed.options, []);
    const detector = unavailableWakeDetector();
    const dir = voiceDirectory(process.env);
    const model = trainedModelPath(dir);
    const corrected = correctedModelPath(dir);
    const installed = fs.existsSync(model);
    printJson({
      escuta: "desligada",
      microfone: "liberado",
      detector: installed ? "experimental" : detector.id,
      detectorConfirmado: false,
      modelo: installed ? model : null,
      modeloCorrigido: fs.existsSync(corrected) ? corrected : null,
      limiar: 0.5,
      vad: 0,
      aviso: installed
        ? "A escuta usa o modelo experimental. Ele não está confirmado. A coleta nova ainda não substitui as oito tomadas, e os resultados já vistos não serão o teste final."
        : "O microfone só abre depois de uma habilitação explícita e de um detector de MOAH validado no hardware.",
    });
    return true;
  }
  if (action === "diagnostico" || action === "preparar") {
    rejectUnknown(parsed.options, action === "preparar" ? ["modelo"] : []);
    const model = one(parsed.options, "modelo");
    const result = await voiceReadiness({ configDir: resolveDirs().configDir, env: process.env, preparar: action === "preparar", ...(model ? { modelo: model } : {}) });
    recordVoice({
      event: "voice.ready",
      stage: "readiness",
      status: result.pronto ? "success" : "error",
      category: result.categoria,
      provider: result.provedor,
      model: result.modelo,
    });
    printJson(result);
    if (!result.pronto) throw new AppError(result.orientacao, "unavailable");
    return true;
  }
  if (action === "pedido") {
    rejectUnknown(parsed.options, ["texto", "dominio", "dialogo"]);
    const texto = one(parsed.options, "texto");
    if (texto === null || !texto.trim()) {
      throw new AppError("Informe --texto com o pedido transcrito.", "validation");
    }
    const dominioRaw = one(parsed.options, "dominio") ?? "pessoal";
    if (!isDomain(dominioRaw)) {
      throw new AppError(`Domínio inválido: "${dominioRaw}". Use pessoal, imex ou aluai.`, "validation");
    }
    const dialogo = one(parsed.options, "dialogo");
    if (dialogo !== null && !dialogo.startsWith("/")) {
      throw new AppError("Informe --dialogo com um caminho absoluto.", "validation");
    }
    const dirs = resolveDirs();
    const config = loadConfig(dirs.configDir);
    const modelo = resolveVoiceModel(config.llm, process.env);
    const voiceContext = { dataDir: dirs.dataDir, timeZone: config.timezone, now: () => new Date() };
    if (dialogo === null && !completenessIntent(texto, emptyDialogue())) {
      printJson(
        await answerSpokenRequest({
          context: voiceContext,
          domain: dominioRaw,
          text: texto,
          google: config.google,
          provider: modelo.provider,
          yogurt: config.yogurt,
        }),
      );
      return true;
    }
    const reviewSettings = resolveReviewSettings(config.review, process.env);
    const result = await executeDialogueTurn({
      context: voiceContext,
      domain: dominioRaw,
      text: texto,
      state: dialogo === null ? emptyDialogue() : readDialogueFile(dialogo),
      google: config.google,
      provider: modelo.provider,
      modeloFalha: modelo.falha,
      cidadeClima: process.env.MOAH_WEATHER_CITY ?? null,
      yogurt: config.yogurt,
      review: {
        probe: cursorReviewProbe(reviewSettings),
        executor: cursorReviewExecutor(reviewSettings),
      },
    });
    if (dialogo !== null) writeDialogueFile(dialogo, result.conversa === "encerrada" ? emptyDialogue() : result.dialogo);
    printJson({
      status: result.status,
      terminal: result.terminal,
      speak: result.speak,
      tool: result.tool,
      ...(result.fontes ? { fontes: result.fontes } : {}),
      conversa: result.conversa,
    });
    return true;
  }
  if (action === "simular") {
    rejectUnknown(parsed.options, ["roteiro"]);
    const file = one(parsed.options, "roteiro");
    if (!file || !file.startsWith("/")) {
      throw new AppError("Informe --roteiro com um caminho absoluto.", "validation");
    }
    printJson(await runFixture(file));
    return true;
  }
  if (action === "hardware") {
    rejectUnknown(parsed.options, ["habilitar", "microfone"]);
    if (one(parsed.options, "habilitar") !== "sim") {
      throw new AppError("A prova de hardware exige --habilitar sim.", "validation");
    }
    const choice = microphoneChoice(one(parsed.options, "microfone"));
    printJson(await probeHeadset(true, choice));
    return true;
  }
  if (action === "ouvir") {
    rejectUnknown(parsed.options, ["voz"]);
    const voz = one(parsed.options, "voz");
    if (voz !== "espeak" && voz !== "faber" && voz !== "cadu" && voz !== "jeff" && voz !== "edresson" && voz !== "tugao") {
      throw new AppError("Use --voz espeak, faber, cadu, jeff, edresson ou tugao.", "validation");
    }
    const sink = await playbackTarget(loadConfig(resolveDirs().configDir).voz.saida);
    await runVoiceScript(process.env, "ouvir_voz.py", ["--voz", voz, "--destino", sink]);
    return true;
  }
  if (action === "uso") {
    rejectUnknown(parsed.options, ["microfone", "dominio"]);
    const microfone = one(parsed.options, "microfone");
    if (microfone !== null) microphoneSelection(microfone);
    const dominio = voiceDomain(one(parsed.options, "dominio"));
    const readiness = await voiceReadiness({ configDir: resolveDirs().configDir, env: process.env });
    recordVoice({
      event: "voice.ready",
      stage: "readiness",
      status: readiness.pronto ? "success" : "error",
      category: readiness.categoria,
      provider: readiness.provedor,
      model: readiness.modelo,
    });
    if (!readiness.pronto) {
      process.stderr.write(`${JSON.stringify({ evento: "preparo_voz", ...readiness })}\n`);
      throw new AppError(readiness.orientacao, "unavailable");
    }
    process.stderr.write(`${JSON.stringify({ evento: "preparo_voz", pronto: true, provedor: readiness.provedor, modelo: readiness.modelo })}\n`);
    parsed.options = new Map([
      ["habilitar", ["sim"]],
      ["limiar", ["0.5"]],
      ["confirmar-ativacao", ["acustico"]],
      ["modo-verificador", ["teste"]],
      ["limiar-verificador", ["0.95"]],
      ["diagnostico", ["nao"]],
      ["dominio", [dominio]],
    ]);
    if (microfone !== null) {
      parsed.options.set("microfone", [microfone]);
    }
    action = "escutar";
  }
  if (action === "escutar") {
    rejectUnknown(parsed.options, [
      "habilitar",
      "microfone",
      "duracao",
      "modelo",
      "limiar",
      "pedido",
      "espera",
      "silencio",
      "pico-fala",
      "arranque",
      "confirmar-ativacao",
      "confirmacao-flexivel",
      "modo-verificador",
      "verificador",
      "limiar-verificador",
      "diagnostico",
      "gravar-diagnostico",
      "salvar-wavs",
      "depurar",
      "depurar-porta",
      "depurar-aguardar",
      "dominio",
    ]);
    if (one(parsed.options, "habilitar") !== "sim") {
      throw new AppError("A escuta exige --habilitar sim.", "validation");
    }
    const choice = microphoneSelection(one(parsed.options, "microfone"));
    const dir = voiceDirectory(process.env);
    const model = resolveListenModel(dir, one(parsed.options, "modelo"));
    const limiar = resolveListenThreshold(one(parsed.options, "limiar"));
    const confirmar = resolveConfirmWake(one(parsed.options, "confirmar-ativacao"));
    const flexivel = resolveConfirmFlexible(one(parsed.options, "confirmacao-flexivel"));
    const modoVerificador = resolveModoVerificador(one(parsed.options, "modo-verificador"));
    const verificador = resolveVerificadorPath(one(parsed.options, "verificador"));
    const limiarVerificador = resolveLimiarVerificador(one(parsed.options, "limiar-verificador"));
    const diagnostico = resolveDiagnostico(one(parsed.options, "diagnostico"));
    const gravar = resolveGravarDiagnostico(one(parsed.options, "gravar-diagnostico"));
    const salvarWavs = resolveSimNao(one(parsed.options, "salvar-wavs"), "salvar-wavs");
    const depurar = resolveSimNao(one(parsed.options, "depurar"), "depurar");
    const depurarPorta = resolveDepurarPorta(one(parsed.options, "depurar-porta"));
    const depurarAguardar = resolveSimNao(one(parsed.options, "depurar-aguardar"), "depurar-aguardar", "sim");
    const pedido = resolvePositive(one(parsed.options, "pedido"), "pedido", "8");
    const espera = resolvePositive(one(parsed.options, "espera"), "espera", "30");
    const silencio = resolvePositive(one(parsed.options, "silencio"), "silencio", "0.7");
    const picoFala = resolvePositive(one(parsed.options, "pico-fala"), "pico-fala", "200");
    const arranque = resolveNonNegative(one(parsed.options, "arranque"), "arranque", "1.7");
    const dominio = voiceDomain(one(parsed.options, "dominio"));
    const sink = await playbackTarget(loadConfig(resolveDirs().configDir).voz.saida);
    const duration = one(parsed.options, "duracao");
    publishSession(process.env);
    recordVoice({ event: "voice.microphone", stage: "microphone", status: "success", result: choice, domain: dominio });
    await runVoiceScript(process.env, "escutar.py", [
      "--habilitar",
      "sim",
      "--modelo",
      model,
      "--limiar",
      limiar,
      "--confirmar-ativacao",
      confirmar,
      "--confirmacao-flexivel",
      flexivel,
      "--modo-verificador",
      modoVerificador,
      ...(verificador ? ["--verificador", verificador] : []),
      ...(limiarVerificador ? ["--limiar-verificador", limiarVerificador] : []),
      "--diagnostico",
      diagnostico,
      "--gravar-diagnostico",
      gravar,
      "--salvar-wavs",
      salvarWavs,
      "--depurar",
      depurar,
      "--depurar-porta",
      depurarPorta,
      "--depurar-aguardar",
      depurarAguardar,
      "--pedido",
      pedido,
      "--espera",
      espera,
      "--silencio",
      silencio,
      "--pico-fala",
      picoFala,
      "--arranque",
      arranque,
      "--dominio",
      dominio,
      "--recursos",
      resourcesOf(dir),
      "--entrada",
      choice,
      "--destino",
      sink,
      ...(duration ? ["--duracao", duration] : []),
    ]);
    return true;
  }
  if (action === "coletar") {
    rejectUnknown(parsed.options, ["iniciar", "microfone", "vezes", "segundos", "frase", "prefixo", "sessao", "ouvir", "tomada"]);
    if (one(parsed.options, "iniciar") !== "sim") {
      throw new AppError("A coleta exige --iniciar sim.", "validation");
    }
    const choice = microphoneSelection(one(parsed.options, "microfone"));
    const ouvir = one(parsed.options, "ouvir") === "sim";
    const sink = ouvir ? await playbackTarget(loadConfig(resolveDirs().configDir).voz.saida) : "";
    const session = one(parsed.options, "sessao");
    const times = one(parsed.options, "vezes") ?? (session ? "10" : "8");
    const seconds = one(parsed.options, "segundos") ?? (session ? "4" : "2");
    const phrase = one(parsed.options, "frase") ?? "MOAH";
    const prefix = one(parsed.options, "prefixo") ?? "moah";
    const listen = ouvir;
    const take = one(parsed.options, "tomada");
    await runVoiceScript(process.env, "coletar.py", [
      "--iniciar",
      "sim",
      "--saida",
      voiceDirectory(process.env),
      "--entrada",
      choice,
      "--vezes",
      times,
      "--segundos",
      seconds,
      "--frase",
      phrase,
      "--prefixo",
      prefix,
      ...(session ? ["--sessao", session] : []),
      ...(take ? ["--tomada", take] : []),
      ...(listen ? ["--ouvir", "sim", "--destino", sink] : []),
    ]);
    return true;
  }
  if (action === "validar") {
    rejectUnknown(parsed.options, ["sessao"]);
    const pedida = one(parsed.options, "sessao");
    const sessoes = pedida ? [normalizarSessao(pedida)] : ["01", "02", "03"];
    const dir = voiceDirectory(process.env);
    const relatorio = validateSessions(dir, sessoes);
    if (relatorio.sessoes.some((sessao) => !sessao.arquivosIntactos)) {
      throw new AppError("Um WAV mudou durante a validação. Nenhum original foi alterado pelo comando.", "conflict");
    }
    const destino = path.join(dir, "correcao");
    fs.mkdirSync(destino, { recursive: true });
    fs.writeFileSync(path.join(destino, "validacao-acustica.json"), `${JSON.stringify(relatorio, null, 2)}\n`);
    printJson(relatorio);
    return true;
  }
  if (action === "avisos") {
    rejectUnknown(parsed.options, ["dominio"]);
    const dominio = voiceDomain(one(parsed.options, "dominio")) as Domain;
    const dirs = resolveDirs();
    const config = loadConfig(dirs.configDir);
    const synced = await syncImexAgendaNotices({
      dataDir: dirs.dataDir,
      timeZone: config.timezone,
      now: new Date(),
      domain: dominio,
      google: config.google,
      avisos: config.agenda.avisos,
    });
    printJson(synced);
    return true;
  }
  if (action === "aviso") {
    rejectUnknown(parsed.options, ["id", "resultado", "erro"]);
    const id = one(parsed.options, "id");
    const resultado = one(parsed.options, "resultado");
    if (!id || (resultado !== "entregue" && resultado !== "falha" && resultado !== "descartado")) {
      throw new AppError("Uso: moah voz aviso --id <job> --resultado entregue|falha|descartado [--erro <texto>].", "validation");
    }
    const dirs = resolveDirs();
    const erro = one(parsed.options, "erro");
    const settled = settleAgendaNotice(
      { dataDir: dirs.dataDir, now: () => new Date() },
      id,
      resultado,
      resultado === "falha" ? erro || "Falha na reprodução." : null,
    );
    printJson({ id, resultado, alterado: settled.changed, estado: settled.state, junto: settled.junto });
    return true;
  }
  if (action === "lembrete") {
    rejectUnknown(parsed.options, ["id", "resultado", "erro"]);
    const id = one(parsed.options, "id");
    const resultado = one(parsed.options, "resultado");
    if (!id || (resultado !== "entregue" && resultado !== "falha" && resultado !== "proxima")) {
      throw new AppError("Uso: moah voz lembrete --id <job> --resultado entregue|falha|proxima [--erro <texto>].", "validation");
    }
    const dirs = resolveDirs();
    const erro = one(parsed.options, "erro");
    if (resultado === "proxima") {
      const advanced = continueRecurringReminder(
        { dataDir: dirs.dataDir, now: () => new Date() },
        id,
        !erro,
        erro,
      );
      printJson({ id, resultado, alterado: advanced.changed, estado: advanced.state, fireAt: advanced.fireAt });
      return true;
    }
    const settled = settlePendingReminder(
      { dataDir: dirs.dataDir, now: () => new Date() },
      id,
      resultado === "entregue",
      resultado === "falha" ? erro || "Falha na reprodução." : null,
    );
    printJson({ id, resultado, alterado: settled.changed, estado: settled.state });
    return true;
  }
  if (action === "microfone") {
    throw new AppError(
      "O detector local de MOAH não está instalado nem validado. A escuta do microfone permanece desligada.",
      "unavailable",
    );
  }
  throw new AppError(
    "Uso: moah voz estado|pedido|simular|hardware|uso|ouvir|lembrete|aviso|avisos|escutar|coletar|validar.",
    "validation",
  );
}

function normalizarSessao(valor: string): string {
  const texto = valor.trim();
  if (!/^\d{1,2}$/.test(texto)) {
    throw new AppError("Use --sessao 01, 02 ou 03.", "validation");
  }
  return texto.padStart(2, "0");
}

async function runFixture(file: string): Promise<unknown> {
  const script = JSON.parse(fs.readFileSync(file, "utf8")) as {
    simulacao?: boolean;
    transcricao?: string;
    resposta?: string;
    passos?: Array<{ habilitar?: "disponivel" | "indisponivel"; desligar?: boolean; amostra?: VoiceSample; tick?: boolean; playback?: boolean; interromper?: boolean }>;
  };
  if (script.simulacao !== true || !Array.isArray(script.passos)) {
    throw new AppError("O roteiro de voz precisa ser marcado como simulação.", "validation");
  }
  let now = 0;
  const ports: VoicePorts = {
    detector: fixtureWakeDetector(),
    transcribe: () => script.transcricao ?? "",
    ask: async () => script.resposta ?? "",
  };
  const session = new VoiceSession(ports, { now: () => now });
  for (const step of script.passos) {
    if (step.habilitar) {
      session.enable(step.habilitar);
    }
    if (step.desligar) {
      session.disable();
    }
    if (step.amostra) {
      session.push(step.amostra);
    }
    if (step.tick) {
      now += 1_000;
      session.tick();
    }
    if (step.playback) {
      session.playbackEnded();
    }
    if (step.interromper) {
      session.interrupt();
    }
    await session.settled;
  }
  const snapshot = session.snapshot();
  return {
    simulacao: true,
    detectorConfirmado: ports.detector.confirmedOnHardware,
    painel: voicePanel(snapshot),
    fase: snapshot.phase,
    falas: snapshot.spoken,
    consultasAoModelo: snapshot.llmCalls,
  };
}

function voiceDomain(value: string | null): string {
  const domain = value ?? "pessoal";
  if (!isDomain(domain)) {
    throw new AppError(`Domínio inválido: "${domain}". Use pessoal, imex ou aluai.`, "validation");
  }
  return domain;
}

function microphoneChoice(value: string | null | undefined): "jbl" | "camera" {
  const choice = value ?? "jbl";
  if (choice !== "jbl" && choice !== "camera") {
    throw new AppError("Use --microfone jbl ou --microfone camera.", "validation");
  }
  return choice;
}

function microphoneSelection(value: string | null | undefined): "padrao" | "jbl" | "camera" {
  if (value === null || value === undefined || value.trim() === "") {
    return "padrao";
  }
  if (value === "jbl" || value === "camera") {
    return value;
  }
  throw new AppError(
    "Use --microfone jbl ou --microfone camera. Sem essa opção, a escuta segue a entrada padrão do PipeWire.",
    "validation",
  );
}

function resolveListenModel(dir: string, override: string | null): string {
  if (override === null) {
    const model = trainedModelPath(dir);
    if (!fs.existsSync(model)) {
      throw new AppError(
        "O detector completo de MOAH ainda não foi treinado. A escuta permanece desligada.",
        "unavailable",
      );
    }
    return model;
  }
  if (!override.startsWith("/")) {
    throw new AppError("Informe --modelo com um caminho absoluto para o ONNX.", "validation");
  }
  const model = path.resolve(override);
  if (!model.endsWith(".onnx")) {
    throw new AppError("O --modelo precisa ser um arquivo .onnx.", "validation");
  }
  if (!fs.existsSync(model) || !fs.statSync(model).isFile()) {
    throw new AppError(`Modelo ausente: ${model}`, "unavailable");
  }
  return model;
}

function resolveListenThreshold(value: string | null): string {
  if (value === null) {
    return "0.5";
  }
  const limiar = Number(value);
  if (!Number.isFinite(limiar) || limiar <= 0 || limiar > 1) {
    throw new AppError("Informe --limiar com um número maior que 0 e no máximo 1.", "validation");
  }
  return String(limiar);
}

function resolveConfirmWake(value: string | null): "sim" | "nao" | "stt" | "acustico" {
  if (value === null || value === "nao") {
    return "nao";
  }
  if (value === "sim" || value === "stt" || value === "acustico") {
    return value;
  }
  throw new AppError("Use --confirmar-ativacao nao|sim|stt|acustico.", "validation");
}

function resolveModoVerificador(value: string | null): "producao" | "manual" | "teste" {
  if (value === null || value === "producao") {
    return "producao";
  }
  if (value === "manual" || value === "teste") {
    return value;
  }
  throw new AppError("Use --modo-verificador producao|manual|teste.", "validation");
}

function resolveVerificadorPath(value: string | null): string | null {
  if (value === null || !value.trim()) {
    return null;
  }
  if (!value.startsWith("/")) {
    throw new AppError("Informe --verificador com um caminho absoluto para o ONNX.", "validation");
  }
  const resolved = path.resolve(value);
  if (!resolved.endsWith(".onnx")) {
    throw new AppError("O --verificador precisa ser um arquivo .onnx.", "validation");
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    throw new AppError(`Verificador ausente: ${resolved}`, "unavailable");
  }
  return resolved;
}

function resolveLimiarVerificador(value: string | null): string | null {
  if (value === null || !value.trim()) {
    return null;
  }
  const limiar = Number(value);
  if (!Number.isFinite(limiar) || limiar <= 0 || limiar > 1) {
    throw new AppError("Informe --limiar-verificador com um número maior que 0 e no máximo 1.", "validation");
  }
  return String(limiar);
}

function resolveConfirmFlexible(value: string | null): "sim" | "nao" {
  if (value === null || value === "nao") {
    return "nao";
  }
  if (value === "sim") {
    return "sim";
  }
  throw new AppError("Use --confirmacao-flexivel sim ou nao.", "validation");
}

function resolveDiagnostico(value: string | null): "sim" | "nao" {
  if (value === null || value === "nao") {
    return "nao";
  }
  if (value === "sim") {
    return "sim";
  }
  throw new AppError("Use --diagnostico sim ou nao.", "validation");
}

function resolveGravarDiagnostico(value: string | null): "sim" | "nao" {
  return resolveSimNao(value, "gravar-diagnostico");
}

function resolveSimNao(value: string | null, flag: string, fallback: "sim" | "nao" = "nao"): "sim" | "nao" {
  if (value === null) {
    return fallback;
  }
  if (value === "nao") {
    return "nao";
  }
  if (value === "sim") {
    return "sim";
  }
  throw new AppError(`Use --${flag} sim ou nao.`, "validation");
}

function resolveDepurarPorta(value: string | null): string {
  if (value === null) {
    return "5678";
  }
  const porta = Number(value);
  if (!Number.isInteger(porta) || porta < 1024 || porta > 65535) {
    throw new AppError("Informe --depurar-porta entre 1024 e 65535.", "validation");
  }
  return String(porta);
}

function resolvePositive(value: string | null, name: string, fallback: string): string {
  return resolveBounded(value, name, fallback, false);
}

function resolveNonNegative(value: string | null, name: string, fallback: string): string {
  return resolveBounded(value, name, fallback, true);
}

function resolveBounded(value: string | null, name: string, fallback: string, allowZero: boolean): string {
  if (value === null) {
    return fallback;
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number > 120 || (allowZero ? number < 0 : number <= 0)) {
    throw new AppError(`Informe --${name} com um número ${allowZero ? "a partir de zero" : "maior que zero"} e no máximo 120.`, "validation");
  }
  return String(number);
}

function resourcesOf(dir: string): string {
  const file = path.join(dir, "runtime.json");
  if (!fs.existsSync(file)) {
    throw new AppError("O treino local ainda não registrou os recursos do detector.", "unavailable");
  }
  const runtime = JSON.parse(fs.readFileSync(file, "utf8")) as { recursos?: string };
  if (!runtime.recursos) {
    throw new AppError("O registro do treino não informa os recursos.", "unavailable");
  }
  return runtime.recursos;
}
