import { writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { MEASURE_PATH } from "../src/csp.ts";

// The routing check, live: the IP an echo service sees and three real wallet requests, directly and
// through Nym. Runs on request, not in CI: NYM_LIVE=light or NYM_LIVE=full. MEASURE_OUT names a
// file for the result. It records only whether the two addresses differed, never the addresses.
const live = process.env.NYM_LIVE;

test("live: through Nym the echo service sees another address, and each request is timed both ways", async ({
  page,
}) => {
  test.skip(!live, "set NYM_LIVE=light or NYM_LIVE=full");
  test.setTimeout(420_000);
  await page.goto(MEASURE_PATH);

  await page.getByRole("button", { name: "Measure directly" }).click();
  await expect(page.getByRole("button", { name: "Measure directly" })).toBeEnabled({ timeout: 60_000 });

  // A Nym exit can fail to answer; the page then sends nothing and offers to reopen. Two tries.
  const measure = page.getByRole("button", { name: "Measure through Nym" });
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (live === "full") await page.getByRole("checkbox", { name: /Constant cover traffic/ }).check();
    await page.getByRole("button", { name: /^Open the tunnel/ }).click();
    await expect(measure.or(page.getByRole("alert"))).toBeVisible({ timeout: 120_000 });
    if (!(await measure.isVisible())) continue;
    await measure.click();
    await expect(measure.or(page.getByRole("alert"))).toBeEnabled({ timeout: 300_000 });
    if (await measure.isVisible()) break;
  }

  const verdict = page.locator(".verdict");
  await expect(verdict).toHaveText("Different: through Nym, the service saw a Nym exit, not you.");
  const rows = await page.locator(".timings tbody tr").evaluateAll((trs) =>
    trs.map((tr) => [...tr.querySelectorAll("th, td")].map((cell) => (cell as HTMLElement).innerText.replace(/\s+/g, " "))),
  );
  for (const [, direct, nym] of rows) {
    expect(direct).toMatch(/^\d[\d.]* (ms|s)$/);
    expect(nym).toMatch(/^\d[\d.]* (ms|s)$/);
  }
  const result = {
    measuredAt: new Date().toISOString(),
    page: MEASURE_PATH,
    tunnel: live,
    addressesDiffered: true,
    roundsEach: 3,
    flows: rows.map(([request, direct, nym, added]) => ({ request, direct, nym, added })),
  };
  console.log(JSON.stringify(result, null, 2));
  if (process.env.MEASURE_OUT) writeFileSync(process.env.MEASURE_OUT, `${JSON.stringify(result, null, 2)}\n`);
});
