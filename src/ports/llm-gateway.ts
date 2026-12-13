/**
 * LLM gateway port (R-41, ADR-0011).
 *
 * The port is deliberately narrow: one completion call with plain messages. Provider-specific
 * concerns (auth, retries, streaming framing, usage fields) stay in the adapter, and the pipeline
 * never learns which vendor answered.
 */
export type LlmRole = "system" | "user" | "assistant";

export interface LlmMessage {
  role: LlmRole;
  content: string;
}

export interface LlmCompletionRequest {
  model: string;
  messages: LlmMessage[];
  temperature?: number;
  maxTokens?: number;
  /** Ask for strict JSON where the provider supports `response_format`. */
  json?: boolean;
  signal?: AbortSignal;
}

export interface LlmUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface LlmCompletion {
  text: string;
  model: string;
  usage: LlmUsage;
  latencyMs: number;
}

export interface LlmGateway {
  complete(request: LlmCompletionRequest): Promise<LlmCompletion>;
  /**
   * Streaming completion (R-72): `onDelta` fires for each text chunk as it arrives, and the
   * resolved completion carries the fully assembled text — the same shape `complete` returns.
   */
  stream(request: LlmCompletionRequest, onDelta: (text: string) => void): Promise<LlmCompletion>;
}
