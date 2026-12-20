import { expect, test, type Page } from "@playwright/test";
import { CSP } from "../src/csp.ts";

// Runs against the production build (vite preview) or a deployed origin (CUTOUT_URL), always
// with the policy enforced. Chrome hides Web Worker violations from report-only mode, so this
// suite never relies on report-only.

type Violation = { directive: string; blockedURI: string };

async function collectViolations(page: Page): Promise<() => Promise<Violation[]>> {
  await page.addInitScript(() => {
    const store: Violation[] = [];
    (globalThis as unknown as { __violations: Violation[] }).__violations = store;
    document.addEventListener("securitypolicyviolation", (event) => {
      store.push({ directive: event.effectiveDirective, blockedURI: event.blockedURI });
    });
  });
  return () =>
    page.evaluate(() => (globalThis as unknown as { __violations: Violation[] }).__violations);
}

test("the served page carries the enforced policy, exactly", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  const headers = response?.headers() ?? {};
  expect(headers["content-security-policy"]).toBe(CSP);
  expect(headers["content-security-policy-report-only"]).toBeUndefined();
});

test("the policy never allows inline or eval", () => {
  expect(CSP).not.toContain("'unsafe-inline'");
  expect(CSP).not.toContain("'unsafe-eval'");
  expect(CSP).toContain("default-src 'none'");
});

test("the app loads under the policy with no violations", async ({ page }) => {
  const violations = await collectViolations(page);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "No server sees both your IP and your withdrawal.",
  );
  // React mounted, so the bundled module script ran under script-src 'self'.
  await expect(page.getByText(/Built from commit/)).toBeVisible();
  expect(await violations()).toEqual([]);
  expect(errors).toEqual([]);
});

test("a direct request to an outside host is blocked and never leaves the page", async ({ page }) => {
  const violations = await collectViolations(page);
  const outside = "https://bsc-rpc.publicnode.com/";
  const leaked: string[] = [];
  page.on("request", (request) => {
    if (request.url().startsWith(outside)) leaked.push(request.url());
  });
  await page.goto("/");
  const outcome = await page.evaluate(async (url) => {
    try {
      await fetch(url, { method: "POST", body: "{}" });
      return "sent";
    } catch {
      return "blocked";
    }
  }, outside);
  expect(outcome).toBe("blocked");
  expect(leaked).toEqual([]);
  expect(await violations()).toContainEqual({ directive: "connect-src", blockedURI: outside });
});
