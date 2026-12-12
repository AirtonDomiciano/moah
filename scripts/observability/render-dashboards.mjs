import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../infra/observability/grafana/dashboards");
fs.mkdirSync(root, { recursive: true });

const prometheus = { type: "prometheus", uid: "prometheus" };
const loki = { type: "loki", uid: "loki" };
const tempo = { type: "tempo", uid: "tempo" };

function dashboard(uid, title, panels, extraLinks = []) {
  return {
    uid,
    title,
    timezone: "browser",
    schemaVersion: 39,
    refresh: "10s",
    time: { from: "now-6h", to: "now" },
    tags: ["moah", "observabilidade"],
    fiscalYearStartMonth: 0,
    graphTooltip: 1,
    editable: false,
    links: [
      { title: "Visão geral", type: "link", url: "/d/moah-visao-geral", keepTime: true },
      { title: "Voz", type: "link", url: "/d/moah-pipeline-voz", keepTime: true },
      { title: "Inteligência artificial", type: "link", url: "/d/moah-inteligencia", keepTime: true },
      { title: "Agentes", type: "link", url: "/d/moah-agentes", keepTime: true },
      { title: "Erros", type: "link", url: "/d/moah-erros", keepTime: true },
      { title: "Hardware", type: "link", url: "/d/moah-hardware", keepTime: true },
      ...extraLinks,
    ],
    templating: {
      list: [
        {
          name: "synthetic",
          label: "Origem",
          type: "custom",
          query: "false,true",
          current: { text: "execução", value: "false" },
          options: [
            { text: "execução", value: "false", selected: true },
            { text: "sonda", value: "true", selected: false },
          ],
        },
        {
          name: "dominio",
          label: "Domínio",
          type: "custom",
          query: ".*,pessoal,imex,aluai",
          includeAll: false,
          current: { text: "todos", value: ".*" },
          options: [
            { text: "todos", value: ".*", selected: true },
            { text: "pessoal", value: "pessoal", selected: false },
            { text: "imex", value: "imex", selected: false },
            { text: "aluai", value: "aluai", selected: false },
          ],
        },
      ],
    },
    panels,
  };
}

function grid(panel, x, y, w, h) {
  return { ...panel, gridPos: { x, y, w, h } };
}

function stat(id, title, expr, unit = "short") {
  return {
    id,
    type: "stat",
    title,
    datasource: prometheus,
    targets: [{ refId: "A", datasource: prometheus, expr }],
    fieldConfig: {
      defaults: {
        unit,
        noValue: "Sem dados",
        thresholds: { mode: "absolute", steps: [{ color: "blue", value: null }] },
      },
      overrides: [],
    },
    options: { reduceOptions: { calcs: ["lastNotNull"] }, colorMode: "value", graphMode: "area", textMode: "auto" },
  };
}

function timeseries(id, title, targets, unit = "short") {
  return {
    id,
    type: "timeseries",
    title,
    datasource: prometheus,
    targets: targets.map((target, index) => ({
      refId: String.fromCharCode(65 + index),
      datasource: prometheus,
      legendFormat: target.legend,
      expr: target.expr,
    })),
    fieldConfig: {
      defaults: { unit, noValue: "Sem dados", custom: { drawStyle: "line", fillOpacity: 10, spanNulls: false } },
      overrides: [],
    },
    options: { tooltip: { mode: "multi" }, legend: { displayMode: "list", placement: "bottom" } },
  };
}

function table(id, title, expr) {
  return {
    id,
    type: "table",
    title,
    datasource: prometheus,
    targets: [{ refId: "A", datasource: prometheus, expr, format: "table", instant: true }],
    fieldConfig: { defaults: { noValue: "Sem dados", custom: { align: "auto" } }, overrides: [] },
    options: { showHeader: true, sortBy: [{ displayName: "Value", desc: true }] },
  };
}

function logs(id, title, expr) {
  return {
    id,
    type: "logs",
    title,
    datasource: loki,
    targets: [{ refId: "A", datasource: loki, expr }],
    options: {
      showTime: true,
      showLabels: false,
      showCommonLabels: false,
      wrapLogMessage: true,
      prettifyLogMessage: true,
      enableLogDetails: true,
      dedupStrategy: "none",
      sortOrder: "Descending",
    },
  };
}

const syn = 'synthetic="$synthetic"';
const dom = 'domain=~"$dominio"';

