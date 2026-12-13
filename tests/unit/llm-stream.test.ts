import { describe, expect, it, vi } from "vitest";

import { FakeLlmGateway } from "@/adapters/llm/fake";
import { OpenAiCompatibleGateway } from "@/adapters/llm/openai-compatible";
import type { LlmCompletionRequest } from "@/ports/llm-gateway";

/**
 * R-72 true token streaming: the fake emits its canned text in chunks, and the
 * OpenAI-compatible adapter parses SSE `data:` lines, forwards deltas as they arrive,
 * assembles the full text, and maps usage from the final chunk when provided.
 */
const REQUEST: LlmCompletionRequest = {
  model: "test-model",
  messages: [{ role: "user", content: "Say hello" }],
};

function sseStream(lines: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(lines.join("")));
      controller.close();
    },
  });
}

function sseResponse(lines: string[], status = 200): Response {
  return new Response(sseStream(lines), {
    status,
    headers: { "content-type": "text/event-stream" },
  });
}

describe("fake gateway stream", () => {
  it("emits the canned text in 2-3 chunks that reassemble to the full text", async () => {
    const fake = new FakeLlmGateway(() => "You already evidence TypeScript and Kubernetes.");
    const deltas: string[] = [];

    const result = await fake.stream(REQUEST, (text) => deltas.push(text));

    expect(deltas.length).toBeGreaterThanOrEqual(2);
    expect(deltas.length).toBeLessThanOrEqual(3);
    expect(deltas.join("")).toBe("You already evidence TypeScript and Kubernetes.");
    expect(result.text).toBe("You already evidence TypeScript and Kubernetes.");
    expect(result.model).toBe("test-model");
    expect(result.usage.completionTokens).toBeGreaterThan(0);
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]?.model).toBe("test-model");
  });

  it("propagates scripted failures without emitting deltas", async () => {
    const fake = new FakeLlmGateway(() => new Error("boom"));
    const deltas: string[] = [];

    await expect(fake.stream(REQUEST, (text) => deltas.push(text))).rejects.toThrow("boom");
    expect(deltas).toEqual([]);
    expect(fake.calls).toHaveLength(1);
  });
});

describe("OpenAI-compatible gateway stream", () => {
  it("parses SSE deltas, ignores keepalives and [DONE], and assembles the text", async () => {
    const lines = [
      ": ping\n\n",
      'data: {"model":"test-model","choices":[{"delta":{"role":"assistant"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n',
      ": keepalive\n\n",
      'data: {"choices":[{"delta":{"content":"lo"}}]}\n\n',
      'data: {"choices":[],"usage":{"prompt_tokens":11,"completion_tokens":2,"total_tokens":13}}\n\n',
      "data: [DONE]\n\n",
    ];
    const fetchImpl = vi.fn(async () => sseResponse(lines));
    const gateway = new OpenAiCompatibleGateway({
      baseUrl: "http://gateway.test/v1/",
      apiKey: "test-key",
      maxRetries: 0,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const deltas: string[] = [];

    const result = await gateway.stream(REQUEST, (text) => deltas.push(text));

    expect(deltas).toEqual(["Hel", "lo"]);
    expect(result.text).toBe("Hello");
    expect(result.model).toBe("test-model");
    expect(result.usage).toEqual({ promptTokens: 11, completionTokens: 2, totalTokens: 13 });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://gateway.test/v1/chat/completions");
    expect(JSON.parse(String(init.body))).toMatchObject({ stream: true, model: "test-model" });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("defaults usage to zeros when no usage chunk arrives", async () => {
    const lines = ['data: {"choices":[{"delta":{"content":"Hi"}}]}\n\n', "data: [DONE]\n\n"];
    const fetchImpl = vi.fn(async () => sseResponse(lines));
    const gateway = new OpenAiCompatibleGateway({
      baseUrl: "http://gateway.test/v1",
      apiKey: "test-key",
      maxRetries: 0,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const deltas: string[] = [];

    const result = await gateway.stream(REQUEST, (text) => deltas.push(text));

    expect(result.text).toBe("Hi");
    expect(result.usage).toEqual({ promptTokens: 0, completionTokens: 0, totalTokens: 0 });
    expect(deltas).toEqual(["Hi"]);
  });

  it("rejects non-2xx responses as MODEL_UNAVAILABLE without emitting deltas", async () => {
    const fetchImpl = vi.fn(async () => sseResponse([], 401));
    const gateway = new OpenAiCompatibleGateway({
      baseUrl: "http://gateway.test/v1",
      apiKey: "test-key",
      maxRetries: 0,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const deltas: string[] = [];

    await expect(gateway.stream(REQUEST, (text) => deltas.push(text))).rejects.toMatchObject({
      code: "MODEL_UNAVAILABLE",
      status: 503,
    });
    expect(deltas).toEqual([]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("treats an empty stream as a provider failure", async () => {
    const fetchImpl = vi.fn(async () => sseResponse(["data: [DONE]\n\n"]));
    const gateway = new OpenAiCompatibleGateway({
      baseUrl: "http://gateway.test/v1",
      apiKey: "test-key",
      maxRetries: 0,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await expect(gateway.stream(REQUEST, () => undefined)).rejects.toMatchObject({
      code: "MODEL_UNAVAILABLE",
    });
  });
});
