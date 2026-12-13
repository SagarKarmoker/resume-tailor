import Link from "next/link";
import { IBM_Plex_Sans, Newsreader } from "next/font/google";
import {
  FileCode2,
  FileText,
  FileType2,
  FileCheck2,
  Lock,
  MessageSquare,
  ShieldCheck,
} from "lucide-react";

import styles from "@/components/marketing/landing.module.css";

const display = Newsreader({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-landing-display",
  weight: ["400", "500", "600"],
});

const body = IBM_Plex_Sans({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-landing-body",
  weight: ["400", "500", "600", "700"],
});

/**
 * Landing page.
 *
 * A restrained SaaS product page: sticky header, hero with a
 * CSS-built app-window mock of the review screen, then formats, the run
 * steps, guardrails, and a closing call to action. Copy states only what
 * the build does today — DOCX, PDF and LaTeX output — including the PDF
 * caveat that output is rebuilt from extracted text.
 */
export function LandingPage() {
  return (
    <main className={`${styles.page} ${display.variable} ${body.variable}`}>
      <header className={styles.header}>
        <div className={styles.container}>
          <div className={styles.headerInner}>
            <Link href="/" className={styles.brand}>
              <span className={styles.brandName}>Job Hunter</span>
              <span className={styles.brandSub}>Resume Modifier</span>
            </Link>

            <nav className={styles.centerNav} aria-label="Sections">
              <a href="#how" className={styles.navLink}>
                How it works
              </a>
              <a href="#formats" className={styles.navLink}>
                Formats
              </a>
              <a href="#guardrails" className={styles.navLink}>
                Guardrails
              </a>
            </nav>

            <div className={styles.headerActions}>
              <Link href="/sign-in" className={styles.btnGhost}>
                Sign in
              </Link>
              <Link href="/sign-up" className={styles.btnPrimary}>
                Create an account
              </Link>
            </div>
          </div>
        </div>
      </header>

      <div className={styles.container}>
        {/* ── Hero ─────────────────────────────────────────── */}
        <section className={styles.hero}>
          <div className={styles.heroCopy}>
            <h1 className={styles.title}>The resume you wrote, aimed at the job you want.</h1>
            <p className={styles.lede}>
              Upload the file you already use, paste the posting, and get the same document back —
              edited for that role, with every change shown beside your original before you download
              anything.
            </p>
            <div className={styles.heroActions}>
              <Link href="/sign-up" className={`${styles.btnPrimary} ${styles.btnLarge}`}>
                Create an account
              </Link>
              <Link href="/sign-in" className={`${styles.btnSecondary} ${styles.btnLarge}`}>
                Sign in
              </Link>
            </div>
            <p className={styles.trustLine}>
              Works with DOCX, PDF and LaTeX. Your original file is never modified.
            </p>
          </div>

          <div className={styles.heroVisual} aria-hidden="true">
            <div className={styles.appWindow}>
              <div className={styles.windowBar}>
                <span className={styles.dots}>
                  <span className={styles.dot} />
                  <span className={styles.dot} />
                  <span className={styles.dot} />
                </span>
                <span className={styles.windowTitle}>Tailored version</span>
                <span className={styles.windowFile}>senior-backend.docx</span>
              </div>

              <div className={styles.windowBody}>
                <div className={styles.doc}>
                  <p className={styles.docName}>Jordan Meyer</p>
                  <p className={styles.docRole}>Senior backend engineer</p>
                  <p className={styles.docHeading}>Experience</p>
                  <p className={styles.docLine}>
                    <del>Reduced latency</del> <ins>Cut p99 latency by 40% across 3 services</ins>,
                    keeping the payments path under 120&nbsp;ms.
                  </p>
                  <p className={styles.docLine}>
                    Led the migration to event-driven billing; owned the rollout to 40k accounts.
                  </p>
                  <p className={styles.docLine}>
                    <span className={styles.docBar} />
                  </p>
                  <p className={styles.docLine}>
                    <span className={styles.docBar} />
                  </p>
                  <p className={styles.docHeading}>Skills</p>
                  <p className={styles.docLine}>Go, PostgreSQL, Kafka, Redis, gRPC</p>
                </div>

                <div className={styles.rail}>
                  <span className={styles.chip}>Accepted changes</span>
                  <div className={styles.coverage}>
                    <div className={styles.coverageLabel}>
                      <span>Posting coverage</span>
                      <span className={styles.coverageValue}>82%</span>
                    </div>
                    <div className={styles.coverageTrack}>
                      <span className={styles.coverageFill} />
                    </div>
                  </div>
                  <p className={styles.gapNote}>
                    <strong>Gap flagged:</strong> Kubernetes is in the posting but not in your
                    resume — reported, not added.
                  </p>
                  <div className={styles.railRows}>
                    <div className={styles.railRow}>
                      <span>Lines edited</span>
                      <span className={styles.railRowValue}>12</span>
                    </div>
                    <div className={styles.railRow}>
                      <span>Locked</span>
                      <span className={styles.railRowValue}>Name · Email · Phone</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ── Formats ──────────────────────────────────────── */}
        <section id="formats" className={styles.section} aria-labelledby="formats-title">
          <div className={styles.sectionHead}>
            <h2 id="formats-title" className={styles.sectionTitle}>
              Your file, your format
            </h2>
            <p className={styles.sectionIntro}>
              Small edits, made in the file you already have — and honest about what changes when
              your format cannot be edited in place.
            </p>
          </div>

          <div className={styles.cardGrid3}>
            <article className={styles.card}>
              <span className={styles.iconChip}>
                <FileText size={20} strokeWidth={1.75} aria-hidden="true" />
              </span>
              <h3 className={styles.cardTitle}>DOCX</h3>
              <p className={styles.cardBody}>
                Edited in place — styles, numbering and layout preserved.
              </p>
            </article>
            <article className={styles.card}>
              <span className={styles.iconChip}>
                <FileType2 size={20} strokeWidth={1.75} aria-hidden="true" />
              </span>
              <h3 className={styles.cardTitle}>PDF</h3>
              <p className={styles.cardBody}>
                Rebuilt from the extracted text; spacing may shift slightly, and we say so.
              </p>
            </article>
            <article className={styles.card}>
              <span className={styles.iconChip}>
                <FileCode2 size={20} strokeWidth={1.75} aria-hidden="true" />
              </span>
              <h3 className={styles.cardTitle}>LaTeX</h3>
              <p className={styles.cardBody}>
                Preamble and macros preserved byte-for-byte; you compile the source.
              </p>
            </article>
          </div>
        </section>

        {/* ── How it works ─────────────────────────────────── */}
        <section id="how" className={styles.section} aria-labelledby="how-title">
          <div className={styles.sectionHead}>
            <h2 id="how-title" className={styles.sectionTitle}>
              How a run works
            </h2>
            <p className={styles.sectionIntro}>
              One posting at a time. Nothing is downloaded until you have reviewed every changed
              line.
            </p>
          </div>

          <ol className={styles.cardGrid3}>
            <li className={styles.card}>
              <span className={styles.stepNumber} aria-hidden="true">
                1
              </span>
              <h3 className={styles.cardTitle}>Upload your resume</h3>
              <p className={styles.cardBody}>
                DOCX, PDF or LaTeX, up to 10 MB. The upload is stored unchanged and stays
                downloadable, so the original is always one click away.
              </p>
            </li>
            <li className={styles.card}>
              <span className={styles.stepNumber} aria-hidden="true">
                2
              </span>
              <h3 className={styles.cardTitle}>Paste the posting</h3>
              <p className={styles.cardBody}>
                The posting is reduced to must-have and nice-to-have requirements, which is what the
                rewrite is aimed at — not generic “professional” language.
              </p>
            </li>
            <li className={styles.card}>
              <span className={styles.stepNumber} aria-hidden="true">
                3
              </span>
              <h3 className={styles.cardTitle}>Review and download</h3>
              <p className={styles.cardBody}>
                Every changed line is shown beside your original in the same format. Accept what you
                agree with, then download the tailored version.
              </p>
            </li>
          </ol>
        </section>

        {/* ── Guardrails ───────────────────────────────────── */}
        <section id="guardrails" className={styles.section} aria-labelledby="guardrails-title">
          <div className={styles.sectionHead}>
            <h2 id="guardrails-title" className={styles.sectionTitle}>
              Checked before it reaches you
            </h2>
            <p className={styles.sectionIntro}>
              If the posting asks for something your resume cannot support, the resume does not gain
              it.
            </p>
          </div>

          <div className={styles.cardGrid2}>
            <article className={styles.card}>
              <span className={styles.iconChip}>
                <ShieldCheck size={20} strokeWidth={1.75} aria-hidden="true" />
              </span>
              <h3 className={styles.cardTitle}>No invented facts</h3>
              <p className={styles.cardBody}>
                A validator rejects new employers, titles, dates, metrics or skills — anything that
                is not already in your resume.
              </p>
            </article>
            <article className={styles.card}>
              <span className={styles.iconChip}>
                <FileCheck2 size={20} strokeWidth={1.75} aria-hidden="true" />
              </span>
              <h3 className={styles.cardTitle}>Fidelity round-trip</h3>
              <p className={styles.cardBody}>
                The output is re-parsed and compared with your original before it can reach a
                download. If structure or a locked line moved, the file is refused.
              </p>
            </article>
            <article className={styles.card}>
              <span className={styles.iconChip}>
                <Lock size={20} strokeWidth={1.75} aria-hidden="true" />
              </span>
              <h3 className={styles.cardTitle}>Originals stay untouched</h3>
              <p className={styles.cardBody}>
                Originals are immutable and account-scoped. Tailoring always produces a new version;
                it never overwrites the file you uploaded.
              </p>
            </article>
            <article className={styles.card}>
              <span className={styles.iconChip}>
                <MessageSquare size={20} strokeWidth={1.75} aria-hidden="true" />
              </span>
              <h3 className={styles.cardTitle}>Discuss the changes</h3>
              <p className={styles.cardBody}>
                Every resume has a grounded chat on its changes. Applying a suggestion creates a new
                version, so the trail stays reviewable.
              </p>
            </article>
          </div>
        </section>

        {/* ── Final CTA ────────────────────────────────────── */}
        <section className={styles.ctaBand} aria-labelledby="cta-title">
          <h2 id="cta-title" className={styles.ctaTitle}>
            Aim your resume at the job you want.
          </h2>
          <p className={styles.ctaCopy}>
            Upload the resume you already use, paste a posting, and review every change before you
            download.
          </p>
          <Link href="/sign-up" className={`${styles.btnPrimaryOnDark} ${styles.btnLarge}`}>
            Create an account
          </Link>
        </section>

        {/* ── Footer ───────────────────────────────────────── */}
        <footer className={styles.footer}>
          <div className={styles.footerBrand}>
            <span className={styles.brandName}>Job Hunter</span>
            <span className={styles.footerNote}>Job Hunter — Resume Modifier</span>
          </div>
          <nav className={styles.footerNav} aria-label="Account">
            <Link href="/sign-in" className={styles.footerLink}>
              Sign in
            </Link>
            <Link href="/sign-up" className={styles.footerLink}>
              Create account
            </Link>
          </nav>
        </footer>
      </div>
    </main>
  );
}
