import { documentText, type ParsedDocument } from "@/domain/document/types";
import {
  CHAT_SCOPE_REFUSAL,
  buildChatSystemPrompt,
  screenChatInput,
} from "@/domain/chat/screening";
import type { BlobStore } from "@/ports/blob-store";
import type { ChatMessageRecord, ChatRepository, ChatThreadRecord } from "@/ports/chat-repository";
import type { LlmCompletionRequest, LlmGateway, LlmMessage } from "@/ports/llm-gateway";
import type { ResumeRecord } from "@/domain/resume/types";
import type { ResumeRepository } from "@/ports/resume-repository";
import type { RunRepository } from "@/ports/run-repository";
import { AppError } from "@/lib/errors";
import { newObjectIdHex } from "@/lib/ids";

/**
 * Chat use cases (US-60–US-63, R-70–R-76).
 *
 * Advise-only (O-10): nothing here applies an edit to a resume version, and the system prompt
 * tells the model so. The order is the contract:
 *   1. the resume must belong to the user, else NOT_FOUND;
 *   2. the thread is resolved (explicit, latest, or newly created from the first message);
 *   3. the message is screened — a blocked message is persisted with a refusal and the model
 *      is never called;
 *   4. otherwise the model is grounded in the parsed resume text plus the latest completed
 *      run's job description, and both messages are persisted.
 */
export interface AskChatDeps {
  resumes: ResumeRepository;
  chats: ChatRepository;
  runs: Pick<RunRepository, "findLatestCompletedForResume">;
  gateway: LlmGateway;
  /**
   * When present, the completion is streamed through `gateway.stream` and each delta is
   * forwarded here as it arrives (R-72). The blocked/screened path never calls either.
   */
  onDelta?: (text: string) => void;
  model: string;
  blobStore?: BlobStore;
  parse?: (input: {
    filename: string;
    mimeType: string;
    bytes: Uint8Array;
  }) => Promise<ParsedDocument>;
  /** Optional shortcut used by tests/simple wiring: return the resume's plain text directly. */
  parseDocumentText?: (input: {
    resume: ResumeRecord;
    filename: string;
    mimeType: string;
    bytes: Uint8Array;
  }) => Promise<string>;
  now?: () => Date;
}

export interface AskChatInput {
  userId: string;
  resumeId: string;
  message: string;
  threadId?: string;
}

export interface AskChatOutput {
  thread: ChatThreadRecord;
  userMessage: ChatMessageRecord;
  assistantMessage: ChatMessageRecord;
  usage: { promptTokens: number; completionTokens: number };
  blocked: boolean;
}

export interface ChatHistoryInput {
  userId: string;
  resumeId: string;
  threadId?: string;
}

export interface ChatHistoryOutput {
  thread: ChatThreadRecord | undefined;
  messages: ChatMessageRecord[];
}

const MAX_HISTORY_FOR_MODEL = 20;

function threadTitleFrom(message: string): string {
  const collapsed = message.trim().replace(/\s+/g, " ");
  return collapsed.length > 60 ? collapsed.slice(0, 60).trimEnd() : collapsed;
}

/**
 * Strictly increasing timestamps so user/assistant rows sharing a millisecond still order.
 * Module-level (not per-call): two calls landing in the same millisecond must not interleave.
 */
let lastChatTimestamp = 0;
function monotonic(now: () => Date): () => Date {
  return () => {
    const candidate = Math.max(now().getTime(), lastChatTimestamp + 1);
    lastChatTimestamp = candidate;
    return new Date(candidate);
  };
}

async function requireOwnedResume(
  resumes: ResumeRepository,
  userId: string,
  resumeId: string,
): Promise<ResumeRecord> {
  const resume = await resumes.findByUserAndId(userId, resumeId);
  if (resume === undefined || resume.deletedAt !== undefined) {
    throw new AppError("NOT_FOUND", "Resume not found");
  }
  return resume;
}

async function resolveThread(
  deps: AskChatDeps,
  input: AskChatInput,
  message: string,
  nextTimestamp: () => Date,
): Promise<ChatThreadRecord> {
  if (input.threadId !== undefined) {
    const thread = await deps.chats.findThreadForUser(input.userId, input.threadId);
    if (thread === undefined || thread.resumeId !== input.resumeId) {
      throw new AppError("NOT_FOUND", "Chat thread not found");
    }
    return thread;
  }

  const latest = await deps.chats.findLatestThreadForUser(input.userId, input.resumeId);
  if (latest !== undefined) return latest;

  const at = nextTimestamp();
  return deps.chats.createThread({
    id: newObjectIdHex(),
    resumeId: input.resumeId,
    userId: input.userId,
    title: threadTitleFrom(message) || "New chat",
    createdAt: at,
    updatedAt: at,
  });
}

