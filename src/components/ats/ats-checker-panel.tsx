"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Loader2, XCircle } from "lucide-react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export interface AtsResumeOption {
  id: string;
  label: string;
  format: string;
}

type Verdict = "Excellent" | "Good" | "Fair" | "Needs work";

interface AtsCheck {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
}

interface AtsCoverageTerm {
  term: string;
  tier: string;
  covered: boolean;
  blockIds: string[];
}

interface AtsCoverage {
  requirements: { must: string[]; nice: string[] };
  coverage: AtsCoverageTerm[];
  coveredCount: number;
  totalCount: number;
  coveragePct: number;
  gaps: string[];
}

interface AtsReport {
  resume: { id: string; label: string; format: string };
  jobDescriptionProvided: boolean;
  score: number;
  verdict: Verdict;
  checks: AtsCheck[];
  coverage: AtsCoverage | null;
}

const verdictVariants: Record<Verdict, "success" | "secondary" | "warning" | "destructive"> = {
  Excellent: "success",
  Good: "secondary",
  Fair: "warning",
  "Needs work": "destructive",
};

const checkIcons = {
  pass: { Icon: CheckCircle2, className: "text-success", srLabel: "Pass" },
  warn: { Icon: AlertTriangle, className: "text-warning", srLabel: "Warning" },
  fail: { Icon: XCircle, className: "text-destructive", srLabel: "Fail" },
} as const;

const formatLabels: Record<string, string> = {
  docx: "DOCX",
  pdf: "PDF",
  latex: "LaTeX",
};

function formatLabel(format: string): string {
  return formatLabels[format] ?? format.toUpperCase();
}

function optionLabel(resume: AtsResumeOption): string {
  return `${resume.label} · ${formatLabel(resume.format)}`;
}

/**
 * ATS checker panel.
 *
 * Picks a resume (optionally uploading one first), optionally pastes or uploads a job
 * description, then posts to /api/ats-check and renders the score, per-check results
 * and — when a job description was supplied — keyword coverage.
 */
