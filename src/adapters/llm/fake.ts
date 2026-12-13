import type { LlmCompletion, LlmCompletionRequest, LlmGateway } from "@/ports/llm-gateway";

/**
 * Deterministic gateway for tests and offline demos (`LLM_PROVIDER=fake`).
 *
 * It records every request so tests can assert the prompt contract, and its responder is a plain
 * function so a test can script success, malformed JSON or a failure without a network.
 */
export type FakeResponder = (request: LlmCompletionRequest) => string | Error;

export class FakeLlmGateway implements LlmGateway {
  readonly calls: LlmCompletionRequest[] = [];
  #responder: FakeResponder;

  constructor(responder: FakeResponder = () => "{}") {
    this.#responder = responder;
  }

  setResponder(responder: FakeResponder): void {
    this.#responder = responder;
  }

  async complete(request: LlmCompletionRequest): Promise<LlmCompletion> {
    this.calls.push(request);
    const outcome = this.#responder(request);
    if (outcome instanceof Error) throw outcome;

    return {
      text: outcome,
      model: request.model,
      usage: {
        promptTokens: Math.ceil(
          request.messages.reduce((sum, message) => sum + message.content.length, 0) / 4,
        ),
        completionTokens: Math.ceil(outcome.length / 4),
        totalTokens: 0,
      },
      latencyMs: 0,
    };
  }
}
