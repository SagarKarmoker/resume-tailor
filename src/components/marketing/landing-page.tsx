import Link from "next/link";
import { IBM_Plex_Sans, Newsreader } from "next/font/google";

import styles from "@/components/marketing/landing.module.css";

const display = Newsreader({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-landing-display",
});

const body = IBM_Plex_Sans({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-landing-body",
});

/**
 * Landing page (US-14).
 *
 * The page is built around the artifact the product actually produces: one resume line edited
 * for a posting, shown with editorial marks and a margin note explaining the edit. Everything
 * else stays quiet — hairline rules, a single accent for actions, no cards or decoration.
 * Copy states what the build does today (DOCX and LaTeX export) instead of promising the roadmap.
 */
export function LandingPage() {
  return (
    <main className={`${styles.page} ${display.variable} ${body.variable}`}>
      <div className={styles.shell}>
        <header className={styles.masthead}>
          <Link href="/" className={styles.wordmark}>
            Resume Modifier
          </Link>
          <nav className={styles.nav} aria-label="Account">
            <Link href="/sign-in" className={styles.navLink}>
              Sign in
            </Link>
            <Link href="/sign-up" className={styles.cta}>
              Create an account
            </Link>
          </nav>
        </header>

        <section className={styles.hero}>
          <div className={styles.heroCopy}>
            <h1 className={styles.title}>The resume you wrote, aimed at the job you want.</h1>
            <p className={styles.lede}>
              Upload the file you already use, paste the posting, and get the same document back —
              edited for that role, with every changed line shown beside your original before you
              download anything.
            </p>
            <div className={styles.actions}>
              <Link href="/sign-up" className={`${styles.cta} ${styles.ctaLarge}`}>
                Create an account
              </Link>
              <p className={styles.actionsNote}>
                DOCX and LaTeX export work today. Your original file is never modified.
              </p>
            </div>
          </div>

          <figure className={styles.specimen}>
            <div className={styles.specimenHead}>
              <span className={styles.specimenFile}>senior-backend.docx</span>
              <span>2 pages, same layout</span>
            </div>
            <div className={styles.specimenRows}>
              <div className={styles.specimenRow}>
                <p className={styles.specimenLine}>
                  <del>Reduced latency by 40%</del>{" "}
                  <ins>Cut end-to-end latency by 40% across 3 services</ins>, keeping the payments
                  path under 120 ms.
                </p>
                <p className={styles.marginNote}>
                  40% was already in your resume. Only the wording moved.
                </p>
              </div>
              <div className={styles.specimenRow}>
                <p className={styles.specimenLine}>jane.doe@example.com, +1 555 010 2030</p>
                <p className={styles.marginNote}>
                  Name, email and phone are locked. Nothing can edit them.
                </p>
              </div>
              <div className={styles.specimenRow}>
                <p className={styles.specimenLine}>
                  The posting asks for <span className={styles.wanted}>Kubernetes</span>.
                </p>
                <p className={`${styles.marginNote} ${styles.marginNoteCut}`}>
                  It is not in your resume, so it is not added. The run reports the gap instead of
                  writing a line you cannot defend in the interview.
                </p>
              </div>
            </div>
            <figcaption className={styles.specimenHead}>
              Editing marks: underlined text was added, struck text was removed.
            </figcaption>
          </figure>
        </section>

        <section className={styles.section} aria-labelledby="how-a-run-works">
          <h2 id="how-a-run-works" className={styles.sectionTitle}>
            How a run works
          </h2>
          <div className={styles.sectionBody}>
            <ol className={styles.steps}>
              <li className={styles.step}>
                <span className={styles.stepNumber} aria-hidden>
                  01
                </span>
                <div>
                  <p className={styles.stepTitle}>Upload the file you already use</p>
                  <p className={styles.stepBody}>
                    DOCX, PDF or LaTeX, up to 10 MB. The upload is stored unchanged and stays
                    downloadable, so the original is always one click away.
                  </p>
                </div>
              </li>
              <li className={styles.step}>
                <span className={styles.stepNumber} aria-hidden>
                  02
                </span>
                <div>
                  <p className={styles.stepTitle}>Paste the posting</p>
                  <p className={styles.stepBody}>
                    The posting is reduced to must-have and nice-to-have requirements, which is what
                    the rewrite is aimed at — not generic “professional” language.
                  </p>
                </div>
              </li>
              <li className={styles.step}>
                <span className={styles.stepNumber} aria-hidden>
                  03
                </span>
                <div>
                  <p className={styles.stepTitle}>Review every changed line</p>
                  <p className={styles.stepBody}>
                    The result is re-opened and compared with your original in the same format. If
                    structure or a locked line moved, the file is refused rather than served.
                  </p>
                </div>
              </li>
            </ol>
          </div>
        </section>

        <section className={styles.section} aria-labelledby="what-comes-back">
          <h2 id="what-comes-back" className={styles.sectionTitle}>
            What comes back
          </h2>
          <div className={styles.sectionBody}>
            <div className={styles.tableScroll}>
              <table className={styles.formatTable}>
                <caption className={styles.srOnly}>
                  Output formats and how much of the original file layout survives
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Format</th>
                    <th scope="col">How the output is produced</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="row">DOCX</th>
                    <td>
                      Edited in place at the file level: styles, numbering, headers and page setup
                      are kept, and only the addressed paragraph text is rewritten.
                    </td>
                    <td className={styles.statusLive}>Available</td>
                  </tr>
                  <tr>
                    <th scope="row">LaTeX</th>
                    <td>
                      Source only. The preamble is left byte for byte intact; edits land on the
                      exact lines they belong to.
                    </td>
                    <td className={styles.statusLive}>Available</td>
                  </tr>
                  <tr>
                    <th scope="row">PDF</th>
                    <td>
                      Rebuilt from an editable copy, so spacing and page breaks may shift. The
                      interface says so before you download.
                    </td>
                    <td className={styles.statusNext}>In progress</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section className={styles.section} aria-labelledby="no-invention">
          <h2 id="no-invention" className={styles.sectionTitle}>
            What the model may not do
          </h2>
          <div className={styles.sectionBody}>
            <p className={styles.pull}>
              If the posting asks for something your resume cannot support, the resume does not gain
              it.
            </p>
            <p className={styles.prose}>
              A rewrite is checked against your original before it can reach a file. The check is
              deterministic, not a second opinion from the model.
            </p>
            <ul className={styles.rules}>
              <li className={styles.rule}>No employer, title, date or degree you did not write.</li>
              <li className={styles.rule}>No number that is not already in your resume.</li>
              <li className={styles.rule}>No edits to your name, email, phone or profile links.</li>
              <li className={styles.rule}>
                A rewrite that fails two repair attempts fails the run, and no version is stored.
              </li>
            </ul>
          </div>
        </section>

        <footer className={styles.footer}>
          <p>
            Resume Modifier, a Scope IDE project. Requirements, design decisions and the test plan
            live in the repository next to the code.
          </p>
          <nav className={styles.footerNav} aria-label="Account">
            <Link href="/sign-in">Sign in</Link>
            <Link href="/sign-up">Create an account</Link>
          </nav>
        </footer>
      </div>
    </main>
  );
}
