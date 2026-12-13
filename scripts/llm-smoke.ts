/**
 * Provider connectivity check (ADR-0011).
 *
 *   pnpm llm:smoke
 *
 * Sends one tiny completion to the configured gateway and prints the model, latency and token
 * counts. It never prints the API key, the base URL credentials or the prompt content, so its
 * output is safe to paste into an incident channel.
 */
import { getLlmGateway } from "@/adapters/llm";
import { serverEnv } from "@/lib/env";

async function main(): Promise<void> {
  const env = serverEnv();
  const gateway = getLlmGateway();
  const startedAt = Date.now();

  try {
    const result = await gateway.complete({
      model: env.LLM_MODEL_ANALYSIS,
      messages: [
        { role: "system", content: "Reply with the single word: ok" },
        { role: "user", content: "ping" },
      ],
      // Reasoning models spend the first tokens thinking; 8 is not enough to answer.
      maxTokens: 512,
      temperature: 0,
    });

    console.log(
      JSON.stringify(
        {
          ok: true,
          provider: env.LLM_PROVIDER,
          requestedModel: env.LLM_MODEL_ANALYSIS,
          servedModel: result.model,
          latencyMs: result.latencyMs,
          totalMs: Date.now() - startedAt,
          usage: result.usage,
          textLength: result.text.length,
        },
        null,
        2,
      ),
    );
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String(error.code)
        : "UNKNOWN";
    console.error(
      JSON.stringify(
        {
          ok: false,
          code,
          provider: env.LLM_PROVIDER,
          baseUrlHost: new URL(env.LLM_BASE_URL).host,
          hasApiKey: env.LLM_API_KEY.length > 0,
          model: env.LLM_MODEL_ANALYSIS,
          details:
            typeof error === "object" && error !== null && "details" in error
              ? (error as { details?: unknown }).details
              : undefined,
        },
        null,
        2,
      ),
    );
    process.exitCode = 1;
  }
}

void main();
