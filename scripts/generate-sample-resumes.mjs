#!/usr/bin/env node
/* global process, console */
/* eslint-disable no-console -- CLI generator: stdout is the user interface */
/**
 * Generates realistic sample resume + job-description scenarios under sample-resumes/.
 * All people, companies and metrics are fictional, invented for trying the app end to end:
 * upload a resume, paste (or upload) the matching JD, tailor, and discuss the gaps in chat.
 *
 * Usage: node scripts/generate-sample-resumes.mjs
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import { PDFDocument, StandardFonts } from "pdf-lib";

const OUT = join(process.cwd(), "sample-resumes");

/* ------------------------------------------------------------------ content */

const SCENARIOS = [
  {
    id: "01-backend-engineer",
    persona: {
      name: "Arjun Mehta",
      title: "Senior Backend Engineer",
      contact:
        "arjun.mehta@example.com | +1 (512) 555-0148 | Austin, TX | linkedin.com/in/arjunmehta",
      summary:
        "Backend engineer with 7 years building payment and healthcare APIs in TypeScript. I care about boring, observable systems: typed contracts, idempotent jobs, and latency budgets that teams actually measure.",
      experience: [
        {
          role: "Senior Backend Engineer",
          company: "Helios Health",
          period: "2022 - Present",
          bullets: [
            "Led the migration of the claims-pricing service from a monolith to three Node.js/TypeScript services, cutting p99 latency by 42% (480ms to 280ms) at 900 requests per second peak.",
            "Designed an idempotent payment-reversal flow with Redis-backed deduplication, reducing duplicate provider charges from 0.4% of transactions to under 0.01%.",
            "Introduced structured logging and OpenTelemetry traces across 14 services, cutting median incident diagnosis time from 55 minutes to 18 minutes.",
            "Mentored 4 engineers; ran weekly design reviews and the team's TypeScript guild.",
          ],
        },
        {
          role: "Backend Engineer",
          company: "Northwind Traders",
          period: "2019 - 2022",
          bullets: [
            "Built the subscriptions billing API (PostgreSQL, Redis, Stripe) serving 60,000 paying accounts; owned dunning retry logic that recovered 11% of failed first payments.",
            "Shipped a GraphQL gateway consolidating 6 REST services, reducing median mobile payload size by 38%.",
            "Migrated background jobs from cron to BullMQ queues on Redis, eliminating overlapping job runs during deploys.",
          ],
        },
      ],
      skills: [
        "TypeScript, Node.js, PostgreSQL, Redis, GraphQL, REST, BullMQ, Kafka basics",
        "AWS (ECS, RDS, SQS, Lambda), Docker, GitHub Actions, Terraform basics",
        "Observability: OpenTelemetry, Prometheus, Grafana, structured logging with pino",
      ],
      education: ["B.Tech, Computer Science, VIT Vellore, 2015 - 2019"],
    },
    jobDescription: `Senior Backend Engineer, Payments Platform
Helios Health is hiring a Senior Backend Engineer to own the services that price and reconcile
healthcare claims in real time. You will join a team of eight engineers (four backend, two
platform, two QA) working in TypeScript end to end.

What you will do:
- Design and build high-throughput Node.js/TypeScript services that price claims at
  1,000+ requests per second, with p99 latency under 300ms.
- Own PostgreSQL schemas and Redis-backed caching/deduplication for idempotent payment flows.
- Work on event-driven integrations (Kafka or SQS) between pricing, ledger and provider networks.
- Drive reliability: structured logging, distributed tracing, SLOs and blameless postmortems.
- Mentor mid-level engineers and lead design reviews for cross-team features.

Required:
- 5+ years of backend experience with TypeScript and Node.js in production.
- Deep PostgreSQL experience: indexing, query tuning, migrations at scale.
- Production experience with Redis (caching, queues or deduplication).
- Experience running services on AWS (ECS, RDS, SQS) with infrastructure as code.
- A track record of reducing latency or cost with measurable results.

Nice to have:
- Kubernetes (EKS) operational experience.
- Payments, billing or healthcare claims domain knowledge.
- GraphQL federation experience.

We offer a remote-friendly US team, quarterly on-sites in Austin, and an engineering culture that
values written design docs over meeting-heavy coordination.`,
  },
  {
    id: "02-frontend-engineer",
    persona: {
      name: "Elena Kowalski",
      title: "Senior Frontend Engineer",
      contact:
        "elena.kowalski@example.com | +48 600 555 014 | Warsaw, PL (CET, remote EU) | github.com/elenak-dev",
      summary:
        "Frontend engineer specialising in design systems and performant React products. I build interfaces that stay fast on mid-range laptops and usable with a keyboard, a screen reader, or both.",
      experience: [
        {
          role: "Senior Frontend Engineer",
          company: "Brightcart",
          period: "2021 - Present",
          bullets: [
            "Own the Brightcart design system (32 components, React + TypeScript + Tailwind): adopted by 5 product squads, cutting feature UI build time by roughly 30%.",
            "Led Core Web Vitals program: LCP improved from 3.9s to 1.8s on product listing pages via route-level code splitting, image budgets and font loading strategy.",
            "Ran WCAG 2.2 AA audit remediation across checkout and account areas; keyboard-only task completion in moderated testing rose from 62% to 96%.",
            "Introduced Playwright visual/regression and end-to-end suites (180+ tests) wired into CI with traced failure artifacts.",
          ],
        },
        {
          role: "Frontend Engineer",
          company: "Studio Nordhaus (agency)",
          period: "2018 - 2021",
          bullets: [
            "Shipped 14 marketing and e-commerce sites for clients in retail and hospitality, owning everything from accessibility statements to deployment pipelines.",
            "Built a reusable animation/layout toolkit that became the agency default for campaign pages.",
          ],
        },
      ],
      skills: [
        "React 19, TypeScript, Next.js (App Router), TanStack Query, Tailwind CSS",
        "Design systems, Storybook, Figma-to-code workflows, WCAG 2.2 AA auditing",
        "Performance budgets, Core Web Vitals, Playwright, Vitest, Lighthouse CI",
      ],
      education: ["M.Sc, Human-Computer Interaction, University of Warsaw, 2014 - 2016"],
    },
    jobDescription: `Senior Frontend Engineer, Product Design Engineering
Brightcart is looking for a Senior Frontend Engineer for our self-serve analytics dashboard
(React, TypeScript, ~40k weekly active users). You will partner directly with design on the
component library and own dashboard performance end to end.

Responsibilities:
- Build data-dense React/TypeScript interfaces: virtualized tables, saved views, realtime updates.
- Evolve our design system (tokens, primitives, docs) used by five squads.
- Own web performance budgets: LCP, INP and bundle size, with CI enforcement.
- Drive our accessibility roadmap to WCAG 2.2 AA across the product surface.
- Mentor engineers in frontend craft: testing strategy, review quality, DX tooling.

Must have:
- 5+ years with React and TypeScript in production SaaS or e-commerce products.
- Deep knowledge of design systems and accessible component patterns.
- Hands-on performance work (Core Web Vitals) with before/after data.
- End-to-end testing experience with Playwright or Cypress.

Nice to have:
- Vue or Svelte experience (we have one legacy marketing surface in Vue).
- Data visualisation (D3, canvas) for custom charts.
- Experience with micro-frontends.

Remote within EU ±2h. Annual team weeks in Warsaw and Lisbon.`,
  },
  {
    id: "03-data-analyst",
    persona: {
      name: "Sofia Ramirez",
      title: "Product Data Analyst",
      contact:
        "sofia.ramirez@example.com | +34 600 555 019 | Madrid, ES | linkedin.com/in/sofiaramirezdata",
      summary:
        "Product data analyst turning messy event pipelines into decisions teams trust. SQL-native, dbt-first, and stubborn about metric definitions written down in the warehouse instead of in slide decks.",
      experience: [
        {
          role: "Product Data Analyst",
          company: "Dataforge",
          period: "2020 - Present",
          bullets: [
            "Rebuilt the activation funnel in dbt: exposed drop-off by plan type and onboarding step, informing a signup-flow redesign that lifted trial-to-paid conversion from 21% to 27%.",
            "Designed and analysed 23 A/B tests; built the team's experiment readout template (guardrail metrics, novelty checks, decision log) now the company standard.",
            "Own 40+ Tableau dashboards for product and GTM; introduced semantic metric layer (dbt metrics) so Revenue and Product report identical conversion numbers.",
            "Partnered with data engineering to fix event taxonomy drift: event coverage audits cut untracked key actions from 18% to under 3%.",
          ],
        },
        {
          role: "Business Intelligence Analyst",
          company: "Grupo Andina Retail",
          period: "2018 - 2020",
          bullets: [
            "Automated weekly commercial reporting in SQL/Python, replacing 3 days of manual spreadsheet work with a scheduled pipeline.",
            "Built store-level sales forecasting notebooks used by regional managers for staffing plans.",
          ],
        },
      ],
      skills: [
        "SQL (PostgreSQL, Snowflake), Python (pandas, Polars), dbt, Git, Airflow basics",
        "Experimentation: hypothesis design, sequential monitoring, CUPED basics",
        "Tableau, Mixpanel, Amplitude; stakeholder storytelling and metric governance",
      ],
      education: ["B.Sc, Statistics, Universidad Complutense de Madrid, 2014 - 2018"],
    },
    jobDescription: `Product Data Analyst (Growth)
Dataforge is hiring a Product Data Analyst to join the Growth pod (product, design, eng).
You will own experimentation readouts and the activation funnel, and help us replace
dashboard sprawl with a governed metric layer.

What you will do:
- Analyse product funnels in SQL/Python; define activation and retention metrics with PMs.
- Design and read out A/B tests end to end, including guardrails and long-term holdouts.
- Maintain dbt models and semantic metrics so every team reports the same numbers.
- Build executive-facing reporting in Looker (our standard BI tool as of this year).
- Audit event taxonomy and instrumentation quality with product engineering.

Required:
- 3+ years in product or growth data roles with heavy SQL.
- Production dbt experience (models, tests, documentation) is essential.
- Python for analysis (pandas or Polars); comfort with git-based workflows.
- Experience designing and analysing A/B tests, including common pitfalls (peeking, SRM).

Nice to have:
- Looker / LookML experience (moving from Tableau this year).
- Forecasting or causal inference experience (diff-in-diff, synthetic control).
- B2B SaaS domain knowledge.

Remote in Spain or EU ±1h, with monthly Madrid meetups and a strong writing culture.`,
  },
  {
    id: "04-product-manager-gap-example",
    persona: {
      name: "James O'Connor",
      title: "Product Manager",
      contact:
        "james.oconnor@example.com | +353 87 555 0134 | Dublin, IE | linkedin.com/in/jamesoconnorpm",
      summary:
        "Product manager for consumer SaaS: discovery, experimentation and roadmap delivery with engineering trios. Strongest in onboarding, activation and pricing packaging.",
      experience: [
        {
          role: "Senior Product Manager",
          company: "Loopwork (B2B SaaS, HR tooling)",
          period: "2022 - Present",
          bullets: [
            "Own onboarding and activation for a 45,000-seat product: ran 18 discovery interviews per cycle and shipped a guided-setup revamp that lifted week-1 activation from 34% to 47%.",
            "Led pricing packaging research (Van Westendorp + competitive teardown) behind a 12% ARPU uplift after the 2024 packaging change.",
            "Partner with data on an experimentation roadmap: 31 tests shipped in 18 months, including a clear FAIL on gamified checklists (no activation effect, +support tickets).",
            "Run the quarterly planning process: outcome-based roadmap (OKRs), now-candidate-later-now framing adopted by 9 squads.",
          ],
        },
        {
          role: "Product Manager",
          company: "Harbourline Media",
          period: "2019 - 2022",
          bullets: [
            "Launched a self-serve creator dashboard; grew weekly active creators from 2,100 to 6,400 in 12 months.",
            "Introduced opportunity-solution trees and continuous discovery habits to a 12-person product org.",
          ],
        },
      ],
      skills: [
        "Discovery: interviews, JTBD, opportunity-solution trees, prototyping (Figma)",
        "Experimentation and analytics: Amplitude, Mixpanel, feature flags, funnel analysis",
        "Roadmapping and stakeholder management; SQL for self-serve analysis (postgres)",
      ],
      education: ["BBA, Marketing, Dublin City University, 2012 - 2016"],
    },
    jobDescription: `Senior Technical Product Manager, Cloud Platform
PlatformCo is hiring a Senior Technical PM to own our container platform roadmap (managed
Kubernetes control plane, 400+ enterprise customers). This is a deeply technical role:
you will sit with platform engineers, read architecture docs, and own roadmap trade-offs
between features, reliability and cost.

Responsibilities:
- Own the platform roadmap: scheduling, networking, observability and upgrade experience.
- Talk to enterprise platform teams weekly; translate pain into sequenced, measurable bets.
- Define platform SLOs with SRE and drive error-budget policy trade-offs.
- Partner with engineering on build-vs-buy for components (runtime, policy engine, billing).
- Bring a point of view on AI-assisted operations features for the platform roadmap.

Required:
- 5+ years as a PM in B2B SaaS, including at least 2 years on infrastructure/platform products.
- Working knowledge of Kubernetes internals (scheduling, networking, operators) and cloud VMs.
- Experience with developer-platform customers: evaluating DX by time-to-first-deploy etc.
- Strong analytical skills: funnel/SLO dashboards, cohort analysis, SQL fluency.

Nice to have:
- Experience shipping ML/AI features or MLOps tooling.
- Open-source contributions to CNCF ecosystem projects.
- Enterprise sales cycles and procurement experience.

Dublin hybrid (2 days/week in office).`,
  },
];

