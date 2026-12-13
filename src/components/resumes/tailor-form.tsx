"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Download, Loader2, Wand2 } from "lucide-react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface JobDescriptionRecord {
  id: string;
  title?: string | null;
  company?: string | null;
  text?: string | null;
  source?: string;
  createdAt?: string;
  updatedAt?: string;
}

interface RunAnalysis {
  requirements?: { must?: string[]; nice?: string[] };
  coverage?: { term: string; tier?: string; covered?: boolean; blockIds?: string[] }[];
  coveredCount?: number;
  totalCount?: number;
  coveragePct?: number;
  gaps?: string[];
}

interface RunResponse {
  run: { id: string; model: string; promptVersion: string; tokensIn: number; tokensOut: number };
  version: { id: string; label: string; bytes: number; sha256: string };
  fidelity: { valid: boolean; score: number };
  repairs: number;
  changes: { blockId: string; text: string; rationale: string }[];
  analysis?: RunAnalysis;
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

function jobDescriptionLabel(record: JobDescriptionRecord): string {
  const title = record.title?.trim() ? record.title.trim() : "Untitled job description";
  return record.company?.trim() ? `${title} — ${record.company.trim()}` : title;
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
  const [jobTitle, setJobTitle] = useState("");
  const [company, setCompany] = useState("");
  const [jdText, setJdText] = useState("");
  const [savedJds, setSavedJds] = useState<JobDescriptionRecord[]>([]);
  const [jdLoadFailed, setJdLoadFailed] = useState(false);
  const [selectedJdId, setSelectedJdId] = useState("");
  const [savingJd, setSavingJd] = useState(false);
  const [saveJdError, setSaveJdError] = useState<string | undefined>();
  const [uploadingJd, setUploadingJd] = useState(false);
  const [uploadJdError, setUploadJdError] = useState<string | undefined>();

  useEffect(() => {
    let cancelled = false;

    async function loadSavedJobDescriptions() {
      try {
        const response = await fetch("/api/job-descriptions", {
          headers: { accept: "application/json" },
        });
        const payload = (await response.json().catch(() => undefined)) as
          { jobDescriptions?: JobDescriptionRecord[] } | undefined;
        if (cancelled) return;
        if (!response.ok || !Array.isArray(payload?.jobDescriptions)) {
          setJdLoadFailed(true);
          return;
        }
        setSavedJds(
          payload.jobDescriptions.filter(
            (record) =>
              record !== null && typeof record === "object" && typeof record.id === "string",
          ),
        );
      } catch {
        if (!cancelled) setJdLoadFailed(true);
      }
    }

    void loadSavedJobDescriptions();
    return () => {
      cancelled = true;
    };
  }, []);

  function selectSavedJobDescription(id: string) {
    setSelectedJdId(id);
    if (id.length === 0) return;
    const record = savedJds.find((entry) => entry.id === id);
    if (record === undefined) return;
    setJobTitle(record.title ?? "");
    setCompany(record.company ?? "");
    setJdText(record.text ?? "");
  }

  async function saveJobDescription() {
    if (savingJd || jdText.trim().length === 0) return;
    setSaveJdError(undefined);
    setSavingJd(true);
    try {
      const response = await fetch("/api/job-descriptions", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          title: jobTitle.trim() || undefined,
          company: company.trim() || undefined,
          text: jdText,
        }),
      });
      const payload = (await response.json().catch(() => undefined)) as
        { jobDescription?: JobDescriptionRecord; error?: { message?: string } } | undefined;
      if (!response.ok || payload?.jobDescription?.id === undefined) {
        setSaveJdError(
          payload?.error?.message ?? "This job description could not be saved. Try again.",
        );
        return;
      }
      const record = payload.jobDescription;
      setSavedJds((previous) => [record, ...previous.filter((entry) => entry.id !== record.id)]);
      setSelectedJdId(record.id);
    } catch {
      setSaveJdError(
        "This job description could not be saved. Check your connection and try again.",
      );
    } finally {
      setSavingJd(false);
    }
  }

  async function uploadJobDescriptionFile(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (file === undefined || uploadingJd) return;
    setUploadJdError(undefined);
    setUploadingJd(true);
    try {
      const formData = new FormData();
      formData.set("file", file);
      const response = await fetch("/api/job-descriptions", {
        method: "POST",
        headers: { accept: "application/json" },
        body: formData,
      });
      const payload = (await response.json().catch(() => undefined)) as
        { jobDescription?: JobDescriptionRecord; error?: { message?: string } } | undefined;
      if (!response.ok || payload?.jobDescription?.id === undefined) {
        setUploadJdError(payload?.error?.message ?? "This file could not be uploaded. Try again.");
        return;
      }
      const record = payload.jobDescription;
      setJobTitle(record.title ?? "");
      setCompany(record.company ?? "");
      setJdText(record.text ?? "");
      setSavedJds((previous) => [record, ...previous.filter((entry) => entry.id !== record.id)]);
      setSelectedJdId(record.id);
    } catch {
      setUploadJdError("This file could not be uploaded. Check your connection and try again.");
    } finally {
      input.value = "";
      setUploadingJd(false);
    }
  }

  async function submit(formData: FormData) {
    setError(undefined);
    setResult(undefined);
    setProgress(undefined);

    const jobDescription = jdText.trim();
    const instructions = String(formData.get("instructions") ?? "")
      .trim()
      .slice(0, 2000);
    if (jobDescription.length < 40) {
      setError("Paste at least a few sentences of the job description.");
      return;
    }

    const selectedRecord =
      selectedJdId.length > 0 ? savedJds.find((entry) => entry.id === selectedJdId) : undefined;
    const useSavedId = selectedRecord !== undefined && jdText === (selectedRecord.text ?? "");

    setBusy(true);
    try {
      const response = await fetch("/api/runs", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "text/event-stream" },
        body: JSON.stringify({
          resumeId,
          ...(useSavedId ? { jobDescriptionId: selectedRecord.id } : { jobDescription }),
          jobTitle: jobTitle.trim() || undefined,
          company: company.trim() || undefined,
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

  const analysis = result?.analysis;
  const coverageEntries = analysis?.coverage ?? [];
  const mustCoverage = coverageEntries.filter((entry) => entry.tier === "must");
  const gaps =
    analysis?.gaps ?? mustCoverage.filter((entry) => !entry.covered).map((entry) => entry.term);
  const coveredMustTerms =
    mustCoverage.length > 0
      ? mustCoverage.filter((entry) => entry.covered).map((entry) => entry.term)
      : (analysis?.requirements?.must ?? []).filter((term) => !gaps.includes(term));
  const coveredCount =
    analysis?.coveredCount ?? coverageEntries.filter((entry) => entry.covered).length;
  const totalCount =
    analysis?.totalCount ??
    (coverageEntries.length > 0
      ? coverageEntries.length
      : (analysis?.requirements?.must?.length ?? 0) + (analysis?.requirements?.nice?.length ?? 0));
  const coveragePct =
    analysis?.coveragePct ?? (totalCount > 0 ? Math.round((coveredCount / totalCount) * 100) : 0);
  const coveragePctClamped = Math.min(100, Math.max(0, coveragePct));

  return (
    <div className="flex flex-col gap-6">
      <form
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          void submit(new FormData(event.currentTarget));
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="jobTitle">Role title (optional)</Label>
            <Input
              id="jobTitle"
              name="jobTitle"
              placeholder="Senior Backend Engineer"
              disabled={busy}
              value={jobTitle}
              onChange={(event) => setJobTitle(event.target.value)}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="jobCompany">Company (optional)</Label>
            <Input
              id="jobCompany"
              name="company"
              placeholder="Acme Inc."
              disabled={busy}
              value={company}
              onChange={(event) => setCompany(event.target.value)}
            />
          </div>
        </div>

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="savedJobDescription">Saved job description</Label>
            <select
              id="savedJobDescription"
              value={selectedJdId}
              disabled={busy || jdLoadFailed}
              title={
                jdLoadFailed
                  ? "Saved job descriptions could not be loaded. You can still paste a job description below."
                  : undefined
              }
              onChange={(event) => selectSavedJobDescription(event.target.value)}
              className="flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm shadow-sm disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">Paste below or choose a saved one…</option>
              {savedJds.map((record) => (
                <option key={record.id} value={record.id}>
                  {jobDescriptionLabel(record)}
                </option>
              ))}
            </select>
            {jdLoadFailed ? (
              <p className="text-xs text-muted-foreground">
                Saved job descriptions are unavailable right now.
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="jobDescription">Job description</Label>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy || savingJd || jdText.trim().length === 0}
                onClick={() => void saveJobDescription()}
              >
                {savingJd ? <Loader2 aria-hidden className="animate-spin" /> : null}
                {savingJd ? "Saving…" : "Save to library"}
              </Button>
            </div>
            <textarea
              id="jobDescription"
              name="jobDescription"
              required
              minLength={40}
              rows={10}
              value={jdText}
              onChange={(event) => setJdText(event.target.value)}
              disabled={busy || disabledReason !== undefined}
              className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              placeholder="Paste the posting you are targeting…"
            />
          </div>

          {saveJdError !== undefined ? (
            <Alert variant="destructive" title="Job description not saved">
              {saveJdError}
            </Alert>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="jobDescriptionFile">Upload job description file</Label>
            <Input
              id="jobDescriptionFile"
              name="jobDescriptionFile"
              type="file"
              accept=".docx,.pdf,.tex,.txt,.md"
              disabled={busy || uploadingJd}
              aria-describedby="job-description-file-hint"
              onChange={(event) => void uploadJobDescriptionFile(event.currentTarget)}
            />
            <p id="job-description-file-hint" className="text-xs text-muted-foreground">
              {uploadingJd
                ? "Uploading and reading the file…"
                : "DOCX, PDF, .tex, .txt or Markdown. We'll read the text into the box above."}
            </p>
            {uploadJdError !== undefined ? (
              <p role="alert" className="text-xs text-destructive">
                {uploadJdError}
              </p>
            ) : null}
          </div>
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
          <Button
            type="submit"
            disabled={busy || disabledReason !== undefined}
            className="w-full sm:w-auto"
          >
            {busy ? <Loader2 aria-hidden className="animate-spin" /> : <Wand2 aria-hidden />}
            {busy ? "Tailoring…" : "Tailor this resume"}
          </Button>
        </div>
      </form>

      {result !== undefined ? (
        <Card className="shadow-card">
          <CardHeader>
            <CardTitle className="text-base">Accepted changes</CardTitle>
            <CardDescription>
              {result.changes.length} block{result.changes.length === 1 ? "" : "s"} ·{" "}
              {result.repairs} repair pass{result.repairs === 1 ? "" : "es"} · round trip{" "}
              {result.fidelity.valid ? "passed" : "failed"} ·{" "}
              {result.run.tokensIn + result.run.tokensOut} tokens
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            {analysis !== undefined ? (
              <section
                aria-label="Requirement coverage"
                className="flex flex-col gap-3 border-t border-border pt-4"
              >
                <p className="text-sm font-medium">
                  Requirement coverage {coveredCount}/{totalCount} ({coveragePct}%)
                </p>
                <div
                  role="progressbar"
                  aria-label="Requirement coverage"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={coveragePctClamped}
                  className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
                >
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{ width: `${coveragePctClamped}%` }}
                  />
                </div>
                {coveredMustTerms.length > 0 ? (
                  <ul className="flex flex-wrap gap-1.5">
                    {coveredMustTerms.map((term) => (
                      <li
                        key={term}
                        className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs"
                      >
                        <Check aria-hidden className="size-3" />
                        {term}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {gaps.length > 0 ? (
                  <p className="text-xs text-muted-foreground">Gaps: {gaps.join(", ")}</p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    All must-have requirements are evidenced in your resume.
                  </p>
                )}
              </section>
            ) : null}
            <ul className="flex flex-col gap-3">
              {result.changes.map((change) => (
                <li
                  key={change.blockId}
                  className="rounded-lg border border-border bg-muted/30 px-4 py-3"
                >
                  <p className="font-mono text-xs text-muted-foreground">{change.blockId}</p>
                  <p className="mt-1 text-sm">{change.text}</p>
                  <p className="mt-1 text-sm text-muted-foreground italic">{change.rationale}</p>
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
