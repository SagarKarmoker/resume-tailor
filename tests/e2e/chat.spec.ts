import { expect, test, type Page } from "@playwright/test";

import { buildResumeDocx } from "../fixtures/docx";

/**
 * TC-E2E-02 (US-74, R-70–R-73): sign up → upload DOCX → open the resume → send a chat message
 * in the "Discuss this resume" panel → assistant bubble appears → reload and the exchange is
 * still there (persisted history, not client state).
 *
 * Run with: `LLM_PROVIDER=fake pnpm test:e2e tests/e2e/chat.spec.ts`
 * Env note: same rule as tailor.spec.ts — a shell `LLM_PROVIDER=fake` is not overridden by
 * .env.local values, but a reused dev server (reuseExistingServer outside CI) would keep
 * whatever provider it was started with; stop stale servers on :3000 first.
 *
 * The fake provider's default responder returns "{}" for every completion
 * (src/adapters/llm/fake.ts), and ask-chat persists that trimmed text verbatim, so the
 * assistant bubble with the fake provider is exactly "{}". If the fake responder is later
 * scripted with realistic canned text, update FAKE_ASSISTANT_TEXT below.
 *
 * Selectors mirror src/components/chat/chat-panel.tsx: heading "Discuss this resume",
 * log region aria-label "Chat history", textarea label "Message" (sr-only label,
 * placeholder "Ask about this resume…"), submit button "Send". Bubbles carry an sr-only
 * "You:"/"Assistant:" prefix from the panel markup.
 */

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const PASSWORD = "e2e-password-12345";
const FAKE_ASSISTANT_TEXT = "{}";
const USER_MESSAGE = "What evidence does this resume give for backend work?";

// Dev-server first-compile + hydration can exceed Playwright's 30s default test timeout.
test.setTimeout(180_000);

/** Wait for hydration before submitting a client form (see auth.spec.ts for the rationale). */
async function openHydrated(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.waitForLoadState("networkidle");
}

async function signUpAndUpload(page: Page): Promise<string> {
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  await openHydrated(page, "/sign-up");
  await page.getByLabel("Name").fill("E2E User");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/resumes$/);

  const bytes = await buildResumeDocx();
  const filename = `e2e-chat-resume-${Date.now()}.docx`;

  // The library has no detail link, so capture the id from the upload POST response.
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
  return resumeId as string;
}

test("chat answer appears in the panel and persists after reload", async ({ page }) => {
  const resumeId = await signUpAndUpload(page);

  await openHydrated(page, `/resumes/${resumeId}`);
  await expect(page.getByRole("heading", { name: "Discuss this resume" })).toBeVisible();

  const conversation = page.getByRole("log", { name: "Chat history" });
  const input = page.getByLabel("Message");
  await expect(input).toHaveAttribute("placeholder", "Ask about this resume…");

  await input.fill(USER_MESSAGE);
  await page.getByRole("button", { name: "Send", exact: true }).click();

  await expect(conversation.getByText(USER_MESSAGE)).toBeVisible({ timeout: 30_000 });
  await expect(conversation.getByText(FAKE_ASSISTANT_TEXT, { exact: true })).toBeVisible({
    timeout: 30_000,
  });

  // Persistence: a full reload re-loads history from the server (GET chat), not from memory.
  await page.reload();
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await expect(page.getByRole("heading", { name: "Discuss this resume" })).toBeVisible();
  await expect(conversation.getByText(USER_MESSAGE)).toBeVisible({ timeout: 30_000 });
  await expect(conversation.getByText(FAKE_ASSISTANT_TEXT, { exact: true })).toBeVisible({
    timeout: 30_000,
  });
});
