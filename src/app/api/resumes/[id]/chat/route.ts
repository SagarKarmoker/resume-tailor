import { z } from "zod";

import { getBlobStore } from "@/adapters/blob";
import { getLlmGateway } from "@/adapters/llm";
import { createParserFor } from "@/adapters/parse";
import { MongoChatRepository } from "@/adapters/persistence/mongo/chat-repository";
import { MongoResumeRepository } from "@/adapters/persistence/mongo/resume-repository";
import { MongoRunRepository } from "@/adapters/persistence/mongo/run-repository";
import { MongoUsageRepository } from "@/adapters/persistence/mongo/usage-repository";
import {
  askChat,
  getChatHistory,
  type AskChatDeps,
  type AskChatOutput,
} from "@/application/chat/ask-chat";
import { UsageService } from "@/application/usage/usage-service";
import { AppError, toPublicError } from "@/lib/errors";
import { serverEnv } from "@/lib/env";
import { requestLogger } from "@/lib/logger";
import { handler, jsonOk, rateLimitHeaders, takeAiToken } from "@/lib/http";
import { isObjectIdHex } from "@/lib/ids";
import { requireUser } from "@/lib/session";
import { eventStreamResponse, sseBytes, sseFrame } from "@/lib/sse";

/**
 * Resume chat (US-60–US-63, R-70–R-76).
 *
 * Thin edge over `askChat`: auth, body validation, the AI rate limit, then JSON — or, when the
 * client asks for `text/event-stream`, one `delta` frame per streamed chunk as the model emits
 * it (R-72), followed by a `done` frame carrying the same payload as the JSON response. Every
 * payload also carries `canApply` (thread sibling field): whether the chat-apply feature flag
 * is on, so the client can offer apply-to-version only when the server will accept it (US-64).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  message: z.string().trim().min(1, "Send a message").max(4000),
  threadId: z
    .string()
    .regex(/^[0-9a-f]{24}$/, "threadId must be a 24-character hex id")
    .optional(),
});

/** Usage accounting wiring (US-72): only the monthly budget guard applies to chat. */
function buildUsageService(requestId: string, userId: string): UsageService {
  const env = serverEnv();
  const log = requestLogger(requestId, userId);
  return new UsageService({
    usage: new MongoUsageRepository(),
    dailyRunCap: env.DAILY_RUN_CAP,
    dailyUploadCap: env.DAILY_UPLOAD_CAP,
    monthlyBudgetUsd: env.MONTHLY_BUDGET_USD,
    inputUsdPer1k: env.LLM_INPUT_USD_PER_1K,
    outputUsdPer1k: env.LLM_OUTPUT_USD_PER_1K,
    warn: (msg, fields) => log.warn(fields, msg),
  });
}

function buildDeps(onDelta?: (text: string) => void): AskChatDeps {
  return {
    resumes: new MongoResumeRepository(),
    chats: new MongoChatRepository(),
    runs: new MongoRunRepository(),
    gateway: getLlmGateway(),
    ...(onDelta !== undefined ? { onDelta } : {}),
    model: serverEnv().LLM_MODEL_REWRITE,
    blobStore: getBlobStore(),
    parse: (input) => createParserFor(input.filename, input.mimeType).parse(input),
  };
}

/** Whether chat can create a version (US-64): surfaced to the client as `canApply`. */
function chatApplyEnabled(): boolean {
  return serverEnv().FEATURE_CHAT_APPLY === "true";
}

function serializeThread(thread: AskChatOutput["thread"]) {
  return {
    id: thread.id,
    resumeId: thread.resumeId,
    title: thread.title,
    createdAt: thread.createdAt.toISOString(),
    updatedAt: thread.updatedAt.toISOString(),
  };
}

function serializeMessage(message: AskChatOutput["userMessage"]) {
  return {
    id: message.id,
    role: message.role,
    content: message.content,
    createdAt: message.createdAt.toISOString(),
  };
}

function serializeResult(result: AskChatOutput) {
  return {
    thread: serializeThread(result.thread),
    canApply: chatApplyEnabled(),
    userMessage: serializeMessage(result.userMessage),
    assistantMessage: serializeMessage(result.assistantMessage),
    usage: result.usage,
  };
}

function requireResumeId(id: string): string {
  if (!isObjectIdHex(id)) {
    throw new AppError("NOT_FOUND", "Resume not found");
  }
  return id;
}

