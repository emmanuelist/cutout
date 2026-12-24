import { expect, test, type Page } from "@playwright/test";

const PASSWORD = "a password for this test";

/** Everything this page contacts besides its own site. */
function outsideHosts(page: Page): Set<string> {
  const hosts = new Set<string>();
  const own = new URL(test.info().project.use.baseURL ?? "").hostname;
  page.context().on("request", (request) => {
    const url = new URL(request.url());
    if (/^(https?|wss?):$/.test(url.protocol) && url.hostname !== own) hosts.add(url.hostname);
  });
  return hosts;
}

async function shot(page: Page, name: string) {
  const folder = process.env.SHOTS;
  if (!folder) return;
  const was = page.viewportSize();
  for (const [width, height] of [[375, 812], [1440, 900]] as const) {
    await page.setViewportSize({ width, height });
    await page.locator("section.wallet").screenshot({ path: `${folder}/${name}-${String(width)}.png` });
  }
  if (was) await page.setViewportSize(was);
}

async function createWallet(page: Page) {
  await page.getByRole("button", { name: "Create a wallet" }).click();
  await expect(page.getByRole("list", { name: "Recovery phrase" }).getByRole("listitem")).toHaveCount(12, { timeout: 30_000 });
  await page.getByLabel("Choose a password for this device").fill(PASSWORD);
  await page.getByRole("checkbox", { name: /I have written down/ }).check();
  await page.getByRole("button", { name: "Save the wallet" }).click();
  await expect(page.getByRole("button", { name: "Show the recovery phrase" })).toBeVisible({ timeout: 90_000 });
}

test("a link made in one browser asks for the same payment in another, and nothing is sent anywhere", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const hosts = outsideHosts(page);
  await page.goto("/");
  await createWallet(page);
  await page.getByRole("radio", { name: "Sepolia, a test network" }).check();
  await expect(page.locator(".address dt").first()).toHaveText("Your deposit address, on Sepolia");
  await shot(page, "get-paid-empty");
  await page.getByRole("button", { name: "Make a payment link" }).click();
  await page.getByLabel(/Amount to ask for/).fill("0.0003");
  await shot(page, "get-paid-ask");
  await page.getByRole("button", { name: "Make the link" }).click();
  const field = page.getByLabel("Your payment link");
  const link = await field.inputValue();
  const slip = page.getByRole("region", { name: "Payment link" });
  await expect(slip).toContainText(/You asked for\s*0\.0003\stest ETH/);
  const code = await slip.locator(".code").innerText();
  await shot(page, "get-paid-link");
  // Kept sealed: the same link is there after a reload, and nothing readable about it is stored.
  expect(await page.evaluate(() => JSON.stringify(Object.entries(localStorage)))).not.toContain("0.0003");
  await page.reload();
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(field).toHaveValue(link, { timeout: 90_000 });

  const other = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const payer = await other.newPage();
  const errors: string[] = [];
  payer.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const hostsToo = outsideHosts(payer);
  await payer.goto(link);
  const request = payer.getByRole("region", { name: "Payment request" });
  await expect(request).toContainText(/You were asked for\s*0\.0003\stest ETH/);
  await expect(request).toContainText(code);
  // It opens where the request is, not at the top of a page about something else.
  await expect(request.getByRole("heading")).toBeInViewport({ ratio: 1 });
  await expect(request.getByRole("heading")).toBeFocused();
  if (process.env.SHOTS) await payer.screenshot({ path: `${process.env.SHOTS}/asked-as-opened-375.png` });
  await shot(payer, "asked-no-wallet");
  await createWallet(payer);
  // The wallet opens on the network the link is for, and says what has to happen first.
  await expect(payer.locator(".address dt").first()).toHaveText("Your deposit address, on Sepolia");
  await expect(request).toContainText(/first deposit more than 0\.0003\stest ETH/);
  await shot(payer, "asked-no-deposit");
  await payer.setViewportSize({ width: 320, height: 700 });
  expect(await payer.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await request.getByRole("button", { name: "Not now" }).click();
  await expect(request).toHaveCount(0);
  expect(new URL(payer.url()).hash).toBe("");
  await other.close();

  expect([...hosts, ...hostsToo]).toEqual([]);
  expect(errors).toEqual([]);
});

test("a cut-off link is refused before anybody deposits for it", async ({ page }) => {
  await page.goto("/#pay=AQCqNqcAAAAAAAAAAAA");
  const request = page.getByRole("region", { name: "Payment request" });
  await expect(request.getByRole("heading", { name: "This payment link is damaged." })).toBeVisible();
  await shot(page, "asked-damaged");
});
