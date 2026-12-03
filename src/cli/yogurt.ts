import { isDomain } from "../domain/constants.js";
import { AppError } from "../domain/errors.js";
import { parseCivilDate } from "../domain/time.js";
import { loadConfig, writeYogurtConfig, type YogurtConfig } from "../infrastructure/config.js";
import { resolveDirs } from "../infrastructure/paths.js";
import {
  listYogurtMeetings,
  localClock,
  readYogurtMeeting,
  registerYogurtAction,
  searchYogurt,
  writeTranscriptFile,
  yogurtStatus,
  chooseMeeting,
  type YogurtRuntime,
} from "../application/yogurt/read.js";
import { renderBrief } from "../application/yogurt/voice.js";
import { one, rejectUnknown, type ParsedArgs } from "./parse-args.js";
import { printJson } from "./present.js";

export async function handleYogurt(
  parsed: ParsedArgs,
  context: { dataDir: string; timeZone: string; now: () => Date },
): Promise<boolean> {
  if (parsed.positionals[0] !== "yogurt") {
    return false;
  }
  const action = parsed.positionals[1] ?? "estado";
  const dirs = resolveDirs();
  if (action === "habilitar" || action === "desabilitar") {
    rejectUnknown(parsed.options, ["socket"]);
    const current = loadConfig(dirs.configDir).yogurt;
    const socket = one(parsed.options, "socket");
    if (socket !== null && !socket.startsWith("/")) {
      throw new AppError("yogurt.socket deve ser um caminho absoluto.", "validation");
    }
    const yogurt: YogurtConfig = {
      habilitado: action === "habilitar",
      socket: socket ?? current.socket,
      timeoutMs: current.timeoutMs,
    };
    writeYogurtConfig(dirs.configDir, yogurt);
  }
  const config = loadConfig(dirs.configDir);
  const runtime: YogurtRuntime = {
    context: { dataDir: context.dataDir, timeZone: context.timeZone, now: context.now },
    config: config.yogurt,
  };
  if (action === "estado" || action === "habilitar" || action === "desabilitar") {
    rejectUnknown(parsed.options, action === "estado" ? [] : ["socket"]);
    emit(await yogurtStatus(runtime), parsed.json);
    return true;
  }
  if (action === "listar") {
    rejectUnknown(parsed.options, ["de", "ate", "texto"]);
    const meetings = await listYogurtMeetings(runtime, {
      from: optionalDate(one(parsed.options, "de")),
      to: optionalDate(one(parsed.options, "ate")),
      text: one(parsed.options, "texto"),
    });
    emit(
      {
        reunioes: meetings.map((meeting) => ({
          ...meeting,
          horaLocal: localClock(meeting.start, context.timeZone),
        })),
      },
      parsed.json,
    );
    return true;
  }
  if (action === "buscar") {
    rejectUnknown(parsed.options, ["texto"]);
    const text = one(parsed.options, "texto");
    if (!text) {
      throw new AppError("Uso: moah yogurt buscar --texto <assunto>.", "validation");
    }
    emit({ resultados: await searchYogurt(runtime, text) }, parsed.json);
    return true;
  }
  if (action === "ver" || action === "resumo" || action === "acoes" || action === "transcricao") {
    const brief = await briefFromCommand(parsed, runtime);
    if (!brief) {
      return true;
    }
    if (action === "transcricao") {
      const file = one(parsed.options, "arquivo");
      if (file) {
        writeTranscriptFile(file, brief);
        emit({ arquivo: file, id: brief.id, linhas: brief.linhas.length }, parsed.json);
        return true;
      }
    }
    const view = action === "acoes" ? { id: brief.id, titulo: brief.title, acoes: brief.extracao.acoes, minhas: brief.minhasAcoes } : briefView(brief, context.timeZone);
    emit(view, parsed.json);
    return true;
  }
  if (action === "registrar") {
    rejectUnknown(parsed.options, ["id", "indice", "dominio"]);
    const id = one(parsed.options, "id");
    const indice = Number(one(parsed.options, "indice"));
    const domain = one(parsed.options, "dominio");
    if (!id || !domain || !isDomain(domain)) {
      throw new AppError("Uso: moah yogurt registrar --id <id> --indice <n> --dominio pessoal|imex|aluai.", "validation");
    }
    const saved = await registerYogurtAction(runtime, { id, indice, domain });
    emit(
      {
        id: saved.id,
        duplicada: saved.duplicate,
        dominio: saved.domain,
        aviso: saved.duplicate
          ? "A mesma ação já estava registrada. Nenhum registro novo foi criado."
          : "Proposta registrada só porque o comando pediu. O texto da reunião não executa ações.",
      },
      parsed.json,
    );
    return true;
  }
  throw new AppError(
    "Uso: moah yogurt estado|habilitar|desabilitar|listar|buscar|ver|resumo|acoes|transcricao|registrar.",
    "validation",
  );
}

