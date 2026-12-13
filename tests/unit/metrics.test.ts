import { beforeEach, describe, expect, it } from "vitest";

import { normalizePath, recordRequest, renderPrometheus, resetMetrics } from "@/lib/metrics";

const OBJECT_ID = "507f1f77bcf86cd799439011";
const UUID = "550e8400-e29b-b41d-a716-446655440000";

describe("normalizePath", () => {
  it("replaces a 24-hex segment with :id", () => {
    expect(normalizePath(`/api/resumes/${OBJECT_ID}/chat`)).toBe("/api/resumes/:id/chat");
  });

  it("replaces every id segment on nested routes", () => {
    expect(normalizePath(`/resumes/${OBJECT_ID}/versions/${OBJECT_ID}`)).toBe(
      "/resumes/:id/versions/:id",
    );
  });

  it("replaces uuid-ish and req_ segments", () => {
    expect(normalizePath(`/api/runs/${UUID}/events`)).toBe("/api/runs/:id/events");
    expect(normalizePath("/api/requests/req_abc123def456")).toBe("/api/requests/:id");
  });

  it("leaves ordinary paths unchanged and maps empty to /", () => {
    expect(normalizePath("/api/health")).toBe("/api/health");
    expect(normalizePath("/resumes/new")).toBe("/resumes/new");
    expect(normalizePath("")).toBe("/");
  });
});

describe("recordRequest + renderPrometheus", () => {
  beforeEach(() => resetMetrics());

  it("renders a counter series with method, normalized path and exact status", () => {
    recordRequest({
      method: "POST",
      path: `/api/resumes/${OBJECT_ID}/chat`,
      status: 200,
      durationMs: 42,
    });
    recordRequest({
      method: "POST",
      path: `/api/resumes/${OBJECT_ID}/chat`,
      status: 500,
      durationMs: 12,
    });

    const output = renderPrometheus();

    expect(output).toContain(
      'app_http_requests_total{method="POST",path="/api/resumes/:id/chat",status="200"} 1',
    );
    expect(output).toContain(
      'app_http_requests_total{method="POST",path="/api/resumes/:id/chat",status="500"} 1',
    );
    expect(output).not.toContain(OBJECT_ID);
  });

  it("renders cumulative histogram buckets per route plus sum and count", () => {
    recordRequest({ method: "GET", path: "/api/health", status: 200, durationMs: 5 });
    recordRequest({ method: "GET", path: "/api/health", status: 200, durationMs: 750 });

    const output = renderPrometheus();

    // 5 ms is within every bucket; 750 ms only counts from le=1s upward.
    expect(output).toContain(
      'app_http_request_duration_seconds_bucket{path="/api/health",le="0.01"} 1',
    );
    expect(output).toContain(
      'app_http_request_duration_seconds_bucket{path="/api/health",le="0.5"} 1',
    );
    expect(output).toContain(
      'app_http_request_duration_seconds_bucket{path="/api/health",le="1"} 2',
    );
    expect(output).toContain(
      'app_http_request_duration_seconds_bucket{path="/api/health",le="+Inf"} 2',
    );
    expect(output).toContain('app_http_request_duration_seconds_count{path="/api/health"} 2');
    expect(output).toContain("app_http_request_duration_seconds_sum");
  });

  it("always renders uptime since boot", () => {
    expect(renderPrometheus()).toContain("app_uptime_seconds");
  });

  it("resetMetrics clears every series", () => {
    recordRequest({ method: "GET", path: "/api/health", status: 200, durationMs: 5 });
    expect(renderPrometheus()).toContain("app_http_requests_total");

    resetMetrics();

    const output = renderPrometheus();
    expect(output).not.toContain("app_http_requests_total{method=");
    expect(output).not.toContain("app_http_request_duration_seconds_bucket{");
    expect(output).toContain("app_uptime_seconds");
  });
});