/* ------------------------------------------------------------------ DOCX */

async function renderDocx(persona) {
  const p = (text, opts = {}) => new Paragraph({ children: [new TextRun({ text, ...opts })] });
  const bullet = (text) =>
    new Paragraph({ children: [new TextRun({ text })], bullet: { level: 0 } });
  const children = [
    new Paragraph({
      alignment: "center",
      children: [new TextRun({ text: persona.name.toUpperCase(), bold: true, size: 32 })],
    }),
    new Paragraph({
      alignment: "center",
      children: [new TextRun({ text: persona.contact, size: 20 })],
    }),
    p(persona.title, { italic: true, size: 22 }),
    p(persona.summary),
    p("Experience", { heading: HeadingLevel.HEADING_1 }),
  ];
  for (const job of persona.experience) {
    children.push(
      p(`${job.company} — ${job.role} (${job.period})`, { heading: HeadingLevel.HEADING_2 }),
    );
    for (const b of job.bullets) children.push(bullet(b));
  }
  children.push(p("Skills", { heading: HeadingLevel.HEADING_1 }));
  for (const s of persona.skills) children.push(bullet(s));
  children.push(p("Education", { heading: HeadingLevel.HEADING_1 }));
  for (const e of persona.education) children.push(p(e));

  const doc = new Document({
    creator: "sample-resumes generator",
    title: `${persona.name} — Resume`,
    sections: [{ properties: {}, children }],
  });
  return Packer.toBuffer(doc);
}