async function loadResumeText(deps: AskChatDeps, resume: ResumeRecord): Promise<string> {
  try {
    if (deps.parseDocumentText !== undefined) {
      const bytes =
        deps.blobStore !== undefined
          ? await deps.blobStore.get(resume.source.key)
          : new Uint8Array();
      return await deps.parseDocumentText({
        resume,
        filename: resume.source.filename,
        mimeType: resume.source.mimeType,
        bytes,
      });
    }
    if (deps.blobStore !== undefined && deps.parse !== undefined) {
      const bytes = await deps.blobStore.get(resume.source.key);
      const document = await deps.parse({
        filename: resume.source.filename,
        mimeType: resume.source.mimeType,
        bytes: bytes.slice(),
      });
      return documentText(document);
    }
  } catch {
    // Context is best-effort grounding: an unreadable source must not break the conversation.
    return "";
  }
  return "";
}

export async function askChat(deps: AskChatDeps, input: AskChatInput): Promise<AskChatOutput> {
  const message = input.message.trim();
  if (message.length === 0) {
    throw new AppError("VALIDATION_FAILED", "Send a message");
  }
  if (message.length > 4000) {
    throw new AppError("VALIDATION_FAILED", "The message is too long (4000 characters maximum)");
  }

  const resume = await requireOwnedResume(deps.resumes, input.userId, input.resumeId);
  const nextTimestamp = monotonic(deps.now ?? (() => new Date()));
  const thread = await resolveThread(deps, input, message, nextTimestamp);

  const screening = screenChatInput(message);

  // History for the model is read before persisting so the current message is appended once.
  const history = screening.blocked ? [] : await deps.chats.listMessages(thread.id);

  const userMessage = await deps.chats.appendMessage({
    id: newObjectIdHex(),
    threadId: thread.id,
    userId: input.userId,
    role: "user",
    content: message,
    createdAt: nextTimestamp(),
  });

  if (screening.blocked) {
    const assistantMessage = await deps.chats.appendMessage({
      id: newObjectIdHex(),
      threadId: thread.id,
      userId: input.userId,
      role: "assistant",
      content: CHAT_SCOPE_REFUSAL,
      createdAt: nextTimestamp(),
    });
    const touchedAt = nextTimestamp();
    await deps.chats.touchThread(thread.id, touchedAt);
    return {
      thread: { ...thread, updatedAt: touchedAt },
      userMessage,
      assistantMessage,
      usage: { promptTokens: 0, completionTokens: 0 },
      blocked: true,
    };
  }

  const [resumeText, latestRun] = await Promise.all([
    loadResumeText(deps, resume),
    deps.runs.findLatestCompletedForResume(input.userId, input.resumeId).catch(() => undefined),
  ]);

  const prior: LlmMessage[] = history
    .filter((entry) => entry.role === "user" || entry.role === "assistant")
    .slice(-MAX_HISTORY_FOR_MODEL)
    .map((entry) => ({ role: entry.role, content: entry.content }));

  const completionRequest: LlmCompletionRequest = {
    model: deps.model,
    messages: [
      {
        role: "system",
        content: buildChatSystemPrompt({
          resumeText,
          ...(latestRun !== undefined ? { jobDescription: latestRun.jobDescription } : {}),
        }),
      },
      ...prior,
      { role: "user", content: message },
    ],
    temperature: 0.2,
  };
  const completion =
    deps.onDelta !== undefined
      ? await deps.gateway.stream(completionRequest, deps.onDelta)
      : await deps.gateway.complete(completionRequest);

  const assistantText =
    completion.text.trim().length > 0 ? completion.text.trim() : CHAT_SCOPE_REFUSAL;

  const assistantMessage = await deps.chats.appendMessage({
    id: newObjectIdHex(),
    threadId: thread.id,
    userId: input.userId,
    role: "assistant",
    content: assistantText,
    ...(latestRun !== undefined ? { runId: latestRun.id } : {}),
    createdAt: nextTimestamp(),
  });
  const touchedAt = nextTimestamp();
  await deps.chats.touchThread(thread.id, touchedAt);

  return {
    thread: { ...thread, updatedAt: touchedAt },
    userMessage,
    assistantMessage,
    usage: {
      promptTokens: completion.usage.promptTokens,
      completionTokens: completion.usage.completionTokens,
    },
    blocked: false,
  };
}

/** Latest thread (or the requested one) and its messages, oldest first (R-70, R-73). */
export async function getChatHistory(
  deps: Pick<AskChatDeps, "resumes" | "chats">,
  input: ChatHistoryInput,
): Promise<ChatHistoryOutput> {
  const resume = await requireOwnedResume(deps.resumes, input.userId, input.resumeId);

  let thread: ChatThreadRecord | undefined;
  if (input.threadId !== undefined) {
    thread = await deps.chats.findThreadForUser(input.userId, input.threadId);
    if (thread === undefined || thread.resumeId !== resume.id) {
      throw new AppError("NOT_FOUND", "Chat thread not found");
    }
  } else {
    thread = await deps.chats.findLatestThreadForUser(input.userId, resume.id);
  }

  if (thread === undefined) return { thread: undefined, messages: [] };
  return { thread, messages: await deps.chats.listMessages(thread.id) };
}
