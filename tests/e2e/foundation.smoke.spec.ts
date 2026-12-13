import { expect, test } from "@playwright/test";

/**
 * Smoke suite: the two things that must work on every deploy before sprint 2 adds uploads.
 * Kept deliberately small so it can gate the pipeline (docs/03-process/branching-ci-cd.md).
 */
test("landing page renders the product promise", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: /keep your resume/i })).toBeVisible();
  await expect(page.getByText(/what the product promises/i)).toBeVisible();
});

test("health endpoint reports readiness without leaking configuration", async ({ request }) => {
  const response = await request.get("/api/health");
  const body = (await response.json()) as {
    status?: string;
    checks?: Record<string, string>;
  };

  expect([200, 503]).toContain(response.status);
  expect(body.checks).toBeDefined();
  // No connection strings, secrets or provider details may appear in a health payload.
  expect(JSON.stringify(body)).not.toMatch(/mongodb:|redis:|secret|password/i);
});