/* ------------------------------------------------------------------ PDF */

const ascii = (t) =>
  t
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/·/g, "|")
    .replace(/•/g, "-")
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "");

async function renderPdf(persona) {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pageW = 595;
  const pageH = 842;
  const margin = 50;
  const maxW = pageW - margin * 2;
  let page;
  let y;

  const newPage = () => {
    page = pdf.addPage([pageW, pageH]);
    y = pageH - margin;
  };
  newPage();

  const drawWrapped = (rawText, font, size, leading, indent = 0) => {
    const text = ascii(rawText);
    const words = text.split(/\s+/).filter(Boolean);
    let line = "";
    const flush = (l) => {
      if (y < margin + leading) newPage();
      page.drawText(l, { x: margin + indent, y, size, font });
      y -= leading;
    };
    for (const word of words) {
      const trial = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(trial, size) > maxW - indent && line) {
        flush(line);
        line = word;
      } else {
        line = trial;
      }
    }
    if (line) flush(line);
  };

  const heading = (text) => {
    y -= 8;
    if (y < margin + 24) newPage();
    page.drawText(ascii(text.toUpperCase()), { x: margin, y, size: 13, font: bold });
    y -= 20;
  };

  page.drawText(ascii(persona.name.toUpperCase()), { x: margin, y, size: 20, font: bold });
  y -= 24;
  drawWrapped(persona.contact, regular, 10, 14);
  y -= 4;
  drawWrapped(persona.title, regular, 11, 14);
  y -= 6;
  drawWrapped(persona.summary, regular, 10, 14);

  heading("Experience");
  for (const job of persona.experience) {
    drawWrapped(`${job.company} - ${job.role} (${job.period}).`, bold, 11, 15);
    for (const b of job.bullets) drawWrapped(`${b}.`, regular, 10, 14, 14);
    y -= 4;
  }
  heading("Skills");
  for (const s of persona.skills) drawWrapped(`${s}.`, regular, 10, 14, 14);
  heading("Education");
  for (const e of persona.education) drawWrapped(`${e}.`, regular, 10, 14);

  return pdf.save();
}

