import { describe, expect, it } from "vitest";

import { createParsedDocument } from "@/domain/document/compose";
import type { RawSection } from "@/domain/document/types";
import type { ProgressEvent } from "@/domain/tailoring/progress";
import { FakeLlmGateway } from "@/adapters/llm/fake";
import { runTailoring } from "@/pipelines/tailoring/graph";
import { eventStreamResponse, sseBytes, sseComment, sseFrame } from "@/lib/sse";

/**
 * TC-RUN-01 (R-72, R-84): the stream carries named frames with one JSON payload, comment
 * heartbeats, and progress that only moves forward — the UI must never show the run going
 * backwards.
 */
describe("SSE framing", () => {
  it("writes a named frame with a JSON payload and a terminating blank line", () => {
    const frame = sseFrame("progress", { node: "analyze", message: "Reading", pct: 25 });

    expect(frame).toBe(
      'event: progress\ndata: {"node":"analyze","message":"Reading","pct":25}\n\n',
    );
  });

  it("keeps payload newlines inside one JSON value, so a frame cannot be split", () => {
    const frame = sseFrame("error", { code: "MODEL_UNAVAILABLE", message: "line one\nline two" });

    expect(frame.split("\n\n")).toHaveLength(2);
    expect(frame).toContain("line one\\nline two");
  });

  it("writes heartbeats as comments that clients ignore", () => {
    expect(sseComment()).toBe(": ping\n\n");
    expect(sseBytes(": ping\n\n")).toEqual(new TextEncoder().encode(": ping\n\n"));
  });

  it("returns a response proxies will not buffer", () => {
    const response = eventStreamResponse(new ReadableStream<Uint8Array>(), {
      requestId: "req_test",
      headers: { "RateLimit-Remaining": "9" },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("x-accel-buffering")).toBe("no");
    expect(response.headers.get("x-request-id")).toBe("req_test");
    expect(response.headers.get("RateLimit-Remaining")).toBe("9");
  });
});

const SECTIONS: RawSection[] = [
  { title: "Contact", blocks: [{ type: "paragraph", text: "jane.doe@example.com", path: "p0" }] },
  {
    title: "Experience",
    blocks: [
      { type: "heading", text: "Experience", path: "p1" },
      { type: "list-item", text: "Reduced latency by 40% across 3 services", path: "p2" },
    ],
  },
];

function document() {
  return createParsedDocument({
    format: "docx",
    fidelity: "high",
    sections: SECTIONS,
    bytes: 100,
    parser: "test",
    parserVersion: "1",
  });
}

const ANALYSIS = JSON.stringify({ must: ["TypeScript"], nice: [] });

function plan(text: string): string {
  return JSON.stringify({
    rewrites: [{ blockId: "s1b1", text, rationale: "Matches the job's language" }],
  });
}

describe("run progress", () => {
  it("reports analyze, propose and validate with a non-decreasing percentage", async () => {
    const events: ProgressEvent[] = [];
    const gateway = new FakeLlmGateway((request) =>
      request.messages[0]?.content.includes("extract hiring requirements")
        ? ANALYSIS
        : plan("Cut latency by 40% across 3 services"),
    );

    await runTailoring(
      {
        gateway,
        analysisModel: "analysis-model",
        rewriteModel: "rewrite-model",
        onProgress: (event) => events.push(event),
      },
      { document: document(), jobDescription: "We need TypeScript." },
    );

    expect(events.map((event) => event.node)).toEqual(["analyze", "propose", "validate"]);
    expect(events.every((event) => event.message.length > 0)).toBe(true);
    for (let index = 1; index < events.length; index += 1) {
      expect(events[index]?.pct ?? 0).toBeGreaterThanOrEqual(events[index - 1]?.pct ?? 0);
    }
  });

  it("reports the repair pass when the first rewrite fails the checks", async () => {
    const events: ProgressEvent[] = [];
    let rewrites = 0;
    const gateway = new FakeLlmGateway((request) => {
      if (request.messages[0]?.content.includes("extract hiring requirements")) return ANALYSIS;
      rewrites += 1;
      return rewrites === 1
        ? plan("Cut latency by 65% across 3 services")
        : plan("Cut latency by 40% across 3 services");
    });

    await runTailoring(
      {
        gateway,
        analysisModel: "analysis-model",
        rewriteModel: "rewrite-model",
        onProgress: (event) => events.push(event),
      },
      { document: document(), jobDescription: "We need TypeScript." },
    );

    expect(events.map((event) => event.node)).toEqual([
      "analyze",
      "propose",
      "validate",
      "repair",
      "validate",
    ]);
  });

  it("runs without a listener when none is attached", async () => {
    const gateway = new FakeLlmGateway((request) =>
      request.messages[0]?.content.includes("extract hiring requirements")
        ? ANALYSIS
        : plan("Cut latency by 40% across 3 services"),
    );

    const result = await runTailoring(
      { gateway, analysisModel: "analysis-model", rewriteModel: "rewrite-model" },
      { document: document(), jobDescription: "We need TypeScript." },
    );

    expect(result.plan.rewrites).toHaveLength(1);
  });
});
