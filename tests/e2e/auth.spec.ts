import { expect, test, type Page } from "@playwright/test";

/**
 * TC-E2E-AUTH (US-74, R-01/R-02/R-09): sign up → redirected to the library → sign out →
 * sign in again with the same credentials. Each run uses a fresh unique email via Date.now()
 * so the spec is independent and re-runnable against a long-lived database.
 *
 * Run with: `pnpm test:e2e -- tests/e2e/auth.spec.ts` (no LLM env needed for this journey).
 * Selectors mirror src/components/auth/auth-form.tsx (labels Name/Email/Password, buttons
 * "Create account"/"Sign in") and src/components/auth/sign-out-button.tsx ("Sign out").
 */

const PASSWORD = "e2e-password-12345";

// Dev-server first-compile + hydration can exceed Playwright's 30s default test timeout.
test.setTimeout(120_000);

/**
 * Wait for hydration before submitting a client form: clicking submit before React attaches
 * onSubmit falls back to a native GET submission (observed: /sign-up?name=…&password=…).
 * Network idle is the pragmatic hydration signal available in the dev server.
 */
async function openHydrated(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.waitForLoadState("networkidle");
}

test("sign-up redirects to /resumes, sign-out returns to landing, sign-in restores access", async ({
  page,
}) => {
  const email = `e2e-${Date.now()}@example.com`;

  // Sign up with a fresh account.
  await openHydrated(page, "/sign-up");
  await page.getByLabel("Name").fill("E2E User");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page).toHaveURL(/\/resumes$/);
  await expect(page.getByRole("heading", { name: "Resumes", exact: true })).toBeVisible();
  await expect(page.getByText("Add a resume")).toBeVisible();

  // Sign out from the app sidebar; landing page is the destination.
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/$/);
  // Signed-out landing chrome offers sign-in again (header and footer both link there).
  await expect(page.getByRole("link", { name: "Sign in" }).first()).toBeVisible();

  // The library is now behind authentication again.
  await openHydrated(page, "/resumes");
  await expect(page).toHaveURL(/\/sign-in/);
  await page.waitForLoadState("networkidle");

  // Sign in again with the same credentials.
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page).toHaveURL(/\/resumes$/);
  await expect(page.getByRole("heading", { name: "Resumes", exact: true })).toBeVisible();
});
