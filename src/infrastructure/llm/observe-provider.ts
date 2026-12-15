import { LlmProviderError, type LlmCompletionRequest, type LlmProvider } from "../../domain/llm.js";
import { recordLlm } from "../../domain/observability.js";

/** Mede a chamada sem alterar o erro, o corpo nem o contrato devolvido ao diálogo. */
export function observeLlmProvider(inner: LlmProvider): LlmProvider {
  return {
    id: inner.id,
    model: inner.model,
    async complete(request: LlmCompletionRequest) {
      const started = Date.now();
      try {
        const completion = await inner.complete(request);
        recordLlm({
          provider: inner.id,
          model: completion.model,
          durationMs: Date.now() - started,
          status: "success",
          inputTokens: completion.usage?.inputTokens ?? null,
          outputTokens: completion.usage?.outputTokens ?? null,
          tokensPerSecond: completion.usage?.tokensPerSecond ?? null,
        });
        return completion;
      } catch (error) {
        const providerError = error instanceof LlmProviderError ? error : null;
        recordLlm({
          provider: inner.id,
          model: inner.model,
          durationMs: Date.now() - started,
          status: "error",
          category: providerError?.category ?? "falha_inferencia",
          codigoTransporte: providerError?.httpStatus ?? null,
        });
        throw error;
      }
    },
  };
}