const visao = [
  grid(stat(1, "Sessões de voz", `sum(increase(moah_voice_sessions_total{${syn},${dom}}[1h]))`), 0, 0, 4, 4),
  grid(stat(2, "Interações", `sum(increase(moah_voice_turns_total{${syn}}[1h]))`), 4, 0, 4, 4),
  grid(stat(3, "Taxa de sucesso", `sum(rate(moah_dialogue_decisions_total{${syn},${dom},status="success"}[15m])) / clamp_min(sum(rate(moah_dialogue_decisions_total{${syn},${dom}}[15m])), 1e-9)`, "percentunit"), 8, 0, 4, 4),
  grid(stat(4, "Taxa de erro", `sum(rate(moah_dialogue_decisions_total{${syn},${dom},status="error"}[15m])) / clamp_min(sum(rate(moah_dialogue_decisions_total{${syn},${dom}}[15m])), 1e-9)`, "percentunit"), 12, 0, 4, 4),
  grid(stat(5, "Latência média do turno", `histogram_sum(sum(rate(moah_voice_pipeline_duration_seconds{${syn}}[15m]))) / clamp_min(histogram_count(sum(rate(moah_voice_pipeline_duration_seconds{${syn}}[15m]))), 1e-9)`, "s"), 16, 0, 4, 4),
  grid(stat(6, "Latência P95 do turno", `histogram_quantile(0.95, sum(rate(moah_voice_pipeline_duration_seconds[15m])))`, "s"), 20, 0, 4, 4),
  grid(timeseries(7, "Decisões ao longo do tempo", [
    { expr: `sum by (status) (rate(moah_dialogue_decisions_total{${syn},${dom}}[5m]))`, legend: "{{status}}" },
  ]), 0, 4, 14, 8),
  grid(table(8, "Modelo observado", `topk(5, sum by (model) (increase(moah_llm_requests_total{${syn}}[6h])))`), 14, 4, 10, 8),
  grid(table(9, "Ferramentas mais usadas", `topk(8, sum by (tool) (increase(moah_tool_executions_total{${syn},${dom}}[6h])))`), 0, 12, 12, 8),
  grid(logs(10, "Últimos erros", `{service_name="moah"} | json | level="error"`), 12, 12, 12, 8),
];

const voz = [
  grid(stat(1, "Ativações aceitas", `sum(increase(moah_voice_wake_word_total{${syn},result="accepted"}[6h]))`), 0, 0, 6, 4),
  grid(stat(2, "Ativações rejeitadas", `sum(increase(moah_voice_wake_word_total{${syn},result="rejected"}[6h]))`), 6, 0, 6, 4),
  grid(stat(3, "Tempo de captura P95", `histogram_quantile(0.95, sum(rate(moah_voice_stage_duration_seconds{${syn},stage="capture"}[15m])))`, "s"), 12, 0, 4, 4),
  grid(stat(4, "Tempo de transcrição P95", `histogram_quantile(0.95, sum(rate(moah_voice_transcription_duration_seconds{${syn}}[15m])))`, "s"), 16, 0, 4, 4),
  grid(stat(5, "Tempo de interpretação P95", `histogram_quantile(0.95, sum(rate(moah_voice_stage_duration_seconds{${syn},stage="interpret"}[15m])))`, "s"), 20, 0, 4, 4),
  grid(timeseries(6, "Latência por etapa", [
    { expr: `histogram_quantile(0.95, sum by (stage) (rate(moah_voice_stage_duration_seconds{${syn}}[5m])))`, legend: "{{stage}}" },
  ], "s"), 0, 4, 24, 8),
  grid(stat(7, "Execução P95", `histogram_quantile(0.95, sum(rate(moah_voice_stage_duration_seconds{${syn},stage="execute"}[15m])))`, "s"), 0, 12, 6, 4),
  grid(stat(8, "Síntese P95", `histogram_quantile(0.95, sum(rate(moah_voice_synthesis_duration_seconds{${syn}}[15m])))`, "s"), 6, 12, 6, 4),
  grid(stat(9, "Turno P95", `histogram_quantile(0.95, sum(rate(moah_voice_pipeline_duration_seconds{${syn}}[15m])))`, "s"), 12, 12, 6, 4),
  grid(stat(10, "Turno médio", `histogram_sum(sum(rate(moah_voice_pipeline_duration_seconds{${syn}}[15m]))) / clamp_min(histogram_count(sum(rate(moah_voice_pipeline_duration_seconds{${syn}}[15m]))), 1e-9)`, "s"), 18, 12, 6, 4),
];

