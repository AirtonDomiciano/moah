import net from "node:net";
import { AppError } from "../../domain/errors.js";

export interface YogurtToolResult {
  text: string;
  isError: boolean;
}

export type YogurtCall = (name: string, args: Record<string, unknown>) => Promise<YogurtToolResult>;

const MAX_LINE = 2 * 1024 * 1024;

/**
 * Cliente mínimo do MCP do Yogurt: uma linha JSON-RPC por mensagem, no socket Unix local.
 * Não registra o texto devolvido.
 */
export async function yogurtSession<T>(
  socketPath: string,
  timeoutMs: number,
  run: (call: YogurtCall) => Promise<T>,
): Promise<T> {
  const socket = net.createConnection(socketPath);
  socket.setEncoding("utf8");
  let buffer = "";
  const lines: string[] = [];
  const waiters: Array<(line: string) => void> = [];
  let failed: AppError | null = null;
  let done = false;

  const wake = (line: string): void => {
    const waiter = waiters.shift();
    if (waiter) {
      waiter(line);
      return;
    }
    lines.push(line);
  };

  const fail = (error: AppError): void => {
    if (done || failed) {
      return;
    }
    failed = error;
    socket.destroy();
    while (waiters.length > 0) {
      waiters.shift()?.("");
    }
  };

  const nextLine = (): Promise<string> => {
    const queued = lines.shift();
    if (queued !== undefined) {
      return Promise.resolve(queued);
    }
    return new Promise((resolve) => waiters.push(resolve));
  };

  socket.on("data", (chunk: string) => {
    buffer += chunk;
    if (buffer.length > MAX_LINE) {
      fail(new AppError("A resposta do Yogurt passou do limite local.", "unavailable"));
      return;
    }
    let newline = buffer.indexOf("\n");
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) {
        wake(line);
      }
      newline = buffer.indexOf("\n");
    }
  });
  socket.on("timeout", () => fail(new AppError("O Yogurt não respondeu a tempo.", "unavailable")));
  socket.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT" || error.code === "ECONNREFUSED") {
      fail(new AppError("O socket do Yogurt não está disponível. Abra o Yogurt e ligue Settings → AI apps.", "unavailable"));
      return;
    }
    fail(new AppError("Não foi possível falar com o socket do Yogurt.", "unavailable"));
  });

  try {
    await new Promise<void>((resolve, reject) => {
      socket.once("connect", () => resolve());
      socket.once("error", () => reject(failed ?? new AppError("Não foi possível falar com o socket do Yogurt.", "unavailable")));
    });
    socket.setTimeout(timeoutMs);
    let nextId = 1;
    const request = async (method: string, params: Record<string, unknown>, expectReply: boolean): Promise<unknown> => {
      if (failed) {
        throw failed;
      }
      const message = expectReply
        ? { jsonrpc: "2.0", id: nextId++, method, params }
        : { jsonrpc: "2.0", method, params };
      socket.write(`${JSON.stringify(message)}\n`);
      if (!expectReply) {
        return null;
      }
      const line = await nextLine();
      if (failed) {
        throw failed;
      }
      if (!line) {
        throw new AppError("O Yogurt encerrou a conexão.", "unavailable");
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(line) as unknown;
      } catch {
        throw new AppError("O Yogurt devolveu uma resposta que não é JSON.", "unavailable");
      }
      if (typeof parsed !== "object" || parsed === null) {
        throw new AppError("O Yogurt devolveu uma resposta vazia.", "unavailable");
      }
      const body = parsed as { error?: { message?: string }; result?: unknown };
      if (body.error) {
        throw new AppError("O Yogurt recusou a chamada MCP.", "unavailable");
      }
      return body.result;
    };

    await request(
      "initialize",
      {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "moah", version: "0.1.0" },
      },
      true,
    );
    await request("notifications/initialized", {}, false);
    return await run(async (name, args) => {
      const result = await request("tools/call", { name, arguments: args }, true);
      return readToolResult(result);
    });
  } finally {
    done = true;
    socket.destroy();
  }
}

function readToolResult(result: unknown): YogurtToolResult {
  if (typeof result !== "object" || result === null) {
    throw new AppError("O Yogurt devolveu uma ferramenta sem conteúdo.", "unavailable");
  }
  const body = result as { isError?: unknown; content?: unknown };
  const content = Array.isArray(body.content) ? body.content[0] : undefined;
  const text =
    typeof content === "object" && content !== null && typeof (content as { text?: unknown }).text === "string"
      ? (content as { text: string }).text
      : "";
  return { text, isError: body.isError === true };
}

export function yogurtAccessOff(text: string): boolean {
  return /connecting AI apps turned off|Let AI apps make changes/i.test(text);
}
