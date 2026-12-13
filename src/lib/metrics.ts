/**
 * Dependency-free, in-memory HTTP metrics (US-73).
 *
 * Counters live for the lifetime of the process and reset on restart, so Prometheus
 * `rate()` over a scrape window is the meaningful signal — never the raw counter value
 * across a deploy. Paths are normalised before use as labels so per-id cardinality
 * (one series per resume) cannot blow up the registry.
 */

/** Histogram upper bounds in milliseconds; rendered as seconds (`le`) with a `+Inf` bucket. */
export const DURATION_BUCKETS_MS = [10, 50, 100, 250, 500, 1000, 2500, 5000] as const;

export interface RequestMetric {
  method: string;
  path: string;
  status: number;
  durationMs: number;
}

interface CounterKey {
  method: string;
  path: string;
  status: number;
  /** e.g. `2xx`; kept on the key so class rollups never need to parse the exact status. */
  statusClass: string;
}

interface Histogram {
  path: string;
  /** Cumulative counts aligned with {@link DURATION_BUCKETS_MS}. */
  buckets: number[];
  sumSeconds: number;
  count: number;
}

const counters = new Map<string, { key: CounterKey; value: number }>();
const histograms = new Map<string, Histogram>();

const OBJECT_ID_RE = /^[0-9a-f]{24}$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX32_RE = /^[0-9a-f]{32}$/i;
const REQUEST_ID_RE = /^req_[A-Za-z0-9_-]+$/i;

function isIdSegment(segment: string): boolean {
  return (
    OBJECT_ID_RE.test(segment) ||
    UUID_RE.test(segment) ||
    HEX32_RE.test(segment) ||
    REQUEST_ID_RE.test(segment)
  );
}

/**
 * Replace id-looking path segments with `:id` so `/api/resumes/<id>/chat` stays one
 * series. Pure and exported for tests; unknown segments pass through unchanged.
 */
export function normalizePath(pathname: string): string {
  if (!pathname) return "/";
  const segments = pathname
    .split("/")
    .map((segment) => {
      if (!segment) return segment;
      let candidate: string;
      try {
        candidate = decodeURIComponent(segment);
      } catch {
        candidate = segment;
      }
      return isIdSegment(candidate) ? ":id" : segment;
    })
    .join("/");
  return segments.startsWith("/") ? segments : `/${segments}`;
}

function statusClass(status: number): string {
  if (!Number.isFinite(status) || status < 100) return "0xx";
  return `${Math.floor(status / 100)}xx`;
}

function escapeLabel(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("\n", "\\n");
}

/** Record one completed request. Never throws: metrics must not break the request path. */
export function recordRequest(metric: RequestMetric): void {
  const method = metric.method || "GET";
  const path = normalizePath(metric.path);
  const status = Number.isFinite(metric.status) ? metric.status : 500;
  const durationMs =
    Number.isFinite(metric.durationMs) && metric.durationMs > 0 ? metric.durationMs : 0;
  const counterKey: CounterKey = { method, path, status, statusClass: statusClass(status) };
  const counterId = `${method}\n${path}\n${status}\n${counterKey.statusClass}`;
  const counter = counters.get(counterId);
  if (counter) {
    counter.value += 1;
  } else {
    counters.set(counterId, { key: counterKey, value: 1 });
  }

  let histogram = histograms.get(path);
  if (!histogram) {
    histogram = { path, buckets: DURATION_BUCKETS_MS.map(() => 0), sumSeconds: 0, count: 0 };
    histograms.set(path, histogram);
  }
  for (let i = 0; i < DURATION_BUCKETS_MS.length; i += 1) {
    const bound = DURATION_BUCKETS_MS[i];
    if (bound !== undefined && durationMs <= bound) {
      histogram.buckets[i] = (histogram.buckets[i] ?? 0) + 1;
    }
  }
  histogram.sumSeconds += durationMs / 1000;
  histogram.count += 1;
}

/** Render the registry in Prometheus text exposition format (version 0.0.4). */
export function renderPrometheus(): string {
  const lines: string[] = [];

  lines.push("# HELP app_http_requests_total HTTP requests by method, normalized path and status.");
  lines.push("# TYPE app_http_requests_total counter");
  for (const { key, value } of [...counters.values()].sort((a, b) =>
    `${a.key.method} ${a.key.path} ${a.key.status}`.localeCompare(
      `${b.key.method} ${b.key.path} ${b.key.status}`,
    ),
  )) {
    lines.push(
      `app_http_requests_total{method="${escapeLabel(key.method)}",path="${escapeLabel(key.path)}",status="${key.status}"} ${value}`,
    );
  }

  lines.push("# HELP app_http_request_duration_seconds HTTP request duration in seconds.");
  lines.push("# TYPE app_http_request_duration_seconds histogram");
  for (const histogram of [...histograms.values()].sort((a, b) => a.path.localeCompare(b.path))) {
    const path = escapeLabel(histogram.path);
    for (let i = 0; i < DURATION_BUCKETS_MS.length; i += 1) {
      const bound = DURATION_BUCKETS_MS[i];
      if (bound === undefined) continue;
      const le = String(bound / 1000);
      lines.push(
        `app_http_request_duration_seconds_bucket{path="${path}",le="${le}"} ${histogram.buckets[i]}`,
      );
    }
    lines.push(
      `app_http_request_duration_seconds_bucket{path="${path}",le="+Inf"} ${histogram.count}`,
    );
    lines.push(`app_http_request_duration_seconds_sum{path="${path}"} ${histogram.sumSeconds}`);
    lines.push(`app_http_request_duration_seconds_count{path="${path}"} ${histogram.count}`);
  }

  lines.push("# HELP app_uptime_seconds Seconds since the process started.");
  lines.push("# TYPE app_uptime_seconds gauge");
  lines.push(`app_uptime_seconds ${process.uptime()}`);

  return `${lines.join("\n")}\n`;
}

/** Test helper: forget every recorded series. */
export function resetMetrics(): void {
  counters.clear();
  histograms.clear();
}
