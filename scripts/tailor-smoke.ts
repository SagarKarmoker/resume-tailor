/**
 * End-to-end tailoring check against the configured provider (ADR-0011).
 *
 *   pnpm tailor:smoke
 *
 * Parses a small LaTeX resume, runs the LangGraph pipeline, and prints what the fact checker saw:
 * plan size, repair passes, token usage and the rewritten text. No secrets and no user data.
 */
import { parseLatex } from "@/adapters/parse/latex/parser";
import { getLlmGateway } from "@/adapters/llm";
import { serverEnv } from "@/lib/env";
import { runTailoring } from "@/pipelines/tailoring/graph";

const RESUME = String.raw`\documentclass{article}
\begin{document}
\section{Experience}
\begin{itemize}
  \item Reduced latency by 40\% across 3 services
  \item Led a team of 5 engineers through a billing migration
\end{itemize}
\section{Skills}
TypeScript, Node.js, MongoDB
\end{document}
`;

const JOB =
  "Senior Backend Engineer. Must have TypeScript and MongoDB experience. Nice to have Kubernetes.";

async function main(): Promise<void> {
  const env = serverEnv();
  const startedAt = Date.now();

  try {
    const result = await runTailoring(
      {
        gateway: getLlmGateway(),
        analysisModel: env.LLM_MODEL_ANALYSIS,
        rewriteModel: env.LLM_MODEL_REWRITE,
      },
      { document: parseLatex(RESUME), jobDescription: JOB },
    );

    console.log(
      JSON.stringify(
        {
          ok: true,
          promptVersion: result.promptVersion,
          requirements: result.requirements,
          rewrites: result.plan.rewrites.map((change) => ({
            blockId: change.blockId,
            text: change.text,
            rationale: change.rationale,
          })),
          repairPasses: result.repairPasses,
          usage: result.usage,
          totalMs: Date.now() - startedAt,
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
          message: error instanceof Error ? error.message : "unknown error",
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
