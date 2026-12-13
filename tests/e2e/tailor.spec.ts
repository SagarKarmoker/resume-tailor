import { expect, test, type Page } from "@playwright/test";

import { buildResumeDocx } from "../fixtures/docx";

/**
 * TC-E2E-01 (US-74/M-1): sign up → upload DOCX → paste JD → run → version/download visible.
 *
 * Run with: `LLM_PROVIDER=fake pnpm test:e2e tests/e2e/tailor.spec.ts`
 *
 * Env note: .env.local sets LLM_PROVIDER=openai-compatible, but Next.js (like dotenv) does
 * NOT override variables already present in the process environment, so the shell value
 * `LLM_PROVIDER=fake` wins for the Playwright webServer (`pnpm dev` inherits the shell env).
 * playwright.config.ts sets `reuseExistingServer: !CI`, so a dev server already listening on
 * :3000 without the fake provider will be reused and this journey would call a real model —
 * stop any stale server first (or run in CI, where a fresh server is started).
 *
 * The default FakeLlmGateway responder (src/adapters/llm/fake.ts) is scripted per-role, so
 * this journey runs fully offline against the fake provider.
 *
 * Selectors mirror src/components/resumes/upload-form.tsx (label "Resume file", button
 * "Upload resume") and tailor-form.tsx (labels "Role title (optional)"/"Job description",
 * placeholder "Paste the posting you are targeting…", button "Tailor this resume", result
 * card "Accepted changes" with a "Download …" link). The resume library page has no link to
 * the detail page, so the resume id is captured from the upload POST response.
 */

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const PASSWORD = "e2e-password-12345";

const JOB_DESCRIPTION = [
  "Senior Backend Engineer — TypeScript platform role.",
  "We are hiring a backend engineer to build and operate TypeScript services on Node.js",
  "backed by MongoDB. You will reduce latency across production services, lead migrations",
  "end to end, and mentor engineers. Experience with billing systems and distributed",
  "services is highly valued, as is a track record of measurable impact.",
  "BSc in Computer Science or equivalent experience required.",
].join(" ");

// Dev-server first-compile + hydration can exceed Playwright's 30s default test timeout.
test.setTimeout(180_000);

/** Wait for hydration before submitting a client form (see auth.spec.ts for the rationale). */
async function openHydrated(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.waitForLoadState("networkidle");
}

async function signUp(page: Page): Promise<void> {
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  await openHydrated(page, "/sign-up");
  await page.getByLabel("Name").fill("E2E User");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/resumes$/);
}

async function uploadFixture(page: Page): Promise<string> {
  const bytes = await buildResumeDocx();
  const filename = `e2e-resume-${Date.now()}.docx`;
  const label = filename.replace(/\.docx$/, "");

  const uploadResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname === "/api/resumes",
  );

  await page.getByLabel("Resume file").setInputFiles({
    name: filename,
    mimeType: DOCX_MIME,
    buffer: Buffer.from(bytes),
  });
  await page.getByRole("button", { name: "Upload resume" }).click();

  const response = await uploadResponse;
  expect(response.ok(), await response.text()).toBe(true);
  const payload = (await response.json()) as {
    resume?: { id?: string };
    data?: { resume?: { id?: string } };
    id?: string;
  };
  const resumeId = payload.resume?.id ?? payload.data?.resume?.id ?? payload.id;
  expect(resumeId, "upload response must carry the resume id").toBeTruthy();

  // Library entry appears once the upload round-trip (router.refresh) lands.
  await expect(page.getByText(label)).toBeVisible({ timeout: 30_000 });
  return resumeId as string;
}

test("upload DOCX, tailor to a JD, and see the resulting version download", async ({ page }) => {
  await signUp(page);
  const resumeId = await uploadFixture(page);

  // The library has no detail link; navigate by the id captured from the upload response.
  await openHydrated(page, `/resumes/${resumeId}`);
  await expect(page.getByRole("heading", { name: "Tailor to a job" })).toBeVisible();

  await page.getByLabel("Role title (optional)").fill("Senior Backend Engineer");
  await page.getByRole("textbox", { name: "Job description" }).fill(JOB_DESCRIPTION);
  await page.getByRole("button", { name: "Tailor this resume" }).click();

  // Result card rendered by TailorForm on the SSE `done` frame.
  await expect(page.getByText("Accepted changes")).toBeVisible({ timeout: 90_000 });
  const download = page.locator('a[href^="/api/versions/"]', { hasText: /^Download / }).first();
  await expect(download).toBeVisible();
  await expect(download).toHaveAttribute("href", /\/api\/versions\//);

  // The versions section on the detail page lists the new version with its own download.
  await expect(page.getByText(/Versions \(1\)/)).toBeVisible({ timeout: 30_000 });
});