export function AtsCheckerPanel({ resumes }: { resumes: AtsResumeOption[] }) {
  const [options, setOptions] = useState<AtsResumeOption[]>(resumes);
  const [selectedId, setSelectedId] = useState(resumes[0]?.id ?? "");
  const [jobDescription, setJobDescription] = useState("");
  const [running, setRunning] = useState(false);
  const [uploadingResume, setUploadingResume] = useState(false);
  const [uploadingJd, setUploadingJd] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [resumeUploadError, setResumeUploadError] = useState<string | undefined>();
  const [jdUploadError, setJdUploadError] = useState<string | undefined>();
  const [report, setReport] = useState<AtsReport | undefined>();

  async function uploadResume(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (file === undefined || uploadingResume) return;
    setResumeUploadError(undefined);
    setUploadingResume(true);
    try {
      const formData = new FormData();
      formData.set("file", file);
      const response = await fetch("/api/resumes", { method: "POST", body: formData });
      const payload = (await response.json().catch(() => undefined)) as
        | {
            resume?: AtsResumeOption;
            data?: { resume?: AtsResumeOption };
            id?: string;
            label?: string;
            format?: string;
            error?: { message?: string };
          }
        | undefined;
      // The upload route returns the record as `{ resume }`; tolerate wrapped or bare shapes.
      const record =
        payload?.resume ??
        payload?.data?.resume ??
        (typeof payload?.id === "string" ? payload : undefined);
      if (!response.ok || record?.id === undefined) {
        setResumeUploadError(
          payload?.error?.message ?? "This resume could not be uploaded. Try again.",
        );
        return;
      }
      const uploaded: AtsResumeOption = {
        id: record.id,
        label: record.label ?? file.name,
        format: record.format ?? file.name.split(".").pop() ?? "",
      };
      setOptions((previous) => [uploaded, ...previous.filter((entry) => entry.id !== uploaded.id)]);
      setSelectedId(uploaded.id);
    } catch {
      setResumeUploadError(
        "This resume could not be uploaded. Check your connection and try again.",
      );
    } finally {
      input.value = "";
      setUploadingResume(false);
    }
  }

  async function uploadJobDescriptionFile(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (file === undefined || uploadingJd) return;
    setJdUploadError(undefined);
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
        | {
            jobDescription?: { id?: string; text?: string | null };
            data?: { jobDescription?: { id?: string; text?: string | null } };
            text?: string;
            error?: { message?: string };
          }
        | undefined;
      const text =
        payload?.jobDescription?.text ?? payload?.data?.jobDescription?.text ?? payload?.text;
      if (!response.ok || typeof text !== "string") {
        setJdUploadError(payload?.error?.message ?? "This file could not be uploaded. Try again.");
        return;
      }
      setJobDescription(text);
    } catch {
      setJdUploadError("This file could not be uploaded. Check your connection and try again.");
    } finally {
      input.value = "";
      setUploadingJd(false);
    }
  }

  async function runCheck() {
    if (running || selectedId.length === 0) return;
    setError(undefined);
    setReport(undefined);
    setRunning(true);
    try {
      const trimmed = jobDescription.trim();
      const response = await fetch("/api/ats-check", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          resumeId: selectedId,
          ...(trimmed.length > 0 ? { jobDescription: trimmed } : {}),
        }),
      });
      const payload = (await response.json().catch(() => undefined)) as
        { report?: AtsReport; error?: { message?: string } } | undefined;
      if (!response.ok || payload?.report === undefined) {
        setError(payload?.error?.message ?? "The ATS check failed. Try again.");
        return;
      }
      setReport(payload.report);
    } catch {
      setError("The ATS check could not be sent. Check your connection and try again.");
    } finally {
      setRunning(false);
    }
  }

  if (options.length === 0) {
    return (
      <Card className="shadow-card">
        <CardHeader>
          <CardTitle className="text-base">Upload a resume first</CardTitle>
          <CardDescription>
            The ATS checker needs a resume to check. Upload one to your library and it will appear
            here, ready to run.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild>
            <Link href="/resumes">Upload a resume</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const score = report ? Math.min(100, Math.max(0, report.score)) : 0;
  const coverage = report?.coverage ?? null;
  const mustTerms = coverage?.coverage.filter((entry) => entry.tier === "must") ?? [];
  const niceTerms = coverage?.coverage.filter((entry) => entry.tier === "nice") ?? [];

  return (
    <div className="flex flex-col gap-6">
      <Card className="shadow-card">
        <CardHeader>
          <CardTitle className="text-base">Resume</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ats-resume">Resume</Label>
            <select
              id="ats-resume"
              value={selectedId}
              disabled={running || uploadingResume}
              onChange={(event) => setSelectedId(event.target.value)}
              className="flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm shadow-sm disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {options.map((resume) => (
                <option key={resume.id} value={resume.id}>
                  {optionLabel(resume)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ats-resume-file">Upload a resume to check instead</Label>
            <Input
              id="ats-resume-file"
              type="file"
              accept=".docx,.pdf,.tex"
              disabled={running || uploadingResume}
              aria-describedby="ats-resume-file-hint"
              onChange={(event) => void uploadResume(event.currentTarget)}
            />
            <p id="ats-resume-file-hint" className="text-xs text-muted-foreground">
              {uploadingResume
                ? "Uploading and reading the file…"
                : "DOCX, PDF or LaTeX (.tex). The uploaded resume is added to your library and selected below."}
            </p>
            {resumeUploadError !== undefined ? (
              <Alert variant="destructive" title="Upload failed">
                {resumeUploadError}
              </Alert>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card className="shadow-card">
        <CardHeader>
          <CardTitle className="text-base">Job description (optional)</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ats-jd">Job description</Label>
            <textarea
              id="ats-jd"
              rows={10}
              value={jobDescription}
              onChange={(event) => setJobDescription(event.target.value)}
              disabled={running}
              placeholder="Paste a posting to check keyword coverage (optional)…"
              className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <p className="text-xs text-muted-foreground">
              Without a job description, the check covers format and parseability only.
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ats-jd-file">Upload JD file</Label>
            <Input
              id="ats-jd-file"
              type="file"
              accept=".docx,.pdf,.tex,.txt,.md"
              disabled={running || uploadingJd}
              aria-describedby="ats-jd-file-hint"
              onChange={(event) => void uploadJobDescriptionFile(event.currentTarget)}
            />
            <p id="ats-jd-file-hint" className="text-xs text-muted-foreground">
              {uploadingJd
                ? "Uploading and reading the file…"
                : "DOCX, PDF, .tex, .txt or Markdown. We'll read the text into the box above."}
            </p>
            {jdUploadError !== undefined ? (
              <Alert variant="destructive" title="Job description upload failed">
                {jdUploadError}
              </Alert>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {error !== undefined ? (
        <Alert variant="destructive" title="ATS check failed">
          {error}
        </Alert>
      ) : null}

      <div>
        <Button
          type="button"
          disabled={running || uploadingResume || selectedId.length === 0}
          onClick={() => void runCheck()}
          className="w-full sm:w-auto"
        >
          {running ? <Loader2 aria-hidden className="animate-spin" /> : null}
          {running ? "Checking…" : "Run ATS check"}
        </Button>
      </div>

      {report !== undefined ? (
        <div className="flex flex-col gap-6">
          <Card className="shadow-card">
            <CardHeader>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className="text-5xl font-semibold tabular-nums">{report.score}</span>
                <span className="text-muted-foreground">/100</span>
                <Badge variant={verdictVariants[report.verdict]}>{report.verdict}</Badge>
              </div>
              <CardDescription>
                {report.jobDescriptionProvided
                  ? "Match + parseability"
                  : "Parseability only (no job description supplied)"}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <div
                role="progressbar"
                aria-label="ATS score"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={score}
                className="h-2 w-full overflow-hidden rounded-full bg-muted"
              >
                <div
                  className={cn(
                    "h-full rounded-full",
                    report.score >= 70
                      ? "bg-primary"
                      : report.score >= 50
                        ? "bg-warning"
                        : "bg-destructive",
                  )}
                  style={{ width: `${score}%` }}
                />
              </div>

              <ul className="divide-y divide-border border-y border-border">
                {report.checks.map((check) => {
                  const { Icon, className, srLabel } = checkIcons[check.status];
                  return (
                    <li key={check.id} className="flex gap-3 py-3">
                      <Icon aria-hidden className={cn("mt-0.5 size-5 shrink-0", className)} />
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <p className="text-sm font-medium">
                          <span className="sr-only">{srLabel}: </span>
                          {check.label}
                        </p>
                        <p className="text-sm text-muted-foreground">{check.detail}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </CardContent>
          </Card>

          {coverage !== null ? (
            <Card className="shadow-card">
              <CardHeader>
                <CardTitle className="text-base">Keyword coverage</CardTitle>
                <CardDescription>
                  {coverage.coveredCount} of {coverage.totalCount} must-have terms evidenced (
                  {coverage.coveragePct}%)
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {coverage.gaps.length > 0 ? (
                  <ul className="flex flex-wrap gap-1.5">
                    {coverage.gaps.map((gap) => (
                      <li key={gap} className="rounded-full border px-2.5 py-0.5 text-xs">
                        {gap}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">No must-have gaps found.</p>
                )}
                {mustTerms.length > 0 || niceTerms.length > 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Must-have: {mustTerms.filter((entry) => entry.covered).length} of{" "}
                    {mustTerms.length} covered
                    {niceTerms.length > 0
                      ? ` · Nice-to-have: ${niceTerms.filter((entry) => entry.covered).length} of ${niceTerms.length} covered`
                      : null}
                  </p>
                ) : null}
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
