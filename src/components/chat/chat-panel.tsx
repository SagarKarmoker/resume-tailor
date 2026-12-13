"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Send } from "lucide-react";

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
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, pending, loadingHistory]);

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
    <Card className={cn("shadow-card", className)}>
      <CardHeader>
        <CardTitle className="text-base">Discuss this resume</CardTitle>
        <CardDescription>
          Answers are grounded in your resume and job description.{" "}
          {canApply
            ? "Applying a suggestion creates a new version; your original stays unchanged."
            : "Chat edits don't modify your file."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {loadError !== undefined ? (
          <Alert variant="destructive" title="Conversation could not be loaded">
            {loadError}
          </Alert>
        ) : null}

        <div
          role="log"
          aria-live="polite"
          aria-label="Chat history"
          className="flex max-h-[480px] min-h-40 flex-col gap-3 overflow-y-auto pr-1"
        >
          {loadingHistory ? (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 aria-hidden className="animate-spin" />
              Loading conversation…
            </p>
          ) : messages.length === 0 && !pending ? (
            <p className="px-2 py-10 text-center text-sm text-muted-foreground">
              No messages yet. Ask about fit, gaps, or wording in this resume.
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {messages.map((message) => {
                const isUser = message.role === "user";
                const time = formatTime(message.createdAt);
                return (
                  <li
                    key={message.id}
                    className={cn("flex flex-col gap-1", isUser ? "items-end" : "items-start")}
                  >
                    <div
                      className={cn(
                        "max-w-[85%] whitespace-pre-wrap break-words px-3.5 py-2.5 text-sm",
                        isUser
                          ? "rounded-2xl rounded-br-md bg-primary text-primary-foreground"
                          : "rounded-2xl rounded-bl-md border border-border bg-muted text-foreground",
                      )}
                    >
                      <span className="sr-only">{isUser ? "You" : "Assistant"}: </span>
                      <p>{message.content}</p>
                    </div>
                    {time !== undefined ? (
                      <p className="px-1 text-[11px] text-muted-foreground">
                        <time dateTime={message.createdAt}>{time}</time>
                      </p>
                    ) : null}
                    {!isUser && canApply ? (
                      appliedMessageIds.has(message.id) ? (
                        <p className="px-1 text-xs text-muted-foreground">
                          New version created —{" "}
                          <a href="#versions-heading" className="underline underline-offset-2">
                            refresh to see it in Versions
                          </a>
                          .
                        </p>
                      ) : (
                        <div className="flex flex-col gap-2">
                          <div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={applyingMessageId !== undefined}
                              onClick={() => void applyMessage(message)}
                            >
                              {applyingMessageId === message.id ? (
                                <Loader2 aria-hidden className="animate-spin" />
                              ) : null}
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
                  </li>
                );
              })}
              {pending ? (
                <li className="flex justify-start">
                  <p
                    role="status"
                    className="flex items-center gap-2 rounded-2xl rounded-bl-md border border-border bg-muted px-3.5 py-2.5 text-sm text-foreground"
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
          className="flex flex-col gap-2 border-t border-border pt-3"
          onSubmit={(event) => {
            event.preventDefault();
            void sendMessage(draft);
          }}
        >
          <div className="flex items-end gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <Label htmlFor="chat-message" className="sr-only">
                Message
              </Label>
              <textarea
                ref={inputRef}
                id="chat-message"
                name="message"
                rows={3}
                value={draft}
                disabled={pending}
                placeholder="Ask about this resume…"
                className="w-full resize-none rounded-xl border border-input bg-background px-3.5 py-2.5 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                onChange={(event) => setDraft(event.target.value)}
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
          <p className="text-xs text-muted-foreground">
            Enter to send · Shift+Enter for a new line
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
