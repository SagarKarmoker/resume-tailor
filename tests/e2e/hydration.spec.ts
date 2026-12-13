import { expect, test } from "@playwright/test";

test.setTimeout(120_000);

test("no hydration errors on public and authed pages", async ({ page }) => {
  const hydrationErrors: string[] = [];
  page.on("console", (msg) => {
    const text = msg.text();
    if (msg.type() === "error" && /hydrat|did not match|server rendered/i.test(text)) {
      hydrationErrors.push(text.slice(0, 300));
    }
  });
  page.on("pageerror", (err) => {
    if (/hydrat|did not match/i.test(err.message)) hydrationErrors.push(err.message.slice(0, 300));
  });

  for (const url of ["/", "/sign-in", "/sign-up"]) {
    await page.goto(url);
    await page.waitForLoadState("networkidle");
  }

  const email = `hydra-${Date.now()}@example.com`;
  await page.goto("/sign-up");
  await page.getByLabel("Name").fill("Hydration Probe");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("hydration-probe-12345");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/resumes$/);
  await page.waitForLoadState("networkidle");

  for (const url of ["/resumes", "/chat", "/settings", "/settings/sessions"]) {
    await page.goto(url);
    await page.waitForLoadState("networkidle");
  }

  expect(hydrationErrors).toEqual([]);
});
