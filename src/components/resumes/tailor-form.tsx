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

  async function submit(formData: FormData) {
    setError(undefined);
    setResult(undefined);

    const jobDescription = String(formData.get("jobDescription") ?? "").trim();
    if (jobDescription.length < 40) {
      setError("Paste at least a few sentences of the job description.");
      return;
    }

    setBusy(true);
    try {
      const response = await fetch("/api/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          resumeId,
          jobDescription,
          jobTitle: String(formData.get("jobTitle") ?? "").trim() || undefined,
        }),
      });
      const payload = (await response.json().catch(() => undefined)) as
        (RunResponse & { error?: { message?: string } }) | undefined;

      if (!response.ok) {
        setError(payload?.error?.message ?? "The run failed. Try again.");
        return;
      }

      setResult(payload as RunResponse);
      router.refresh();
    } catch {
      setError("The request could not be sent. Check your connection and try again.");
    } finally {
      setBusy(false);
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
