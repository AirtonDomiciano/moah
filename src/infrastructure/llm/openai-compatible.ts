import { AppError } from "../../domain/errors.js";
import { LlmProviderError } from "../../domain/llm.js";
import type { LlmCompletion, LlmCompletionRequest, LlmProvider, LlmToolCall, LlmUsage } from "../../domain/llm.js";

export interface OpenAiCompatibleOptions {
  baseUrl: string;
  model: string;
  timeoutMs: number;
  apiKey: string | null;
  fetchImpl?: typeof fetch;
}

export class OpenAiCompatibleProvider implements LlmProvider {
  readonly id = "openai-compatible" as const;
  readonly model: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly apiKey: string | null;
  private readonly fetchImpl: typeof fetch;

  constructor(options: OpenAiCompatibleOptions) {
    this.model = options.model;
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.timeoutMs = options.timeoutMs;
    this.apiKey = options.apiKey;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async complete(request: LlmCompletionRequest): Promise<LlmCompletion> {
    const timeout = AbortSignal.timeout(this.timeoutMs);
    const signal = request.signal ? AbortSignal.any([request.signal, timeout]) : timeout;
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (this.apiKey) {
      headers.authorization = `Bearer ${this.apiKey}`;
    }
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: this.model,
          messages: request.messages.map(toWireMessage),
          ...(request.responseSchema ? { response_format: { type: "json_schema", json_schema: { ...request.responseSchema, strict: true } }, temperature: 0 }
            : request.responseFormat === "json" ? { response_format: { type: "json_object" } } : {}),
          ...((request.responseFormat === "json" || request.responseSchema) && /^http:\/\/(127\.0\.0\.1|localhost):11434\/v1$/.test(this.baseUrl) ? { reasoning_effort: "none" } : {}),
          ...(request.tools.length ? { tools: request.tools.map((tool) => ({
            type: "function",
            function: { name: tool.name, description: tool.description, parameters: tool.parameters },
          })),
          tool_choice: "auto" } : {}),
        }),
        signal,
      });
    } catch (error) {
      throw connectionError(error);
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new LlmProviderError(`O modelo respondeu HTTP ${response.status}.`, response.status === 401 || response.status === 403 ? "autenticacao" : "http", response.status);
    }
    let raw: string;
    try { raw = await response.text(); } catch (error) { throw connectionError(error); }
    if (raw.length > 1_000_000) {
      throw new LlmProviderError("A resposta do modelo excedeu o limite aceito.", "resposta_invalida");
    }
    let body: unknown;
    try {
      body = JSON.parse(raw) as unknown;
    } catch {
      throw new LlmProviderError("A resposta do modelo não é JSON.", "resposta_invalida");
    }
    const usage = readUsage(body);
    return { provider: this.id, model: this.model, ...readCompletion(body), ...(usage ? { usage } : {}) };
  }
}

function toWireMessage(message: LlmCompletionRequest["messages"][number]): Record<string, unknown> {
  if (message.role === "tool") {
    return { role: "tool", tool_call_id: message.toolCallId ?? "", content: message.content };
  }
  if (message.role === "assistant" && message.toolCalls && message.toolCalls.length > 0) {
    return {
      role: "assistant",
      content: message.content || null,
      tool_calls: message.toolCalls.map((call) => ({
        id: call.id,
        type: "function",
        function: {
          name: call.name,
          arguments: typeof call.arguments === "string" ? call.arguments : JSON.stringify(call.arguments ?? {}),
        },
      })),
    };
  }
  return { role: message.role, content: message.content };
}

