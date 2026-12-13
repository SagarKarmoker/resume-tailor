#!/usr/bin/env node
/* global process, performance, AbortSignal, fetch, console */
/* eslint-disable no-console -- a CLI report script; stdout is the interface */
// Zero-dependency load smoke (US-77): concurrent fetch loops against a running server.
//
// Usage:
//   node scripts/load-test.mjs
//   LOAD_BASE_URL=https://app.example.com LOAD_CONCURRENCY=50 LOAD_REQUESTS=1000 node scripts/load-test.mjs
//
// Env:
//   LOAD_BASE_URL    default http://127.0.0.1:3000
//   LOAD_CONCURRENCY default 10   worker count (in-flight requests)
//   LOAD_REQUESTS    default 200  total measured requests (warmup excluded)
//   LOAD_TIMEOUT_MS  default 15000 per-request timeout
//
// Paths alternate between /api/health and / (round-robin by request index).
// A 10-request warmup runs first and is excluded from every reported number.
// An error is a thrown fetch or an HTTP 5xx response. Exits 1 if any error occurred.

const PATHS = ["/api/health", "/"];
const WARMUP_REQUESTS = 10;

function envInt(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    console.error(`load-test: ${name} must be a positive integer, got '${raw}'`);
    process.exit(2);
  }
  return value;
}

const baseUrl = (process.env.LOAD_BASE_URL ?? "http://127.0.0.1:3000").replace(/\/+$/, "");
const concurrency = envInt("LOAD_CONCURRENCY", 10);
const totalRequests = envInt("LOAD_REQUESTS", 200);
const timeoutMs = envInt("LOAD_TIMEOUT_MS", 15_000);

function percentile(sorted, pct) {
  if (sorted.length === 0) return 0;
  const rank = Math.ceil((pct / 100) * sorted.length);
  return sorted[Math.min(rank, sorted.length) - 1];
}

async function probe(index) {
  const path = PATHS[index % PATHS.length];
  const started = performance.now();
  try {
    const response = await fetch(`${baseUrl}${path}`, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: "*/*" },
    });
    await response.text();
    return { path, ms: performance.now() - started, status: response.status };
  } catch (error) {
    return { path, ms: performance.now() - started, status: 0, error: String(error) };
  }
}

async function runBatch(count) {
  const results = new Array(count);
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, count) }, async () => {
    while (next < count) {
      const index = next;
      next += 1;
      results[index] = await probe(index);
    }
  });
  await Promise.all(workers);
  return results;
}

const warmupStarted = performance.now();
await runBatch(WARMUP_REQUESTS);
const warmupMs = performance.now() - warmupStarted;

const startedAt = performance.now();
const results = await runBatch(totalRequests);
const elapsedMs = performance.now() - startedAt;

const errors = results.filter((result) => result.status === 0 || result.status >= 500);
const latencies = results.map((result) => result.ms).sort((a, b) => a - b);
const statuses = {};
for (const result of results) statuses[result.status] = (statuses[result.status] ?? 0) + 1;

const perPath = {};
for (const path of PATHS) {
  const rows = results.filter((result) => result.path === path);
  const pathLatencies = rows.map((result) => result.ms).sort((a, b) => a - b);
  perPath[path] = {
    count: rows.length,
    errors: rows.filter((result) => result.status === 0 || result.status >= 500).length,
    p50: percentile(pathLatencies, 50),
    p95: percentile(pathLatencies, 95),
  };
}

const fmt = (value) => `${value.toFixed(1)} ms`;
console.log(`load-test: base=${baseUrl} concurrency=${concurrency} requests=${totalRequests}`);
console.log(`load-test: warmup=${WARMUP_REQUESTS} requests in ${fmt(warmupMs)} (excluded)`);
console.log(`load-test: count=${results.length} errors=${errors.length}`);
console.log(`load-test: statuses=${JSON.stringify(statuses)}`);
console.log(
  `load-test: p50=${fmt(percentile(latencies, 50))} p95=${fmt(percentile(latencies, 95))} ` +
    `p99=${fmt(percentile(latencies, 99))} max=${fmt(latencies[latencies.length - 1] ?? 0)}`,
);
console.log(
  `load-test: ${(totalRequests / (elapsedMs / 1000)).toFixed(1)} req/s in ${fmt(elapsedMs)}`,
);
for (const path of PATHS) {
  const row = perPath[path];
  console.log(
    `load-test: ${path} count=${row.count} errors=${row.errors} p50=${fmt(row.p50)} p95=${fmt(row.p95)}`,
  );
}

if (errors.length > 0) {
  console.error(`load-test: FAILED — ${errors.length} error(s), e.g. ${JSON.stringify(errors[0])}`);
  process.exit(1);
}
