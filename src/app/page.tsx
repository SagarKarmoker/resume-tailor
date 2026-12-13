import Link from "next/link";
import { FileText, Layers, Lock, MessageSquare, Sparkles, Timer } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const capabilities = [
  {
    icon: FileText,
    title: "Your format, preserved",
    body: "DOCX, PDF and LaTeX come back in the format they arrived in, with structure checked before you download.",
  },
  {
    icon: Sparkles,
    title: "Tailored to one job",
    body: "Requirements are extracted from the job description, then mapped to evidence already in your resume.",
  },
  {
    icon: MessageSquare,
    title: "A conversation, not a rewrite",
    body: "Chat knows your resume and the job description, so follow-up questions keep their context.",
  },
  {
    icon: Layers,
    title: "Nothing invented",
    body: "Employers, titles, dates, degrees and numbers must already exist in your resume. The generator cannot add them.",
  },
  {
    icon: Lock,
    title: "Private by default",
    body: "One account, one owner per record. Resume text never reaches logs or analytics.",
  },
  {
    icon: Timer,
    title: "Fair limits",
    body: "Ten AI requests per minute, with clear headers so your tools can wait instead of guessing.",
  },
];

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col gap-16 px-6 py-16">
      <header className="flex flex-col gap-6">
        <div className="flex items-center gap-2">
          <Badge variant="muted">MVP in progress</Badge>
          <Badge variant="outline">Sprint 1 · foundation</Badge>
        </div>
        <div className="flex max-w-3xl flex-col gap-4">
          <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
            Keep your resume. Change its aim.
          </h1>
          <p className="text-lg text-muted-foreground">
            Upload the resume you already use, paste the job description you want, and get the same
            document tailored to that role — then discuss the changes with an assistant that can see
            both.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="lg" disabled>
            Upload a resume
          </Button>
          <span className="text-sm text-muted-foreground">Accounts open when sprint 1 closes.</span>
        </div>
      </header>

      <section className="flex flex-col gap-6">
        <h2 className="text-2xl font-semibold tracking-tight">What the product promises</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {capabilities.map(({ icon: Icon, title, body }) => (
            <Card key={title}>
              <CardHeader>
                <Icon aria-hidden className="size-5 text-primary" />
                <CardTitle className="text-base">{title}</CardTitle>
                <CardDescription>{body}</CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Where the work is documented</CardTitle>
            <CardDescription>
              Requirements, design, process, quality and delivery live in the repository, not in a
              wiki that drifts.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <span className="text-muted-foreground">docs/01-requirements/srs.md</span>
            <span className="text-muted-foreground">docs/02-architecture/hld.md</span>
            <span className="text-muted-foreground">docs/03-process/sdlc-agile-process.md</span>
            <span className="text-muted-foreground">
              docs/06-traceability/traceability-matrix.md
            </span>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Build status</CardTitle>
            <CardDescription>What is live in this build, and what is still ahead.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span>Compose stack, CI, lint and type gates</span>
              <Badge variant="success">done</Badge>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span>Rate limiter (Redis + memory) and error envelope</span>
              <Badge variant="success">done</Badge>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span>Health endpoint and structured logging</span>
              <Badge variant="success">done</Badge>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span>Accounts, sessions and resume uploads</span>
              <Badge variant="success">done</Badge>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span>MongoDB persistence and the data contract</span>
              <Badge variant="success">done</Badge>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span>Tailoring runs, chat and downloads</span>
              <Badge variant="warning">next</Badge>
            </div>
            <p className="text-muted-foreground">
              Renderers wait on the format decisions (O-1–O-3); the run pipeline is the next sprint.
            </p>
          </CardContent>
        </Card>
      </section>

      <footer className="mt-auto flex flex-col gap-2 border-t border-border pt-6 text-sm text-muted-foreground">
        <span>Resume Modifier — a Scope IDE project.</span>
        <Link className="underline underline-offset-4 hover:text-foreground" href="/">
          Documentation index is in docs/README.md
        </Link>
      </footer>
    </main>
  );
}
