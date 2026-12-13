import type { LlmCompletion, LlmCompletionRequest, LlmGateway } from "@/ports/llm-gateway";

/**
 * Deterministic gateway for tests and offline demos (`LLM_PROVIDER=fake`).
 *
 * It records every request so tests can assert the prompt contract, and its responder is a plain
 * function so a test can script success, malformed JSON or a failure without a network.
 */
export type FakeResponder = (request: LlmCompletionRequest) => string | Error;

/**
 * Default scripted responder so `LLM_PROVIDER=fake` can drive the whole tailoring graph
 * offline (dev demos and e2e): the analysis prompt gets a schema-valid requirements object,
 * and the rewrite prompt gets one conservative rewrite — the first editable paragraph/list
 * block with only its trailing full stop dropped, which by construction introduces no new
 * numbers, skills or facts for the claims validator to reject. Any other prompt (chat)
 * keeps the historic "{}" canned reply. Tests can still override via setResponder.
 */
export function defaultFakeResponder(request: LlmCompletionRequest): string {
  const system = request.messages.find((message) => message.role === "system")?.content ?? "";
  const user = request.messages.find((message) => message.role === "user")?.content ?? "";

  if (system.includes("extract hiring requirements")) {
    const terms = [...new Set(user.match(/[A-Z][A-Za-z0-9.+#-]{1,30}/g) ?? [])]
      .filter((term) => !/^(JOB|DESCRIPTION)$/.test(term))
      .slice(0, 8);
    return JSON.stringify({ must: terms, nice: [] });
  }

  if (system.includes("tailor resume bullet points")) {
    const editable = /^s\d+b\d+ \| [^|]+ \| (paragraph|list-item) \| (.+)$/gm;
    for (let match = editable.exec(user); match !== null; match = editable.exec(user)) {
      const blockId = user.slice(match.index).split(" | ")[0];
      const text = (match[2] ?? "").trim();
      if (blockId === undefined || text.length < 8) continue;
      const rewritten = text.endsWith(".") ? text.slice(0, -1) : text;
      return JSON.stringify({
        rewrites: [
          {
            blockId,
            text: rewritten,
            rationale: "Fake provider demo rewrite (testing/offline mode).",
          },
        ],
      });
    }
    return JSON.stringify({ rewrites: [] });
  }

  return "{}";
}

export class FakeLlmGateway implements LlmGateway {
  readonly calls: LlmCompletionRequest[] = [];
  #responder: FakeResponder;

  constructor(responder: FakeResponder = defaultFakeResponder) {
    this.#responder = responder;
  }

  setResponder(responder: FakeResponder): void {
    this.#responder = responder;
  }

  async complete(request: LlmCompletionRequest): Promise<LlmCompletion> {
    this.calls.push(request);
    const outcome = this.#responder(request);
    if (outcome instanceof Error) throw outcome;
    return this.#completion(request, outcome);
  }

  async stream(
    request: LlmCompletionRequest,
    onDelta: (text: string) => void,
  ): Promise<LlmCompletion> {
    this.calls.push(request);
    const outcome = this.#responder(request);
    if (outcome instanceof Error) throw outcome;

    // Emit the canned text in 2–3 chunks so consumers exercise real delta handling.
    if (outcome.length > 0) {
      const chunkCount = outcome.length >= 12 ? 3 : 2;
      const size = Math.ceil(outcome.length / chunkCount);
      for (let index = 0; index < outcome.length; index += size) {
        onDelta(outcome.slice(index, index + size));
      }
    }
    return this.#completion(request, outcome);
  }

  #completion(request: LlmCompletionRequest, text: string): LlmCompletion {
    return {
      text,
      model: request.model,
      usage: {
        promptTokens: Math.ceil(
          request.messages.reduce((sum, message) => sum + message.content.length, 0) / 4,
        ),
        completionTokens: Math.ceil(text.length / 4),
        totalTokens: 0,
      },
      latencyMs: 0,
    };
  }
}
