"use client";

import { useEffect, useRef, useState } from "react";
import { Bot, Loader2, MessagesSquare, Send, Sparkles } from "lucide-react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

interface ChatThread {
  id: string;
  resumeId?: string;
  title?: string;
  createdAt?: string;
  updatedAt?: string;
}

interface ChatMessage {
  id: string;
  role: string;
  content: string;
  createdAt?: string;
}

interface ChatHistoryResponse {
  thread?: ChatThread | null;
  messages?: ChatMessage[];
  canApply?: boolean;
  error?: { code?: string; message?: string };
}

interface ChatPostResponse {
  thread?: ChatThread;
  userMessage?: ChatMessage;
  assistantMessage?: ChatMessage;
  canApply?: boolean;
  usage?: { promptTokens?: number; completionTokens?: number };
  error?: { code?: string; message?: string };
}

interface ChatApplyResponse {
  error?: { code?: string; message?: string };
}

const timeFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });

function formatTime(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : timeFormat.format(date);
}

const SUGGESTIONS = [
  "What gaps does my resume have for this posting?",
  "Explain the biggest change you made",
  "How well does this resume match the job?",
] as const;

/**
 * Markdown rendering for assistant answers (models naturally reply with headings, lists
 * and bold — showing raw `##`/`**` to users is a bug). react-markdown escapes raw HTML
 * by default; styling maps every element onto the design tokens. User messages stay
 * plain text (they are the user's own words, not formatted output).
 */
