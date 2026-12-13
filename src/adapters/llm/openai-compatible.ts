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

interface ChatCompletionChunk {
  model?: string;
  choices?: { delta?: { content?: unknown }; finish_reason?: string }[];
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

  /**
   * True token streaming (R-72): `stream: true`, SSE `data:` lines parsed incrementally,
   * each `choices[0].delta.content` forwarded to `onDelta` as it arrives and appended to the
   * assembled text. Usage comes from a final usage chunk when the provider sends one, else 0s.
   * Error semantics mirror `complete()`: combined timeout/request signal, non-2xx →
   * `MODEL_UNAVAILABLE` with retry only before the first delta has been emitted (retrying a
   * partially streamed answer would duplicate chunks for the consumer).
   */
  async stream(
    request: LlmCompletionRequest,
    onDelta: (text: string) => void,
  ): Promise<LlmCompletion> {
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
      stream: true,
    });

    let lastFailure = "unknown error";

    for (let attempt = 0; attempt <= this.#maxRetries; attempt += 1) {
      const timeout = AbortSignal.timeout(this.#timeoutMs);
      const signal = request.signal ? AbortSignal.any([request.signal, timeout]) : timeout;
      let emitted = false;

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
          await response.body?.cancel().catch(() => undefined);
          if (RETRYABLE_STATUS.has(response.status) && attempt < this.#maxRetries) {
            await sleep(250 * 2 ** attempt);
            continue;
          }
          throw new AppError("MODEL_UNAVAILABLE", "The model provider rejected the request", {
            details: { status: response.status },
          });
        }

        if (response.body === null) {
          throw new AppError("MODEL_UNAVAILABLE", "The model provider returned an empty response");
        }

        const { text, model, usage, finishReason } = await this.#consumeStream(response.body, {
          onDelta: (chunk) => {
            emitted = true;
            onDelta(chunk);
          },
        });

        if (text.trim().length === 0) {
          throw new AppError(
            "MODEL_UNAVAILABLE",
            finishReason === "length"
              ? "The model ran out of output tokens before answering"
              : "The model provider returned an empty response",
            { details: { finishReason: finishReason ?? "unknown" } },
          );
        }

        return {
          text,
          model: model ?? request.model,
          usage,
          latencyMs: Date.now() - startedAt,
        };
      } catch (error) {
        if (error instanceof AppError) throw error;

        const aborted = error instanceof Error && error.name === "AbortError";
        lastFailure = aborted ? "timeout" : "network error";
        // Only retry before any delta reached the consumer; afterwards a retry would re-send
        // the already-emitted prefix.
        if (!emitted && attempt < this.#maxRetries && request.signal?.aborted !== true) {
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

  async #consumeStream(
    body: ReadableStream<Uint8Array>,
    options: { onDelta: (text: string) => void },
  ): Promise<{
    text: string;
    model: string | undefined;
    usage: LlmCompletion["usage"];
    finishReason: string | undefined;
  }> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let text = "";
    let model: string | undefined;
    let finishReason: string | undefined;
    let usage: LlmCompletion["usage"] = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };

    const handleLine = (rawLine: string): boolean => {
      const line = rawLine.replace(/\r$/, "");
      // Keepalive comments (`: ping`) and blank separators carry no payload.
      if (line.length === 0 || line.startsWith(":")) return false;
      if (!line.startsWith("data:")) return false;
      const data = line.slice("data:".length).trim();
      if (data.length === 0 || data === "[DONE]") return data === "[DONE]";

      let chunk: ChatCompletionChunk;
      try {
        chunk = JSON.parse(data) as ChatCompletionChunk;
      } catch {
        return false;
      }
      if (chunk.model !== undefined) model = chunk.model;
      if (chunk.usage !== undefined) {
        usage = {
          promptTokens: chunk.usage.prompt_tokens ?? 0,
          completionTokens: chunk.usage.completion_tokens ?? 0,
          totalTokens: chunk.usage.total_tokens ?? 0,
        };
      }
      const choice = chunk.choices?.[0];
      if (choice?.finish_reason !== undefined) finishReason = choice.finish_reason;
      const content = choice?.delta?.content;
      if (typeof content === "string" && content.length > 0) {
        text += content;
        options.onDelta(content);
      }
      return false;
    };

    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline = buffer.indexOf("\n");
        while (newline >= 0) {
          const line = buffer.slice(0, newline);
          buffer = buffer.slice(newline + 1);
          if (handleLine(line)) {
            await reader.cancel().catch(() => undefined);
            return { text, model, usage, finishReason };
          }
          newline = buffer.indexOf("\n");
        }
      }
      buffer += decoder.decode();
      if (buffer.length > 0) {
        for (const line of buffer.split("\n")) handleLine(line);
      }
    } catch (error) {
      await reader.cancel().catch(() => undefined);
      throw error;
    } finally {
      reader.releaseLock();
    }

    return { text, model, usage, finishReason };
  }
}