async function briefFromCommand(parsed: ParsedArgs, runtime: YogurtRuntime) {
  const action = parsed.positionals[1];
  const allowed = action === "transcricao" ? ["id", "ultima", "data", "texto", "arquivo"] : ["id", "ultima", "data", "texto"];
  rejectUnknown(parsed.options, allowed);
  const id = one(parsed.options, "id");
  const ultima = one(parsed.options, "ultima");
  const data = one(parsed.options, "data");
  const texto = one(parsed.options, "texto");
  const selectors = [id, ultima, data, texto].filter((value) => value !== null).length;
  if (action !== "resumo" && action !== "ver" && action !== "acoes" && action !== "transcricao") {
    return null;
  }
  if (!id && ultima !== "sim" && !data && !texto) {
    throw new AppError("Informe --id, --ultima sim, --data AAAA-MM-DD ou --texto.", "validation");
  }
  if (id && selectors > 1) {
    throw new AppError("Use só um jeito de escolher a reunião.", "validation");
  }
  const chosen = await chooseMeeting(
    runtime,
    id
      ? { kind: "id", id }
      : ultima === "sim"
        ? { kind: "latest" }
        : data
          ? { kind: "day", date: parseCivilDate(data), text: texto }
          : { kind: "search", text: texto ?? "" },
  );
  if (chosen.kind === "none") {
    emit({ reunioes: [], aviso: "Não encontrei reunião no Yogurt para esse pedido." }, parsed.json);
    return null;
  }
  if (chosen.kind === "many") {
    emit(
      {
        escolha: chosen.meetings.map((meeting) => ({
          id: meeting.id,
          titulo: meeting.title,
          horaLocal: localClock(meeting.start, runtime.context.timeZone),
        })),
        aviso: "Há mais de uma reunião. Repita com --id.",
      },
      parsed.json,
    );
    return null;
  }
  return readYogurtMeeting(runtime, chosen.meeting.id);
}

function briefView(brief: Awaited<ReturnType<typeof readYogurtMeeting>>, timeZone: string) {
  return {
    id: brief.id,
    titulo: brief.title,
    inicio: brief.start,
    horaLocal: localClock(brief.start, timeZone),
    fim: brief.end,
    pessoas: brief.people,
    gravando: brief.recording,
    resumoFonte: brief.resumoFonte,
    resumo: brief.summary,
    notas: brief.myNotes,
    decisoes: brief.extracao.decisoes,
    sugestoes: brief.extracao.sugestoes,
    acoes: brief.extracao.acoes,
    minhasAcoes: brief.minhasAcoes,
    abertos: brief.extracao.abertos,
    processamento: brief.processamento,
    inferenciaRemota: brief.inferenciaRemota,
    texto: renderBrief(brief, timeZone),
  };
}

function optionalDate(value: string | null): string | null {
  return value ? parseCivilDate(value) : null;
}

function emit(value: unknown, json: boolean): void {
  if (json || !process.stdout.isTTY) {
    printJson(value);
    return;
  }
  if (typeof value === "object" && value !== null && "texto" in value && typeof (value as { texto: unknown }).texto === "string") {
    process.stdout.write(`${(value as { texto: string }).texto}\n`);
    return;
  }
  printJson(value);
}