const MARKDOWN_COMPONENTS: Components = {
  h1: ({ children }) => (
    <h3 className="mt-4 mb-2 text-base font-semibold tracking-tight first:mt-0">{children}</h3>
  ),
  h2: ({ children }) => (
    <h3 className="mt-4 mb-2 text-base font-semibold tracking-tight first:mt-0">{children}</h3>
  ),
  h3: ({ children }) => (
    <h4 className="mt-3 mb-1.5 text-sm font-semibold tracking-tight first:mt-0">{children}</h4>
  ),
  h4: ({ children }) => <h5 className="mt-3 mb-1 text-sm font-semibold first:mt-0">{children}</h5>,
  h5: ({ children }) => <h6 className="mt-3 mb-1 text-sm font-semibold first:mt-0">{children}</h6>,
  h6: ({ children }) => (
    <h6 className="mt-3 mb-1 text-xs font-semibold tracking-wide first:mt-0">{children}</h6>
  ),
  p: ({ children }) => <p className="mb-2.5 last:mb-0">{children}</p>,
  ul: ({ children }) => (
    <ul className="mb-2.5 list-disc space-y-1 pl-5 marker:text-muted-foreground">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="mb-2.5 list-decimal space-y-1 pl-5 marker:text-muted-foreground">{children}</ol>
  ),
  li: ({ children }) => <li className="leading-relaxed [&>ul]:mt-1 [&>ol]:mt-1">{children}</li>,
  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
  a: ({ href, children }) => {
    const external = href?.startsWith("http") ?? false;
    return (
      <a
        href={href}
        {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
        className="text-primary underline underline-offset-2 hover:opacity-80"
      >
        {children}
      </a>
    );
  },
  code: ({ children }) => (
    <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">{children}</code>
  ),
  pre: ({ children }) => (
    <pre className="mb-2.5 overflow-x-auto rounded-lg bg-muted p-3 text-xs leading-relaxed [&_code]:bg-transparent [&_code]:p-0">
      {children}
    </pre>
  ),
  blockquote: ({ children }) => (
    <blockquote className="mb-2.5 border-l-2 border-border pl-3 text-muted-foreground italic">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-3 border-border" />,
  table: ({ children }) => (
    <div className="mb-2.5 overflow-x-auto rounded-lg border border-border [&_tbody_tr:last-child_td]:border-b-0">
      <table className="w-full border-collapse text-sm">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border-b border-border bg-muted/60 px-2.5 py-1.5 text-left font-semibold">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="border-b border-border px-2.5 py-1.5 align-top">{children}</td>
  ),
};

/**
 * Resume chat panel (US-60).
 *
 * Answers are grounded in the resume and job description. When the backend reports `canApply`,
 * an assistant message can optionally be applied as a new version via
 * `POST /api/resumes/[id]/chat/apply`; applying a suggestion leaves the original file unchanged.
 * The latest thread is loaded on mount; the thread id returned by each send is kept so
 * follow-ups continue the same conversation.
 */
export function ChatPanel({ resumeId, className }: { resumeId: string; className?: string }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [threadId, setThreadId] = useState<string | undefined>();
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [loadError, setLoadError] = useState<string | undefined>();
  const [sendError, setSendError] = useState<string | undefined>();
  const [canApply, setCanApply] = useState(false);
  const [applyingMessageId, setApplyingMessageId] = useState<string | undefined>();
  const [appliedMessageIds, setAppliedMessageIds] = useState<ReadonlySet<string>>(new Set());
  const [applyErrors, setApplyErrors] = useState<Record<string, string>>({});
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadHistory() {
      try {
        const response = await fetch(`/api/resumes/${encodeURIComponent(resumeId)}/chat`, {
          headers: { accept: "application/json" },
        });
        const payload = (await response.json().catch(() => undefined)) as
          ChatHistoryResponse | undefined;
        if (cancelled) return;

        if (!response.ok) {
          setLoadError(payload?.error?.message ?? "The conversation could not be loaded.");
          return;
        }

        setMessages(payload?.messages ?? []);
        setThreadId(payload?.thread?.id);
        if (typeof payload?.canApply === "boolean") setCanApply(payload.canApply);
      } catch {
        if (!cancelled) {
          setLoadError(
            "The conversation could not be loaded. Check your connection and try again.",
          );
        }
      } finally {
        if (!cancelled) setLoadingHistory(false);
      }
    }

    void loadHistory();
    return () => {
      cancelled = true;
    };
  }, [resumeId]);

  useEffect(() => {
    // Only follow the conversation once it has content; scrolling on mount would
    // shift the empty state up under the panel header.
    if (messages.length === 0) return;
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, pending, loadingHistory]);

  // Reset the auto-grown composer height once the draft is cleared (after send).
  useEffect(() => {
    if (draft === "" && inputRef.current) inputRef.current.style.height = "auto";
  }, [draft]);

  async function sendMessage(text: string) {
    const message = text.trim();
    if (message.length === 0 || pending) return;

    const optimistic: ChatMessage = {
      id: `optimistic-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      role: "user",
      content: message,
    };

    setSendError(undefined);
    setMessages((previous) => [...previous, optimistic]);
    setDraft("");
    setPending(true);

    try {
      const response = await fetch(`/api/resumes/${encodeURIComponent(resumeId)}/chat`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ message, ...(threadId !== undefined ? { threadId } : {}) }),
      });
      const payload = (await response.json().catch(() => undefined)) as
        ChatPostResponse | undefined;

      if (!response.ok) {
        setMessages((previous) => previous.filter((entry) => entry.id !== optimistic.id));
        setDraft(message);
        setSendError(payload?.error?.message ?? "The message could not be sent. Try again.");
        return;
      }

      if (payload?.thread?.id !== undefined) setThreadId(payload.thread.id);
      if (typeof payload?.canApply === "boolean") setCanApply(payload.canApply);

      setMessages((previous) => {
        let next = previous;
        const serverUserMessage = payload?.userMessage;
        if (
          serverUserMessage !== undefined &&
          !next.some((entry) => entry.id === serverUserMessage.id)
        ) {
          next = next.map((entry) => (entry.id === optimistic.id ? serverUserMessage : entry));
        }
        const assistantMessage = payload?.assistantMessage;
        if (
          assistantMessage !== undefined &&
          !next.some((entry) => entry.id === assistantMessage.id)
        ) {
          next = [...next, assistantMessage];
        }
        return next;
      });
    } catch {
      setMessages((previous) => previous.filter((entry) => entry.id !== optimistic.id));
      setDraft(message);
      setSendError("The message could not be sent. Check your connection and try again.");
    } finally {
      setPending(false);
      inputRef.current?.focus();
    }
  }

  async function applyMessage(message: ChatMessage) {
    if (applyingMessageId !== undefined) return;

    setApplyingMessageId(message.id);
    setApplyErrors((previous) => {
      const next = { ...previous };
      delete next[message.id];
      return next;
    });

    try {
      const response = await fetch(`/api/resumes/${encodeURIComponent(resumeId)}/chat/apply`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ instructions: message.content.slice(0, 2000) }),
      });
      const payload = (await response.json().catch(() => undefined)) as
        ChatApplyResponse | undefined;

      if (!response.ok) {
        setApplyErrors((previous) => ({
          ...previous,
          [message.id]:
            payload?.error?.message ?? "This suggestion could not be applied. Try again.",
        }));
        return;
      }

      setAppliedMessageIds((previous) => new Set(previous).add(message.id));
    } catch {
      setApplyErrors((previous) => ({
        ...previous,
        [message.id]: "This suggestion could not be applied. Check your connection and try again.",
      }));
    } finally {
      setApplyingMessageId(undefined);
    }
  }

  return (
    <Card className={cn("flex max-h-[720px] flex-col shadow-card", className)}>
      <CardHeader className="flex shrink-0 flex-row items-start gap-3">
        <span
          aria-hidden
          className="flex size-9 shrink-0 items-center justify-center rounded-full border border-border bg-accent text-foreground"
        >
          <MessagesSquare className="size-4" />
        </span>
        <div className="min-w-0">
          <CardTitle className="text-base">Discuss this resume</CardTitle>
          <CardDescription>
            Answers are grounded in your resume and job description.{" "}
            {canApply
              ? "Applying a suggestion creates a new version; your original stays unchanged."
              : "Chat edits don't modify your file."}
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent className="flex min-h-0 flex-1 flex-col gap-4">
        {loadError !== undefined ? (
          <Alert variant="destructive" title="Conversation could not be loaded">
            {loadError}
          </Alert>
        ) : null}

        <div
          role="log"
          aria-live="polite"
          aria-label="Chat history"
          className="min-h-40 flex-1 overflow-y-auto pr-1"
        >
          {loadingHistory ? (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 aria-hidden className="animate-spin" />
              Loading conversation…
            </p>
          ) : messages.length === 0 && !pending ? (
            <div className="flex flex-col items-center gap-3.5 px-4 pt-8 pb-6 text-center">
              <span
                aria-hidden
                className="flex size-11 items-center justify-center rounded-full border border-border bg-accent text-muted-foreground"
              >
                <MessagesSquare className="size-5" />
              </span>
              <p className="max-w-xs text-sm text-muted-foreground">
                No messages yet. Ask about fit, gaps, or wording in this resume.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {SUGGESTIONS.map((suggestion) => (
                  <Button
                    key={suggestion}
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-full"
                    onClick={() => void sendMessage(suggestion)}
                  >
                    {suggestion}
                  </Button>
                ))}
              </div>
            </div>
          ) : (
            <ul className="flex flex-col gap-5 py-1">
              {messages.map((message) => {
                const isUser = message.role === "user";
                const time = formatTime(message.createdAt);
                return (
                  <li key={message.id}>
                    {isUser ? (
                      <div className="flex flex-col items-end gap-1">
                        <div className="max-w-[85%] rounded-[16px] rounded-br-md bg-primary px-4 py-2.5 text-sm leading-relaxed break-words whitespace-pre-wrap text-primary-foreground">
                          <span className="sr-only">You: </span>
                          <p>{message.content}</p>
                        </div>
                        {time !== undefined ? (
                          <p className="px-1 text-[11px] tabular-nums text-muted-foreground">
                            <time dateTime={message.createdAt}>{time}</time>
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <div className="flex gap-3">
                        <span
                          aria-hidden
                          className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-accent text-foreground"
                        >
                          <Bot className="size-3.5" />
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                          <div className="text-[15px] leading-relaxed break-words text-foreground">
                            <span className="sr-only">Assistant: </span>
                            <ReactMarkdown
                              remarkPlugins={[remarkGfm]}
                              components={MARKDOWN_COMPONENTS}
                            >
                              {message.content}
                            </ReactMarkdown>
                          </div>
                          {time !== undefined ? (
                            <p className="text-[11px] tabular-nums text-muted-foreground">
                              <time dateTime={message.createdAt}>{time}</time>
                            </p>
                          ) : null}
                          {canApply ? (
                            appliedMessageIds.has(message.id) ? (
                              <p className="text-xs text-muted-foreground">
                                New version created —{" "}
                                <a
                                  href="#versions-heading"
                                  className="underline underline-offset-2"
                                >
                                  refresh to see it in Versions
                                </a>
                                .
                              </p>
                            ) : (
                              <div className="flex flex-col gap-2">
                                <div>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={applyingMessageId !== undefined}
                                    onClick={() => void applyMessage(message)}
                                  >
                                    {applyingMessageId === message.id ? (
                                      <Loader2 aria-hidden className="animate-spin" />
                                    ) : (
                                      <Sparkles aria-hidden />
                                    )}
                                    {applyingMessageId === message.id
                                      ? "Applying…"
                                      : "Apply as new version"}
                                  </Button>
                                </div>
                                {applyErrors[message.id] !== undefined ? (
                                  <Alert variant="destructive">{applyErrors[message.id]}</Alert>
                                ) : null}
                              </div>
                            )
                          ) : null}
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
              {pending ? (
                <li>
                  <div className="flex gap-3">
                    <span
                      aria-hidden
                      className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-accent text-foreground"
                    >
                      <Bot className="size-3.5" />
                    </span>
                    <p
                      role="status"
                      className="flex items-center gap-3 pt-1.5 text-sm text-muted-foreground"
                    >
                      <span className="flex items-center gap-1" aria-hidden>
                        <span className="size-1.5 rounded-full bg-muted-foreground motion-safe:animate-pulse" />
                        <span
                          className="size-1.5 rounded-full bg-muted-foreground motion-safe:animate-pulse"
                          style={{ animationDelay: "150ms" }}
                        />
                        <span
                          className="size-1.5 rounded-full bg-muted-foreground motion-safe:animate-pulse"
                          style={{ animationDelay: "300ms" }}
                        />
                      </span>
                      Thinking…
                    </p>
                  </div>
                </li>
              ) : null}
            </ul>
          )}
          <div ref={bottomRef} aria-hidden />
        </div>

        {sendError !== undefined ? (
          <Alert variant="destructive" title="Message not sent">
            {sendError}
          </Alert>
        ) : null}

        <form
          className="shrink-0 border-t border-border pt-4"
          onSubmit={(event) => {
            event.preventDefault();
            void sendMessage(draft);
          }}
        >
          <div className="flex items-end gap-2 rounded-[16px] border border-input bg-background p-2 transition focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40">
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <Label htmlFor="chat-message" className="sr-only">
                Message
              </Label>
              <textarea
                ref={inputRef}
                id="chat-message"
                name="message"
                rows={1}
                value={draft}
                disabled={pending}
                placeholder="Ask about this resume…"
                className="max-h-40 min-w-0 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm leading-relaxed placeholder:text-muted-foreground focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                onChange={(event) => setDraft(event.target.value)}
                onInput={(event) => {
                  const target = event.currentTarget;
                  target.style.height = "auto";
                  target.style.height = `${Math.min(target.scrollHeight, 160)}px`;
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void sendMessage(draft);
                  }
                }}
              />
            </div>
            <Button
              type="submit"
              className="shrink-0"
              disabled={pending || draft.trim().length === 0}
            >
              {pending ? <Loader2 aria-hidden className="animate-spin" /> : <Send aria-hidden />}
              {pending ? "Sending…" : "Send"}
            </Button>
          </div>
          <p className="px-1 pt-2 text-[11px] text-muted-foreground">
            Enter to send · Shift+Enter for a new line
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
