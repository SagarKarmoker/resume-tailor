import { FakeLlmGateway } from "@/adapters/llm/fake";
import { OpenAiCompatibleGateway } from "@/adapters/llm/openai-compatible";
import type { LlmGateway } from "@/ports/llm-gateway";
import { serverEnv } from "@/lib/env";

/**
 * Gateway selection (ADR-0011). One instance per process: the adapter is stateless, but keeping a
 * singleton makes it obvious that configuration is read once and that keys are not re-read per call.
 */
let gateway: LlmGateway | undefined;
let gatewayKey: string | undefined;

export function getLlmGateway(): LlmGateway {
  const env = serverEnv();
  const cacheKey = `${env.LLM_PROVIDER}:${env.LLM_BASE_URL}:${env.LLM_MODEL_ANALYSIS}`;
  if (gateway === undefined || gatewayKey !== cacheKey) {
    gateway =
      env.LLM_PROVIDER === "fake"
        ? new FakeLlmGateway()
        : new OpenAiCompatibleGateway({
            baseUrl: env.LLM_BASE_URL,
            apiKey: env.LLM_API_KEY,
            timeoutMs: env.LLM_TIMEOUT_MS,
          });
    gatewayKey = cacheKey;
  }
  return gateway;
}

export function resetLlmGateway(): void {
  gateway = undefined;
  gatewayKey = undefined;
}