const ia = [
  grid(timeseries(1, "Inferências por minuto", [
    { expr: `sum by (model) (rate(moah_llm_requests_total{${syn}}[1m])) * 60`, legend: "{{model}}" },
  ], "cpm"), 0, 0, 12, 8),
  grid(stat(2, "Tempo médio de inferência", `histogram_sum(sum(rate(moah_llm_request_duration_seconds{${syn}}[15m]))) / clamp_min(histogram_count(sum(rate(moah_llm_request_duration_seconds{${syn}}[15m]))), 1e-9)`, "s"), 12, 0, 6, 4),
  grid(stat(3, "Tokens consumidos", `sum(increase(moah_llm_tokens_total{${syn}}[6h]))`), 18, 0, 6, 4),
  grid(stat(4, "Erros de contrato", `sum(increase(moah_llm_contract_errors_total{${syn}}[6h]))`), 12, 4, 4, 4),
  grid(stat(5, "Falhas de conexão", `sum(increase(moah_llm_errors_total{${syn},category="conexao"}[6h]))`), 16, 4, 4, 4),
  grid(stat(6, "Fallbacks determinísticos", `sum(increase(moah_llm_fallback_total{${syn}}[6h]))`), 20, 4, 4, 4),
  grid(table(7, "Distribuição das decisões", `sum by (decision) (increase(moah_dialogue_decisions_total{${syn},${dom}}[6h]))`), 0, 8, 8, 8),
  grid(stat(8, "Esclarecimentos", `sum(increase(moah_dialogue_clarifications_total{${syn},${dom}}[6h]))`), 8, 8, 4, 4),
  grid(stat(9, "Confirmações", `sum(increase(moah_dialogue_confirmations_total{${syn},${dom}}[6h]))`), 12, 8, 4, 4),
  grid(timeseries(10, "Comparação entre modelos", [
    { expr: `histogram_quantile(0.95, sum by (model) (rate(moah_llm_request_duration_seconds{${syn}}[5m])))`, legend: "{{model}}" },
  ], "s"), 16, 8, 8, 8),
  grid(timeseries(11, "Erros por categoria", [
    { expr: `sum by (category) (rate(moah_llm_errors_total{${syn}}[5m]))`, legend: "{{category}}" },
  ]), 0, 16, 24, 8),
];

const agentes = [
  grid(timeseries(1, "Execuções por agente", [
    { expr: `sum by (agent) (rate(moah_agent_executions_total{${syn}}[5m]))`, legend: "{{agent}}" },
  ]), 0, 0, 12, 8),
  grid(timeseries(2, "Execuções por ferramenta", [
    { expr: `sum by (tool) (rate(moah_tool_executions_total{${syn},${dom}}[5m]))`, legend: "{{tool}}" },
  ]), 12, 0, 12, 8),
  grid(stat(3, "Tempo de resposta P95", `histogram_quantile(0.95, sum(rate(moah_tool_execution_duration_seconds{${syn}}[15m])))`, "s"), 0, 8, 6, 4),
  grid(stat(4, "Sucessos", `sum(increase(moah_tool_executions_total{${syn},${dom},status="success"}[6h]))`), 6, 8, 4, 4),
  grid(stat(5, "Falhas", `sum(increase(moah_tool_errors_total{${syn}}[6h]))`), 10, 8, 4, 4),
  grid(stat(6, "Bloqueios", `sum(increase(moah_agent_executions_total{${syn},status="blocked"}[6h]))`), 14, 8, 5, 4),
  grid(stat(7, "Delegações ao Cursor", `sum(increase(moah_agent_executions_total{${syn},agent="cursor"}[6h]))`), 19, 8, 5, 4),
  grid(table(8, "Status dos agentes", `sum by (agent, status) (increase(moah_agent_executions_total{${syn}}[6h]))`), 0, 12, 12, 8),
  grid(logs(9, "Reviews e duplicidades", `{service_name="moah"} | json | event=~"agent.execute|agent.duplicate"`), 12, 12, 12, 8),
];

