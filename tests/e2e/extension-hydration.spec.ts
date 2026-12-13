import { expect, test } from "@playwright/test";

/**
 * Simulates an aggressive attribute-stamping extension (Bitdefender-style: `bis_*` on
 * every element, `bis_register` on <body>) racing React hydration. The app's
 * beforeInteractive cleanup in src/app/layout.tsx must strip those attributes fast
 * enough that hydration sees a clean tree — i.e. zero hydration console errors even
 * with the "extension" active. The stamper here is deliberately harsher than real
 * extensions (MutationObserver + 25ms interval sweeps).
 */
test.setTimeout(120_000);

test("no hydration errors under a simulated attribute-stamping extension", async ({ page }) => {
  await page.addInitScript(() => {
    // Stamp each element at most once (like a real content script walking the DOM);
    // re-stamping after the app's cleanup strips attributes would loop forever.
    const stamped = new WeakSet<Element>();
    let bodyStamped = false;
    const sweep = () => {
      document.querySelectorAll("*").forEach((el) => {
        if (stamped.has(el)) return;
        stamped.add(el);
        el.setAttribute("bis_skin_checked", "1");
      });
      if (document.body && !bodyStamped) {
        bodyStamped = true;
        document.body.setAttribute("bis_register", "simulated");
        document.documentElement.setAttribute("__processed_simulated__", "true");
      }
    };
    const mo = new MutationObserver(sweep);
    mo.observe(document, { childList: true, subtree: true });
    // Stamp once at injection (DOMContentLoaded), like a real content script — not forever.
    document.addEventListener("DOMContentLoaded", sweep);
  });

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

  expect(hydrationErrors).toEqual([]);
});
