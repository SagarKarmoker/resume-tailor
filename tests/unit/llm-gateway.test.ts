import { describe, expect, it, vi } from "vitest";

import { FakeLlmGateway } from "@/adapters/llm/fake";
import { OpenAiCompatibleGateway } from "@/adapters/llm/openai-compatible";
import type { LlmCompletionRequest } from "@/ports/llm-gateway";

/**
 * TC-LLM-01 (R-41, ADR-0011): the wire contract, retry policy, usage mapping and the guarantee
 * that provider text and the API key never reach an error message.
 */
const REQUEST: LlmCompletionRequest = {
  model: "DeepSeek-V4.1-Flash",
  messages: [
    { role: "system", content: "You are a careful editor." },
    { role: "user", content: "Rewrite this bullet." },
  ],
  temperature: 0.2,
  maxTokens: 256,
  json: true,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const SUCCESS = {
  model: "deepseek/deepseek-v4.1-flash",
  choices: [{ message: { content: '{"ok":true}' } }],
  usage: { prompt_tokens: 120, completion_tokens: 8, total_tokens: 128 },
};

describe("OpenAI-compatible gateway", () => {
  it("sends the documented request shape and maps the response", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(SUCCESS));
    const gateway = new OpenAiCompatibleGateway({
      baseUrl: "http://gateway.test/v1/",
      apiKey: "test-key",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const result = await gateway.complete(REQUEST);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://gateway.test/v1/chat/completions");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer test-key");
    expect(JSON.parse(String(init.body))).toMatchObject({
      model: "DeepSeek-V4.1-Flash",
      temperature: 0.2,
      max_tokens: 256,
      response_format: { type: "json_object" },
      stream: false,
    });
    expect(result).toMatchObject({
      text: '{"ok":true}',
      model: "deepseek/deepseek-v4.1-flash",
      usage: { promptTokens: 120, completionTokens: 8, totalTokens: 128 },
    });
  });

  it("retries transient failures and then succeeds", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: "overloaded" }, 503))
      .mockResolvedValueOnce(jsonResponse(SUCCESS));

    const gateway = new OpenAiCompatibleGateway({
      baseUrl: "http://gateway.test/v1",
      apiKey: "test-key",
      maxRetries: 2,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await expect(gateway.complete(REQUEST)).resolves.toMatchObject({ text: '{"ok":true}' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("does not retry auth failures and hides provider text", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ error: { message: "invalid api key sk-should-never-surface" } }, 401),
    );
    const gateway = new OpenAiCompatibleGateway({
      baseUrl: "http://gateway.test/v1",
      apiKey: "test-key",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const failure = await gateway.complete(REQUEST).catch((error: unknown) => error);

    expect(failure).toMatchObject({ code: "MODEL_UNAVAILABLE", status: 503 });
    expect(String((failure as Error).message)).not.toContain("sk-should-never-surface");
    expect(JSON.stringify(failure)).not.toContain("test-key");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("refuses to call out without a key", async () => {
    const fetchImpl = vi.fn();
    const gateway = new OpenAiCompatibleGateway({
      baseUrl: "http://gateway.test/v1",
      apiKey: "",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await expect(gateway.complete(REQUEST)).rejects.toMatchObject({ code: "MODEL_UNAVAILABLE" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("treats an empty completion as a provider failure", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ choices: [{ message: { content: "  " } }] }),
    );
    const gateway = new OpenAiCompatibleGateway({
      baseUrl: "http://gateway.test/v1",
      apiKey: "test-key",
      maxRetries: 0,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await expect(gateway.complete(REQUEST)).rejects.toMatchObject({ code: "MODEL_UNAVAILABLE" });
  });

  it("retries a length-truncated completion with a doubled token budget", async () => {
    const truncated = { choices: [{ message: { content: "" }, finish_reason: "length" }] };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(truncated))
      .mockResolvedValueOnce(jsonResponse(SUCCESS));
    const gateway = new OpenAiCompatibleGateway({
      baseUrl: "http://gateway.test/v1",
      apiKey: "test-key",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await expect(gateway.complete(REQUEST)).resolves.toMatchObject({ text: '{"ok":true}' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const secondBody = JSON.parse(
      String((fetchImpl.mock.calls[1] as unknown as [string, RequestInit])[1].body),
    ) as { max_tokens?: number };
    expect(secondBody.max_tokens).toBe(512);
  });

  it("gives up after repeated length truncation", async () => {
    const truncated = { choices: [{ message: { content: "" }, finish_reason: "length" }] };
    const fetchImpl = vi.fn(async () => jsonResponse(truncated));
    const gateway = new OpenAiCompatibleGateway({
      baseUrl: "http://gateway.test/v1",
      apiKey: "test-key",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await expect(gateway.complete(REQUEST)).rejects.toMatchObject({
      code: "MODEL_UNAVAILABLE",
      message: "The model ran out of output tokens before answering",
    });
    // Initial try + 3 doubled-budget retries.
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it("maps timeouts to MODEL_UNAVAILABLE", async () => {
    const fetchImpl = vi.fn(async () => {
      throw Object.assign(new Error("aborted"), { name: "AbortError" });
    });
    const gateway = new OpenAiCompatibleGateway({
      baseUrl: "http://gateway.test/v1",
      apiKey: "test-key",
      maxRetries: 0,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await expect(gateway.complete(REQUEST)).rejects.toMatchObject({ code: "MODEL_UNAVAILABLE" });
  });
});

describe("fake gateway", () => {
  it("records calls and returns scripted text", async () => {
    const fake = new FakeLlmGateway(() => '{"blocks":[]}');
    const result = await fake.complete(REQUEST);

    expect(result.text).toBe('{"blocks":[]}');
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]?.model).toBe("DeepSeek-V4.1-Flash");
  });

  it("propagates scripted failures", async () => {
    const fake = new FakeLlmGateway(() => new Error("boom"));
    await expect(fake.complete(REQUEST)).rejects.toThrow("boom");
  });
});
