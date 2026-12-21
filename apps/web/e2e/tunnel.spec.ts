import { expect, test, type Page } from "@playwright/test";
import { GATEWAYS, NYM_DIRECTORY } from "../src/net/gateways.ts";

function outsideHosts(page: Page): Set<string> {
  const hosts = new Set<string>();
  const own = new URL(test.info().project.use.baseURL ?? "").hostname;
  page.context().on("request", (request) => {
    const url = new URL(request.url());
    if (/^(https?|wss?):$/.test(url.protocol) && url.hostname !== own) hosts.add(url.hostname);
  });
  return hosts;
}

test("no request leaves the page until the tunnel is opened", async ({ page }) => {
  const hosts = outsideHosts(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Tunnel closed." })).toBeVisible();
  await page.waitForTimeout(1_000);
  expect([...hosts]).toEqual([]);
});

test("when Nym cannot be reached, it says nothing is sent and offers a way back", async ({ page }) => {
  // Intercepting requests turns the browser cache off, so every gateway try downloads the client.
  test.setTimeout(120_000);
  const hosts = outsideHosts(page);
  await page.context().route(`${NYM_DIRECTORY}/**`, (route) => route.abort());
  await page.goto("/");
  await page.getByRole("button", { name: "Open the tunnel" }).click();
  await expect(page.getByRole("heading", { name: "Nothing is sent." })).toBeVisible({ timeout: 110_000 });
  await expect(page.getByRole("button", { name: "Open it again" })).toBeEnabled();
  expect([...hosts].filter((host) => host !== new URL(NYM_DIRECTORY).hostname)).toEqual([]);
});

test("on a phone, the button to open the tunnel is fully on the first screen", async ({ page }) => {
  // Chrome on Android with its address bar and navigation bar showing.
  await page.setViewportSize({ width: 360, height: 620 });
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  await expect(page.getByRole("button", { name: "Open the tunnel" })).toBeInViewport({ ratio: 1 });
});

test("when the app's script does not load, the page says so and offers a reload", async ({ page }) => {
  await page.route("**/assets/*.js", (route) => route.abort());
  await page.goto("/");
  await expect(page.getByRole("link", { name: "reload the page" })).toBeVisible();
  await page.unroute("**/assets/*.js");
  await page.getByRole("link", { name: "reload the page" }).click();
  await expect(page.getByRole("button", { name: "Open the tunnel" })).toBeVisible();
  await expect(page.getByText("Loading the app")).toHaveCount(0);
});

test("the scene says it is a replay, fits a small phone, and can be paused", async ({ page }) => {
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 700 });
    await page.goto("/");
    await expect(page.getByText(/^Replay at 4× speed: a real withdrawal on Sepolia/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  const canvas = page.locator(".stage canvas");
  await canvas.scrollIntoViewIfNeeded();
  const pixels = () => canvas.evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  const moving = await pixels();
  await page.waitForTimeout(400);
  expect(await pixels()).not.toBe(moving);
  await page.getByRole("button", { name: "Pause" }).click();
  await page.waitForTimeout(100);
  const still = await pixels();
  await page.waitForTimeout(400);
  expect(await pixels()).toBe(still);
});

test("the scene redraws to fit when the window widens, so light stays on the markers beside the labels", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.waitForTimeout(500);
  // The canvas spans the window while the labels' box is capped: a wider window resizes only the canvas.
  await page.setViewportSize({ width: 1440, height: 900 });
  const canvas = page.locator(".stage canvas");
  await expect
    .poll(() =>
      canvas.evaluate((c) => {
        const scale = Math.min(devicePixelRatio || 1, 2);
        return (c as HTMLCanvasElement).width - Math.round(c.getBoundingClientRect().width * scale);
      }),
    )
    .toBe(0);
});

test("the scene holds still for people who ask for less motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  const pixels = () =>
    page.locator(".stage canvas").evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  const first = await pixels();
  await page.waitForTimeout(400);
  expect(await pixels()).toBe(first);
});

// Uses the real Nym network, so it runs on request, not in CI: NYM_LIVE=light or NYM_LIVE=full.
const live = process.env.NYM_LIVE;
test("live: opens, reads BNB Chain through Nym, closes, and opens again", async ({ page }) => {
  test.skip(!live, "set NYM_LIVE=light or NYM_LIVE=full");
  test.setTimeout(330_000);
  const hosts = outsideHosts(page);
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  await page.goto("/");
  if (live === "full") await page.getByRole("checkbox", { name: /Constant cover traffic/ }).check();
  const facts = page.locator(".tunnel .facts");
  for (const action of ["Open the tunnel", "Open the tunnel"]) {
    await page.getByRole("button", { name: action }).click();
    await expect(page.getByRole("heading", { name: "Tunnel open." })).toBeVisible({ timeout: 75_000 });
    await expect(facts).toContainText(/[\d,]{9,} at \d\d:\d\d:\d\d\sUTC/, { timeout: 60_000 });
    const answered = page.locator(".report").getByRole("row", { name: /bsc-rpc\.publicnode\.com.*Nym mixnet.*Answered 200/ });
    await expect(answered.first()).toBeVisible();
    console.log("report:", (await page.locator(".report").innerText()).replace(/\n+/g, " | "));
    console.log((await facts.innerText()).replace(/\n+/g, " | "));
    const stored = await page.evaluate(async () => (await indexedDB.databases()).map((db) => db.name));
    console.log("stored by the client:", stored.join(", "));
    await page.getByRole("button", { name: "Close the tunnel" }).click();
    await expect(page.getByRole("heading", { name: "Tunnel closed." })).toBeVisible();
  }
  // The pool's history (about 1 MB) comes through Nym once, then from this browser.
  const checked = page.getByRole("heading", { name: "Pool checked." });
  const downloads = page.locator(".report").getByRole("row", { name: /api-v2\.0xbow\.io/ });
  for (const visit of ["first", "second"]) {
    await page.reload();
    if (live === "full") await page.getByRole("checkbox", { name: /Constant cover traffic/ }).check();
    await page.getByRole("button", { name: "Open the tunnel" }).click();
    await expect(checked).toBeVisible({ timeout: visit === "first" ? 200_000 : 90_000 });
    console.log(visit, "pool:", (await page.locator(".panel[data-phase=ready]").innerText()).replace(/\n+/g, " | "));
    expect(await downloads.count()).toBe(visit === "first" ? 1 : 0);
  }
  const allowed = [new URL(NYM_DIRECTORY).hostname, ...GATEWAYS.map(({ host }) => host)];
  console.log("hosts contacted directly:", [...hosts].join(", "));
  expect([...hosts].filter((host) => !allowed.includes(host))).toEqual([]);
  expect(consoleErrors).toEqual([]);
});
