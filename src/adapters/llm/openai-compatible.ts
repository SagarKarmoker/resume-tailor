import type { LlmCompletion, LlmCompletionRequest, LlmGateway } from "@/ports/llm-gateway";
import { AppError } from "@/lib/errors";

/**
 * OpenAI-compatible chat completions adapter (ADR-0011).
 *
 * Works with any gateway that speaks `/chat/completions`: OpenAI, a DeepSeek proxy, vLLM, Ollama.
 * Rules that matter here:
 *
 * - the API key stays in this process and is never put in an error message, a response body or a log;
 * - transient failures (429, 5xx, network) are retried twice with jittered backoff;
 * - every failure becomes `MODEL_UNAVAILABLE` (503) so the edge never leaks provider text.
 */
export interface OpenAiCompatibleOptions {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
  maxRetries?: number;
  fetchImpl?: typeof fetch;
}

interface ChatCompletionPayload {
  model?: string;
  choices?: { message?: { content?: unknown }; finish_reason?: string }[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

const RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class OpenAiCompatibleGateway implements LlmGateway {
  readonly #baseUrl: string;
  readonly #apiKey: string;
  readonly #timeoutMs: number;
  readonly #maxRetries: number;
  readonly #fetch: typeof fetch;

  constructor(options: OpenAiCompatibleOptions) {
    this.#baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.#apiKey = options.apiKey;
    this.#timeoutMs = options.timeoutMs ?? 60_000;
    this.#maxRetries = options.maxRetries ?? 2;
    this.#fetch = options.fetchImpl ?? fetch;
  }

  async complete(request: LlmCompletionRequest): Promise<LlmCompletion> {
    if (this.#apiKey.trim().length === 0) {
      throw new AppError(
        "MODEL_UNAVAILABLE",
        "The model provider is not configured. Set LLM_API_KEY on the server.",
      );
    }

    const startedAt = Date.now();
    const body = JSON.stringify({
      model: request.model,
      messages: request.messages,
      ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
      ...(request.maxTokens !== undefined ? { max_tokens: request.maxTokens } : {}),
      ...(request.json === true ? { response_format: { type: "json_object" } } : {}),
      stream: false,
    });

    let lastFailure = "unknown error";

    for (let attempt = 0; attempt <= this.#maxRetries; attempt += 1) {
      const timeout = AbortSignal.timeout(this.#timeoutMs);
      const signal = request.signal ? AbortSignal.any([request.signal, timeout]) : timeout;

      try {
        const response = await this.#fetch(`${this.#baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${this.#apiKey}`,
          },
          body,
          signal,
        });

        if (!response.ok) {
          lastFailure = `status ${response.status}`;
          if (RETRYABLE_STATUS.has(response.status) && attempt < this.#maxRetries) {
            await sleep(250 * 2 ** attempt);
            continue;
          }
          throw new AppError("MODEL_UNAVAILABLE", "The model provider rejected the request", {
            details: { status: response.status },
          });
        }

        const payload = (await response.json()) as ChatCompletionPayload;
        const choice = payload.choices?.[0];
        const text = choice?.message?.content;
        if (typeof text !== "string" || text.trim().length === 0) {
          // Reasoning models spend the budget thinking first: an empty answer with
          // finish_reason "length" means the token limit, not a broken provider.
          throw new AppError(
            "MODEL_UNAVAILABLE",
            choice?.finish_reason === "length"
              ? "The model ran out of output tokens before answering"
              : "The model provider returned an empty response",
            { details: { finishReason: choice?.finish_reason ?? "unknown" } },
          );
        }

        return {
          text,
          model: payload.model ?? request.model,
          usage: {
            promptTokens: payload.usage?.prompt_tokens ?? 0,
            completionTokens: payload.usage?.completion_tokens ?? 0,
            totalTokens: payload.usage?.total_tokens ?? 0,
          },
          latencyMs: Date.now() - startedAt,
        };
      } catch (error) {
        if (error instanceof AppError) throw error;

        const aborted = error instanceof Error && error.name === "AbortError";
        lastFailure = aborted ? "timeout" : "network error";
        if (attempt < this.#maxRetries && request.signal?.aborted !== true) {
          await sleep(250 * 2 ** attempt);
          continue;
        }

        throw new AppError(
          "MODEL_UNAVAILABLE",
          aborted
            ? "The model provider did not answer in time"
            : "The model provider could not be reached",
          { cause: error, details: { failure: lastFailure } },
        );
      }
    }

    throw new AppError("MODEL_UNAVAILABLE", "The model provider could not be reached", {
      details: { failure: lastFailure },
    });
  }
}
