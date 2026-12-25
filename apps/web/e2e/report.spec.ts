import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { chromium, expect, test, type Locator, type Page } from "@playwright/test";
import { MEASURE_ORIGINS, MEASURE_PATH } from "../src/csp.ts";
import { createWallet, helpers } from "./wallet.ts";

// The routing report is the app's own word, so this holds it against Chromium's: the browser's net log
// has every request and name lookup it made, those of the Nym client's worker included. The same log of
// the routing check, which connects directly on purpose, shows that a bypass would be seen in it.
// Runs on request, not in CI, on BNB Chain with an empty wallet, and sends no transaction. REPORT_OUT
// names a file for the result. The logs hold IP addresses: only host names are taken from them, and
// then they are deleted.
const out = process.env.REPORT_OUT;

/** The services a wallet asks, and the echo service: the hosts that must never be reached directly. */
const MUST_NOT_SEE_YOU = MEASURE_ORIGINS.map((origin) => new URL(origin).hostname);

test("live: the browser's own log has the direct connections of the routing report, and nothing else", async () => {
  test.skip(!out, "set REPORT_OUT to a file name");
  test.setTimeout(1_800_000);

  const control = await logged("control", async (page) => {
    await page.goto(MEASURE_PATH);
    const measure = page.getByRole("button", { name: "Measure directly" });
    await measure.click();
    await expect(measure).toBeEnabled({ timeout: 60_000 });
  });
  expect(control.contacted).toEqual(expect.arrayContaining(MUST_NOT_SEE_YOU));

  let report = { walletRequests: [] as string[][], directConnections: [] as string[][], directRequest: "" };
  let commit = "";
  const session = await logged("wallet", async (page) => {
    const { openTunnel, waitFor } = helpers(page);
    await page.goto("/");
    commit = await page.locator("footer code").innerText();
    await createWallet(page);
    await page.getByRole("button", { name: "Make a payment link" }).click();
    await page.getByLabel(/Amount to ask for/).fill("0.02");
    await page.getByRole("button", { name: "Make the link" }).click();
    await openTunnel();
    await waitFor(page.getByText(/^0\sBNB and 0\sUSDT at block [\d,]+/), 5);
    const checked = page.getByRole("heading", { name: "Pool checked." });
    await expect(checked.or(page.getByRole("heading", { name: /^Pool (not read|data refused)\.$/ }))).toBeVisible({ timeout: 600_000 });
    await expect(checked).toBeVisible();
    // Every published note is read, in parts, and searched on this device.
    const nothing = page.getByText(/^Nothing in the pool for this phrase\. Searched up to block [\d,]+/);
    const find = page.getByRole("button", { name: /^(Find money from this phrase|Search again)$/ });
    for (let tries = 1; tries <= 3 && !(await nothing.isVisible()); tries++) {
      await waitFor(find, 5);
      await find.click();
      await expect(nothing.or(page.getByRole("heading", { name: "The search did not finish." })).first()).toBeVisible({ timeout: 600_000 });
    }
    await expect(nothing).toBeVisible();

    const section = page.locator(".report");
    await section.getByRole("button", { name: "Try a direct request" }).click();
    const directRequest = await section.locator(".bypass-result").innerText();
    await section.getByRole("button", { name: /^Show all \d+$/ }).click();
    await expect(section.getByRole("cell", { name: "Waiting" })).toHaveCount(0, { timeout: 100_000 });
    report = { walletRequests: await rows(section.locator(".through")), directConnections: await rows(section.locator(".direct")), directRequest };
  });

  const result = {
    recordedAt: new Date().toISOString(),
    site: test.info().project.use.baseURL,
    commit,
    session: "A new, empty wallet on BNB Chain: opened the tunnel, checked the pool, read its balance, made a payment link and looked for the payment, searched the pool for its money, then tried to skip the tunnel. No transaction.",
    routingReport: {
      walletRequests: report.walletRequests.map(([host, route, status, took, started]) => ({ host, route, status, took, started })),
      directConnections: report.directConnections.map(([host, what, contacted]) => ({ host, what, contacted })),
      tryADirectRequest: report.directRequest,
    },
    chromiumNetLog: { hostsRequestedOrLookedUp: session.contacted, walletServicesNamedAnywhereInIt: session.named },
    control: {
      page: `${MEASURE_PATH}, after "Measure directly": the same kind of log, of a page that does connect directly`,
      hostsRequestedOrLookedUp: control.contacted,
      walletServicesNamedAnywhereInIt: control.named,
    },
  };
  console.log(JSON.stringify(result, null, 2));
  writeFileSync(out ?? "", `${JSON.stringify(result, null, 2)}\n`);

  expect(new Set(report.walletRequests.map(([, route]) => route))).toEqual(new Set(["Nym mixnet"]));
  expect(session.contacted).toEqual(report.directConnections.map(([host = ""]) => host).sort());
  expect(session.named).toEqual([]);
  expect(report.directRequest).toMatch(/^Refused by your browser/);
});

/** Runs a visit in a browser of its own, then says which hosts that browser's net log holds. */
async function logged(name: string, visit: (page: Page) => Promise<void>) {
  const file = test.info().outputPath(`${name}-net-log.json`);
  const browser = await chromium.launch({ args: [`--log-net-log=${file}`] });
  await visit(await browser.newPage({ baseURL: test.info().project.use.baseURL }));
  await browser.close();

  const text = readFileSync(file, "utf8");
  rmSync(file);
  // The first line holds the numbers of the event types, then there is one event a line.
  const types = JSON.parse(/"logEventTypes":(\{[^}]*\})/.exec(text)?.[1] ?? "") as Record<string, number>;
  const contacted = new Set<string>();
  for (const line of text.split("\n")) {
    if (!line.startsWith('{"params"')) continue;
    const { type, params } = JSON.parse(line.slice(0, line.lastIndexOf("}") + 1)) as { type: number; params: { url?: string; host?: string } };
    const asked = type === types.URL_REQUEST_START_JOB ? params.url : type === types.HOST_RESOLVER_MANAGER_REQUEST ? params.host : undefined;
    if (asked) contacted.add(new URL(asked).hostname);
  }
  return { contacted: [...contacted].sort(), named: MUST_NOT_SEE_YOU.filter((host) => text.includes(host)) };
}

const rows = (table: Locator) =>
  table.locator("tbody tr").evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll("th, td")].map((cell) => (cell as HTMLElement).innerText.replace(/\s+/g, " ").trim())));
