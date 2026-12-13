# ADR-0011 — OpenAI-compatible LLM gateway with a deterministic fake

**Status:** Accepted (O-5) · **Date:** 2026-12-13 · **Deciders:** Architect, AI Engineer, Backend, Security

---

## 🎯 Context

The tailoring pipeline needs a model for two jobs: analysing a job description into requirements, and
proposing rewrites for individual resume blocks. The provider was an open decision (O-5) because it
fixes three things at once: the wire protocol, the cost model, and what can run in tests and CI.

The owner supplied a running gateway: an OpenAI-compatible endpoint at
`http://localhost:20128/v1` serving `DeepSeek-V4.1-Flash`. That is a self-hosted/proxy endpoint, not
a public SaaS, so the design must not assume vendor-specific SDKs, model naming or billing APIs.

## ✅ Decision

**A single `LlmGateway` port with an OpenAI-compatible adapter and a scriptable fake.**

| Concern | Decision |
| --- | --- |
| Protocol | `POST {baseUrl}/chat/completions` with bearer auth — the lowest common denominator across OpenAI, DeepSeek proxies, vLLM and Ollama |
| Configuration | `LLM_PROVIDER`, `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL_ANALYSIS`, `LLM_MODEL_REWRITE`; provider `fake` replaces the adapter for tests and offline demos |
| Models | Pinned by config, never chosen by the model. Analysis and rewrite are separate settings so analysis can run on a cheaper model |
| Secrets | The key lives only in server environment (`.env.local` is gitignored). It is never logged, never returned in an error, never sent to the browser. Errors carry a status code, not provider text |
| Failures | Every failure is `MODEL_UNAVAILABLE` (503). 408/409/425/429/5xx and network errors retry twice with backoff; 4xx/auth failures do not retry |
| Timeout | `LLM_TIMEOUT_MS` (default 60 s) via `AbortSignal.timeout`, combined with the caller's signal |
| Usage | `prompt_tokens`, `completion_tokens`, `total_tokens` are mapped into `LlmUsage` and persisted per run for M-8 and NFR-14 |
| Streaming | Not part of the port yet. The pipeline emits progress over SSE at the node level; token-level streaming for chat is a follow-up |

## ⚠️ Consequences

- **Positive:** one adapter covers every OpenAI-compatible gateway, including the local one; tests
  never need network or a real key; cost accounting is uniform; a provider swap is an env change.
- **Positive:** the deterministic fake is also the basis of the evaluation harness, so prompt changes
  are reviewable without spending tokens.
- **Negative:** the port hides provider features (native tool calling, structured outputs beyond
  `response_format: json_object`, prompt caching controls). Features that need them require a port
  extension, which is intentional.
- **Negative:** token-level streaming cannot be added without extending the port; chat latency will
  be node-granular until then.
- **Negative:** the local gateway is reachable only from the host, so containers need
  `host.docker.internal` (documented in the runbook) or a network route.

## 🧭 Follow-ups

| Item | Owner | When |
| --- | --- | --- |
| Add `stream()` to the port for chat tokens | AI Engineer | Chat sprint |
| Enforce `LLM_MAX_TOKENS_PER_RUN` and `MONTHLY_BUDGET_USD` before each call | Backend | Before the first paid model |
| Log model, prompt version, token counts and latency per call (no content) | Backend | Same sprint |
| Evaluation corpus scored through the fake, then through the real gateway in a nightly job | AI Engineer | Before beta |
| Rotate the local gateway key out of any shared channel and store it in the deploy secret store | DevOps | Before production |