const erros = [
  grid(timeseries(1, "Erros por categoria", [
    { expr: `sum by (category) (rate(moah_llm_errors_total{${syn}}[5m]))`, legend: "{{category}}" },
  ]), 0, 0, 12, 8),
  grid(timeseries(2, "Erros por ferramenta", [
    { expr: `sum by (tool) (rate(moah_tool_errors_total{${syn}}[5m]))`, legend: "{{tool}}" },
  ]), 12, 0, 12, 8),
  grid(logs(3, "Eventos de falha", `{service_name="moah"} | json | level=~"error|warn"`), 0, 8, 14, 10),
  grid(logs(4, "Consulta por traceId", `{service_name="moah"} | json | traceId=~"$traceId"`), 14, 8, 10, 5),
  grid(logs(5, "Consulta por sessionId", `{service_name="moah"} | json | sessionId=~"$sessionId"`), 14, 13, 10, 5),
  grid({
    id: 6,
    type: "text",
    title: "Como abrir o trace",
    options: {
      mode: "markdown",
      content: "No log, o campo `traceId` abre o trace no Tempo. Cole o mesmo identificador na variável **traceId** para filtrar os eventos deste painel. `sessionId` reúne os turnos da conversa sem virar label de métrica.",
    },
  }, 0, 18, 24, 4),
];

const traceVar = {
  name: "traceId",
  label: "traceId",
  type: "textbox",
  current: { text: ".*", value: ".*" },
  options: [{ text: ".*", value: ".*" }],
  query: ".*",
};
const sessionVar = {
  name: "sessionId",
  label: "sessionId",
  type: "textbox",
  current: { text: ".*", value: ".*" },
  options: [{ text: ".*", value: ".*" }],
  query: ".*",
};

const hardware = [
  grid(stat(1, "CPU", `100 * (1 - avg(rate(node_cpu_seconds_total{mode="idle"}[1m])))`, "percent"), 0, 0, 4, 4),
  grid(stat(2, "Memória", `(1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes) * 100`, "percent"), 4, 0, 4, 4),
  grid(stat(3, "Disco livre", `node_filesystem_avail_bytes{fstype!~"tmpfs|overlay|squashfs",mountpoint="/"}`, "bytes"), 8, 0, 4, 4),
  grid(stat(4, "GPU", `DCGM_FI_DEV_GPU_UTIL`, "percent"), 12, 0, 4, 4),
  grid(stat(5, "VRAM usada", `DCGM_FI_DEV_FB_USED`, "decmbytes"), 16, 0, 4, 4),
  grid(stat(6, "Temperatura da GPU", `DCGM_FI_DEV_GPU_TEMP`, "celsius"), 20, 0, 4, 4),
  grid(timeseries(7, "Uso de CPU e memória", [
    { expr: `100 * (1 - avg(rate(node_cpu_seconds_total{mode="idle"}[1m])))`, legend: "CPU" },
    { expr: `(1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes) * 100`, legend: "Memória" },
  ], "percent"), 0, 4, 12, 8),
  grid(timeseries(8, "GPU, VRAM e energia", [
    { expr: `DCGM_FI_DEV_GPU_UTIL`, legend: "Utilização" },
    { expr: `DCGM_FI_DEV_POWER_USAGE`, legend: "Potência (W)" },
  ]), 12, 4, 12, 8),
  grid({
    id: 9,
    type: "text",
    title: "Limitações deste painel",
    options: {
      mode: "markdown",
      content: "CPU, memória e disco vêm do Node Exporter, no perfil `hardware`. GPU, VRAM, temperatura e potência vêm do DCGM Exporter e só aparecem se o runtime NVIDIA do Docker estiver instalado. Esta entrega não altera driver nem configuração da GPU. Sem o exportador, os painéis ficam em **Sem dados**.",
    },
  }, 0, 12, 24, 5),
];

function write(name, value) {
  fs.writeFileSync(path.join(root, name), `${JSON.stringify(value, null, 2)}\n`);
}

const errosDash = dashboard("moah-erros", "MOAH | Erros e diagnóstico", erros);
errosDash.templating.list.push(traceVar, sessionVar);
write("moah-visao-geral.json", dashboard("moah-visao-geral", "MOAH | Visão geral", visao));
write("moah-pipeline-voz.json", dashboard("moah-pipeline-voz", "MOAH | Pipeline de voz", voz));
write("moah-inteligencia.json", dashboard("moah-inteligencia", "MOAH | Inteligência artificial", ia));
write("moah-agentes.json", dashboard("moah-agentes", "MOAH | Agentes e ferramentas", agentes));
write("moah-erros.json", errosDash);
write("moah-hardware.json", dashboard("moah-hardware", "MOAH | Hardware", hardware));
console.log("Dashboards gravados em", root);