function readCompletion(body: unknown): Pick<LlmCompletion, "content" | "toolCalls"> {
  if (typeof body !== "object" || body === null) {
    throw new LlmProviderError("Resposta do modelo sem mensagem.", "resposta_invalida");
  }
  const choices = (body as { choices?: unknown }).choices;
  const first = Array.isArray(choices) ? choices[0] : undefined;
  if (typeof first !== "object" || first === null) {
    throw new LlmProviderError("Resposta do modelo sem mensagem.", "resposta_invalida");
  }
  const message = (first as { message?: unknown }).message;
  if (typeof message !== "object" || message === null) {
    throw new LlmProviderError("Resposta do modelo sem mensagem.", "resposta_invalida");
  }
  const record = message as { content?: unknown; tool_calls?: unknown };
  const content = typeof record.content === "string" ? record.content : null;
  const toolCalls = Array.isArray(record.tool_calls) ? record.tool_calls.map(readToolCall) : [];
  if ((record.tool_calls != null && !Array.isArray(record.tool_calls)) || (content === null && !toolCalls.length)) {
    throw new LlmProviderError("Resposta sem conteúdo válido.", "resposta_invalida");
  }
  return { content, toolCalls };
}

function readToolCall(value: unknown, index: number): LlmToolCall {
  if (typeof value !== "object" || value === null) {
    throw new LlmProviderError("Chamada de ferramenta inválida na resposta do modelo.", "resposta_invalida");
  }
  const record = value as { id?: unknown; function?: unknown };
  const fn = record.function;
  if (typeof fn !== "object" || fn === null) {
    throw new LlmProviderError("Chamada de ferramenta inválida na resposta do modelo.", "resposta_invalida");
  }
  const name = (fn as { name?: unknown }).name;
  if (typeof name !== "string" || name.trim() === "") {
    throw new LlmProviderError("Chamada de ferramenta sem nome.", "resposta_invalida");
  }
  const id = typeof record.id === "string" && record.id.trim() !== "" ? record.id : `call_${index}`;
  return { id, name: name.trim(), arguments: (fn as { arguments?: unknown }).arguments ?? {} };
}

function readUsage(body: unknown): LlmUsage | null {
  if (typeof body !== "object" || body === null) return null;
  const record = body as { usage?: unknown; eval_count?: unknown; eval_duration?: unknown; prompt_eval_count?: unknown };
  const usage: LlmUsage = {};
  if (typeof record.usage === "object" && record.usage !== null) {
    const tokens = record.usage as { prompt_tokens?: unknown; completion_tokens?: unknown };
    const input = tokenCount(tokens.prompt_tokens);
    const output = tokenCount(tokens.completion_tokens);
    if (input !== null) usage.inputTokens = input;
    if (output !== null) usage.outputTokens = output;
  }
  const evalCount = tokenCount(record.eval_count);
  const promptCount = tokenCount(record.prompt_eval_count);
  if (usage.outputTokens === undefined && evalCount !== null) usage.outputTokens = evalCount;
  if (usage.inputTokens === undefined && promptCount !== null) usage.inputTokens = promptCount;
  if (typeof record.eval_duration === "number" && record.eval_duration > 0 && evalCount !== null) {
    usage.tokensPerSecond = evalCount / (record.eval_duration / 1_000_000_000);
  }
  return usage.inputTokens !== undefined || usage.outputTokens !== undefined || usage.tokensPerSecond !== undefined ? usage : null;
}

function tokenCount(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return value;
}

function connectionError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }
  const name = error instanceof Error ? error.name : "";
  const code = safeTransportCode(error);
  if (name === "TimeoutError" || code === "ETIMEDOUT" || code?.endsWith("_TIMEOUT")) {
    return new LlmProviderError("Tempo esgotado ao consultar o modelo.", "timeout", undefined, code);
  }
  if (name === "AbortError") {
    return new LlmProviderError("Consulta ao modelo cancelada.", "cancelado");
  }
  return new LlmProviderError("Modelo indisponível. Verifique o endereço configurado.", "conexao", undefined, code);
}

function safeTransportCode(error: unknown): string | null {
  let current = error;
  for (let depth = 0; depth < 4 && typeof current === "object" && current !== null; depth++) {
    const candidate = current as { code?: unknown; cause?: unknown };
    if (typeof candidate.code === "string" && ["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH", "UND_ERR_SOCKET", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT"].includes(candidate.code)) {
      return candidate.code;
    }
    current = candidate.cause;
  }
  return null;
}