export const POST = handler(
  async (request, context: { params: Promise<{ id: string }> }, requestId) => {
    const user = await requireUser();
    const { id } = await context.params;
    const resumeId = requireResumeId(id);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new AppError("VALIDATION_FAILED", "Send a JSON body");
    }

    const parsed = BodySchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError("VALIDATION_FAILED", "The chat request is invalid", {
        details: parsed.error.issues.slice(0, 5).map((issue) => ({
          field: issue.path.join(".") || "(root)",
          reason: issue.message,
        })),
      });
    }

    const limit = await takeAiToken(user.id);

    // Monthly budget guard only: the daily run cap does not apply to chat.
    const usageService = buildUsageService(requestId, user.id);
    await usageService.assertChatAllowed(user.id);

    const input = {
      userId: user.id,
      resumeId,
      message: parsed.data.message,
      ...(parsed.data.threadId ? { threadId: parsed.data.threadId } : {}),
    };

    const wantsStream = (request.headers.get("accept") ?? "").includes("text/event-stream");
    if (!wantsStream) {
      const result = await askChat(buildDeps(), input);
      // Record only real model calls: a screened/blocked reply reports 0 tokens and the gateway
      // was never called, so it must not consume an aiRequest. Failures above record nothing.
      if (!result.blocked) {
        await usageService.recordChat(
          user.id,
          result.usage.promptTokens,
          result.usage.completionTokens,
        );
      }
      return jsonOk(serializeResult(result), {
        status: 201,
        requestId,
        headers: rateLimitHeaders(limit.result),
      });
    }

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let closed = false;
        const write = (chunk: string) => {
          if (closed) return;
          try {
            controller.enqueue(sseBytes(chunk));
          } catch {
            closed = true;
          }
        };
        const send = (event: string, data: unknown) => write(sseFrame(event, data));

        request.signal.addEventListener("abort", () => {
          closed = true;
        });

        void (async () => {
          try {
            // Each streamed chunk becomes one `delta` frame as it arrives (R-72); the done
            // frame below carries the persisted messages and usage.
            const result = await askChat(
              buildDeps((text) => send("delta", { content: text })),
              input,
            );
            // Same rule as the JSON path: record real model calls only, and never let an
            // accounting failure replace a completed answer with an error event.
            if (!result.blocked) {
              try {
                await usageService.recordChat(
                  user.id,
                  result.usage.promptTokens,
                  result.usage.completionTokens,
                );
              } catch (error) {
                requestLogger(requestId, user.id).warn(
                  { err: error },
                  "failed to record chat usage",
                );
              }
            }
            // A screened/blocked reply never streams (no model call), so emit its single
            // refusal as one delta to keep the stream client's append logic uniform.
            if (result.blocked) {
              send("delta", { content: result.assistantMessage.content });
            }
            send("done", serializeResult(result));
          } catch (error) {
            const { body: failure } = toPublicError(error, requestId);
            send("error", failure.error);
          } finally {
            closed = true;
            try {
              controller.close();
            } catch {
              // The consumer already closed the stream.
            }
          }
        })();
      },
    });

    return eventStreamResponse(stream, {
      requestId,
      headers: rateLimitHeaders(limit.result),
    });
  },
);

export const GET = handler(
  async (request, context: { params: Promise<{ id: string }> }, requestId) => {
    const user = await requireUser();
    const { id } = await context.params;
    const resumeId = requireResumeId(id);

    const threadId = new URL(request.url).searchParams.get("threadId") ?? undefined;
    if (threadId !== undefined && !isObjectIdHex(threadId)) {
      throw new AppError("VALIDATION_FAILED", "threadId must be a 24-character hex id", {
        details: [{ field: "threadId", reason: "threadId must be a 24-character hex id" }],
      });
    }

    const result = await getChatHistory(
      { resumes: new MongoResumeRepository(), chats: new MongoChatRepository() },
      {
        userId: user.id,
        resumeId,
        ...(threadId ? { threadId } : {}),
      },
    );

    return jsonOk(
      {
        thread: result.thread ? serializeThread(result.thread) : null,
        canApply: chatApplyEnabled(),
        messages: result.messages.map(serializeMessage),
      },
      { requestId },
    );
  },
);
