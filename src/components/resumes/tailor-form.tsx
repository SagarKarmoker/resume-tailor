"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2, Wand2 } from "lucide-react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface RunResponse {
  run: { id: string; model: string; promptVersion: string; tokensIn: number; tokensOut: number };
  version: { id: string; label: string; bytes: number; sha256: string };
  fidelity: { valid: boolean; score: number };
  repairs: number;
  changes: { blockId: string; text: string; rationale: string }[];
}

interface StreamFrame {
  event: string;
  data: string;
}

/**
 * Minimal SSE reader: frames are separated by a blank line, `event:` names the frame and repeated
 * `data:` lines are joined with newlines. Comments (heartbeats) are dropped here.
 */
async function* readFrames(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamFrame> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf("\n\n");
      while (boundary !== -1) {
        const raw = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);

        const frame = parseFrame(raw);
        if (frame !== undefined) yield frame;
        boundary = buffer.indexOf("\n\n");
      }
    }
  } finally {
    reader.releaseLock();
  }
}

function parseFrame(raw: string): StreamFrame | undefined {
  let event = "message";
  const data: string[] = [];

  for (const line of raw.split("\n")) {
    if (line.startsWith(":") || line.length === 0) continue;
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
  }

  return data.length === 0 ? undefined : { event, data: data.join("\n") };
}

/**
 * Tailoring form (US-42, US-43, US-49).
 *
 * The server validates and renders; this component only shows what came back, including the
 * rationale for every change and whether the round-trip gate accepted the file.
 */
export function TailorForm({
  resumeId,
  disabledReason,
}: {
  resumeId: string;
  disabledReason?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [result, setResult] = useState<RunResponse | undefined>();
  const [progress, setProgress] = useState<{ message: string; pct: number } | undefined>();

  async function submit(formData: FormData) {
    setError(undefined);
    setResult(undefined);
    setProgress(undefined);

    const jobDescription = String(formData.get("jobDescription") ?? "").trim();
    const instructions = String(formData.get("instructions") ?? "")
      .trim()
      .slice(0, 2000);
    if (jobDescription.length < 40) {
      setError("Paste at least a few sentences of the job description.");
      return;
    }

    setBusy(true);
    try {
      const response = await fetch("/api/runs", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "text/event-stream" },
        body: JSON.stringify({
          resumeId,
          jobDescription,
          jobTitle: String(formData.get("jobTitle") ?? "").trim() || undefined,
          instructions: instructions || undefined,
        }),
      });

      const contentType = response.headers.get("content-type") ?? "";
      const streaming =
        response.ok && response.body !== null && contentType.includes("text/event-stream");

      if (!streaming) {
        const payload = (await response.json().catch(() => undefined)) as
          (RunResponse & { error?: { message?: string } }) | undefined;

        if (!response.ok) {
          setError(payload?.error?.message ?? "The run failed. Try again.");
          return;
        }
        setResult(payload as RunResponse);
        router.refresh();
        return;
      }

      for await (const frame of readFrames(response.body as ReadableStream<Uint8Array>)) {
        if (frame.event === "progress") {
          const update = JSON.parse(frame.data) as { message: string; pct: number };
          setProgress({ message: update.message, pct: update.pct });
        } else if (frame.event === "done") {
          setResult(JSON.parse(frame.data) as RunResponse);
        } else if (frame.event === "error") {
          const failure = JSON.parse(frame.data) as { message?: string };
          setError(failure.message ?? "The run failed. Try again.");
        }
      }
      router.refresh();
    } catch {
      setError("The request could not be sent. Check your connection and try again.");
    } finally {
      setBusy(false);
      setProgress(undefined);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void submit(new FormData(event.currentTarget));
        }}
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="jobTitle">Role title (optional)</Label>
          <Input
            id="jobTitle"
            name="jobTitle"
            placeholder="Senior Backend Engineer"
            disabled={busy}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="jobDescription">Job description</Label>
          <textarea
            id="jobDescription"
            name="jobDescription"
            required
            minLength={40}
            rows={10}
            disabled={busy || disabledReason !== undefined}
            className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            placeholder="Paste the posting you are targeting…"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="instructions">Additional instructions (optional)</Label>
          <textarea
            id="instructions"
            name="instructions"
            maxLength={2000}
            rows={3}
            disabled={busy || disabledReason !== undefined}
            aria-describedby="instructions-help"
            className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            placeholder="Anything to emphasise or avoid…"
          />
          <p id="instructions-help" className="text-xs text-muted-foreground">
            Preferences only — facts still come from your resume.
          </p>
        </div>

        {disabledReason !== undefined ? (
          <Alert variant="warning" title="Export not available for this format">
            {disabledReason}
          </Alert>
        ) : null}

        {error !== undefined ? (
          <Alert variant="destructive" title="Run failed">
            {error}
          </Alert>
        ) : null}

        {progress !== undefined ? (
          <div role="status" aria-live="polite" className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-3 text-xs text-muted-foreground">
              <span>{progress.message}</span>
              <span className="tabular-nums">{progress.pct}%</span>
            </div>
            <div aria-hidden className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-200"
                style={{ width: `${Math.max(progress.pct, 2)}%` }}
              />
            </div>
          </div>
        ) : null}

        <div>
          <Button type="submit" disabled={busy || disabledReason !== undefined}>
            {busy ? <Loader2 aria-hidden className="animate-spin" /> : <Wand2 aria-hidden />}
            {busy ? "Tailoring…" : "Tailor this resume"}
          </Button>
        </div>
      </form>

      {result !== undefined ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Accepted changes</CardTitle>
            <CardDescription>
              {result.changes.length} block{result.changes.length === 1 ? "" : "s"} ·{" "}
              {result.repairs} repair pass{result.repairs === 1 ? "" : "es"} · round trip{" "}
              {result.fidelity.valid ? "passed" : "failed"} ·{" "}
              {result.run.tokensIn + result.run.tokensOut} tokens
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <ul className="flex flex-col gap-2">
              {result.changes.map((change) => (
                <li key={change.blockId} className="rounded-md border border-border px-3 py-2">
                  <p className="text-sm">{change.text}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{change.rationale}</p>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <a href={`/api/versions/${result.version.id}`}>
                  <Download aria-hidden />
                  Download {result.version.label}
                </a>
              </Button>
              <Button asChild variant="outline">
                <a href={`/resumes/${resumeId}/versions/${result.version.id}`}>Compare</a>
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
