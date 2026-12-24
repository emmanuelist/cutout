import { expect, test } from "@playwright/test";
import type { SdkTest } from "./sdk/page";

// The vendored SDK in a production browser bundle, under the enforced policy.
test.use({ baseURL: "http://localhost:4174" });
test.skip(!!process.env.CUTOUT_URL, "the SDK test page is never deployed");

type Page = { sdkTest: SdkTest; violations: string[] };

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const store: string[] = [];
    (globalThis as unknown as Page).violations = store;
    document.addEventListener("securitypolicyviolation", (event) => {
      store.push(`${event.effectiveDirective} ${event.blockedURI}`);
    });
  });
});

test("creates a BNB Chain session, and no request leaves without a tunnel", async ({ page }) => {
  const outside: string[] = [];
  page.on("request", (request) => {
    if (/^(https?|wss?):/.test(request.url()) && new URL(request.url()).hostname !== "localhost") {
      outside.push(request.url());
    }
  });
  await page.goto("/");
  const result = await page.evaluate(() => (globalThis as unknown as Page).sdkTest.createSession());
  console.log(`session created in ${String(result.ms)} ms`);
  expect(result.notes).toBe(0);
  // The session tried to read the chain; the routed fetch refused and recorded each try.
  expect(result.outcomes.length).toBeGreaterThan(0);
  expect(new Set(result.outcomes)).toEqual(new Set(["not-sent"]));
  expect(outside).toEqual([]);
  expect(await page.evaluate(() => (globalThis as unknown as Page).violations)).toEqual([]);
});

test("proves a deposit with the real circuit, and the proof verifies", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/");
  const result = await page.evaluate(() => (globalThis as unknown as Page).sdkTest.proveDeposit());
  console.log(`deposit proof in ${String(result.ms)} ms`);
  expect(result).toMatchObject({ verified: true, tamperedVerified: false, commitsToNote: true });
  expect(await page.evaluate(() => (globalThis as unknown as Page).violations)).toEqual([]);
});

test("proves that a deposit can go back to its owner, and to nobody else, without approval", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/");
  const { ms, ...result } = await page.evaluate(() => (globalThis as unknown as Page).sdkTest.proveTakeBack());
  console.log(`take-back proof in ${String(ms)} ms`);
  expect(result).toEqual({ verified: true, paysOwner: true, forThisDeposit: true, verifiedForAnother: false });
  expect(await page.evaluate(() => (globalThis as unknown as Page).violations)).toEqual([]);
});

test("proves a private withdrawal that pays only the chosen address and names nothing of the deposit", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  const { ms, readyMs, ...result } = await page.evaluate(() => (globalThis as unknown as Page).sdkTest.proveWithdrawal());
  console.log(`withdrawal proof in ${String(ms)} ms, ${String(readyMs)} ms with the files`);
  expect(result).toEqual({
    verified: true,
    paysOut: true,
    boundToRecipient: true,
    verifiedForAnother: false,
    leftover: true,
    nullifierIsFirst: true,
    namesTheDeposit: false,
  });
  expect(await page.evaluate(() => (globalThis as unknown as Page).violations)).toEqual([]);
});

test("proves a payment to a link: only the fee is public, and only the link's maker can open it", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  const { ms, ...result } = await page.evaluate(() => (globalThis as unknown as Page).sdkTest.provePayment());
  console.log(`payment proof in ${String(ms)} ms with the files`);
  expect(result).toEqual({
    verified: true,
    onlyTheFeeLeaves: true,
    changeIsRight: true,
    bothNotesProved: true,
    payeeCanOpenIt: true,
    amountOrPeopleInPublic: false,
  });
  expect(await page.evaluate(() => (globalThis as unknown as Page).violations)).toEqual([]);
});
