import { expect, test, type Page } from "@playwright/test";
import { CSP, MEASURE_CSP, MEASURE_ORIGINS, MEASURE_PATH } from "../src/csp.ts";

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
  await expect(page.getByRole("heading", { name: "Routing report" })).toBeVisible();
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

test("the routing report's own check shows the browser refusing a direct request", async ({ page }) => {
  const leaked: string[] = [];
  page.on("request", (request) => {
    if (request.url().startsWith("https://bsc-rpc.publicnode.com")) leaked.push(request.url());
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Try a direct request" }).click();
  await expect(page.getByText(/^Refused by your browser \(connect-src\)\. Nothing left this page/)).toBeVisible();
  expect(leaked).toEqual([]);
});

test("the routing check carries its own policy, which only adds the four measured hosts", async ({ page }) => {
  const violations = await collectViolations(page);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const response = await page.goto(MEASURE_PATH);
  expect(response?.status()).toBe(200);
  expect(response?.headers()["content-security-policy"]).toBe(MEASURE_CSP);
  for (const origin of MEASURE_ORIGINS) expect(CSP).not.toContain(origin);
  await expect(page.getByRole("button", { name: "Measure directly" })).toBeVisible();
  // Loading it connects to nothing outside: only pressing "Measure directly" does.
  expect(await violations()).toEqual([]);
  expect(errors).toEqual([]);
});

test("the routing check still blocks any host it does not measure", async ({ page }) => {
  const violations = await collectViolations(page);
  await page.goto(MEASURE_PATH);
  const outside = "https://example.com/";
  const outcome = await page.evaluate(async (url) => {
    try {
      await fetch(url);
      return "sent";
    } catch {
      return "blocked";
    }
  }, outside);
  expect(outcome).toBe("blocked");
  expect(await violations()).toContainEqual({ directive: "connect-src", blockedURI: outside });
});

test("without JavaScript the page still states the claim, answers the judging lines and names its build", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("No server sees both your IP and your withdrawal.");
  for (const id of ["how", "proof", "limits"]) await expect(page.locator(`#${id} h2`)).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Compare the source IP seen by an echo service with and without the mixnet." }),
  ).toBeVisible();
  await expect(page.locator("footer code")).toHaveText(/^([0-9a-f]{7}|unknown)$/);
  // Every outbound host, with its route, readable as text.
  const flows = page.locator("table.flows tbody tr");
  await expect(flows).toHaveCount(8);
  await expect(flows.filter({ hasText: "validator.nymtech.net" })).toContainText("Direct");
  await expect(flows.filter({ hasText: "api-v2.0xbow.io" })).toContainText("Nym mixnet");
  await expect(flows.filter({ hasText: "rpc.sepolia.ethpandaops.io" })).toContainText("Nym mixnet");
  // No link into the page points at something only JavaScript creates.
  for (const href of await page.locator('a[href^="#"]').evaluateAll((links) => links.map((a) => a.getAttribute("href"))))
    await expect(page.locator(href ?? "#missing")).toHaveCount(1);
  // The routing check shows its dated recorded run without JavaScript.
  await page.goto("/measure.html");
  await expect(page.getByRole("heading", { name: "A recorded run" })).toBeVisible();
  await expect(page.locator(".recorded tbody tr")).toHaveCount(3);
  await context.close();
});