/* ------------------------------------------------------------------ TEX */

const texEscape = (t) =>
  t
    .replace(/\\/g, "\\textbackslash{}")
    .replace(/%/g, "\\%")
    .replace(/&/g, "\\&")
    .replace(/#/g, "\\#")
    .replace(/_/g, "\\_")
    .replace(/\$/g, "\\$");

function renderTex(persona) {
  const items = persona.experience
    .map(
      (job) =>
        `\\role{${texEscape(job.company)}} --- ${texEscape(job.role)} (${texEscape(job.period)})\n\\begin{itemize}\n${job.bullets.map((b) => `  \\item ${texEscape(b)}`).join("\n")}\n\\end{itemize}`,
    )
    .join("\n");
  const skills = persona.skills.map((s) => `  \\item ${texEscape(s)}`).join("\n");
  const education = persona.education.map((e) => texEscape(e)).join(" \\\\\n");
  return String.raw`\documentclass[11pt]{article}
\usepackage[margin=1in]{geometry}
\usepackage{enumitem}
\newcommand{\role}[1]{\textbf{#1}}

\begin{document}

\begin{center}
\textbf{${texEscape(persona.name)}} \\
${texEscape(persona.contact.replaceAll("|", "\\textbullet{}"))}
\end{center}

${texEscape(persona.title)}

${texEscape(persona.summary)}

\section{Experience}
${items}

\section{Skills}
\begin{itemize}
${skills}
\end{itemize}

\section{Education}
${education}

\end{document}
`;
}

/* ------------------------------------------------------------------ main */

const FORMATS = {
  "01-backend-engineer": ["docx", "pdf", "tex"],
  "02-frontend-engineer": ["docx", "tex"],
  "03-data-analyst": ["pdf", "docx"],
  "04-product-manager-gap-example": ["docx"],
};

for (const scenario of SCENARIOS) {
  const dir = join(OUT, scenario.id);
  await mkdir(dir, { recursive: true });
  for (const fmt of FORMATS[scenario.id] ?? ["docx"]) {
    if (fmt === "docx") {
      await writeFile(join(dir, "resume.docx"), await renderDocx(scenario.persona));
    } else if (fmt === "pdf") {
      await writeFile(join(dir, "resume.pdf"), await renderPdf(scenario.persona));
    } else {
      await writeFile(join(dir, "resume.tex"), renderTex(scenario.persona));
    }
  }
  await writeFile(join(dir, "job-description.txt"), `${scenario.jobDescription.trim()}\n`);
  console.log(`wrote ${scenario.id}: ${FORMATS[scenario.id].join(", ")} + job-description.txt`);
}
console.log(`done -> ${OUT}`);
