import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { devices, expect, test, type Browser, type BrowserContext, type BrowserContextOptions, type Locator, type Page } from "@playwright/test";
import { isAddress, parseEther, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { chain, createWallet, fund, helpers, nymHosts, outsideHosts, unlock, useSepolia } from "./wallet.ts";

/** The screen as it is now, at phone and desktop size, then back to the size the test runs at. */
async function shot(page: Page, name: string) {
  const was = page.viewportSize();
  await helpers(page).shot(name);
  if (was) await page.setViewportSize(was);
}

test("a link made in one browser asks for the same payment in another, and nothing is sent anywhere", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const hosts = outsideHosts(page);
  await page.goto("/");
  await createWallet(page);
  await useSepolia(page);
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
  await unlock(page);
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
  const title = request.getByRole("heading", { name: "This payment link is damaged." });
  await expect(title).toBeFocused();
  // The slip's edge says so too, in the colour of the words, not in the one that means private.
  const [red, green] = await request.evaluate((slip) => {
    const canvas = document.createElement("canvas").getContext("2d");
    if (!canvas) return [0, 0];
    canvas.fillStyle = getComputedStyle(slip).borderTopColor;
    canvas.fillRect(0, 0, 1, 1);
    return [...canvas.getImageData(0, 0, 1, 1).data];
  });
  expect(red).toBeGreaterThan(green ?? 0);
  await shot(page, "asked-damaged");
});

// One wallet pays another through a link, on Sepolia, every request over the real Nym network. Runs on
// request, not in CI: SEPOLIA_FUNDER_KEY is a throwaway key that holds test ETH, and PAYER is a file for
// the payer's sealed wallet, so a run that fails goes on from the same approved deposit instead of
// waiting for a new one. APPROVAL_MINUTES is how long to wait for 0xbow; SHOTS is a folder for screenshots.
// PAYEE_DEVICE opens the payee's side as a phone, such as "Pixel 7": its screen, touch and browser name, not its speed.
// SUMS is what to deposit, ask for, withdraw and give the payee for registering, such as the default below.
// SLEEPS is how many minutes the payee's device then goes dark, right after a withdrawal was sent.
const funderKey = process.env.SEPOLIA_FUNDER_KEY as Hex | undefined;
const saved = process.env.PAYER ?? "";
const payeeDevice = process.env.PAYEE_DEVICE ? devices[process.env.PAYEE_DEVICE] : {};
const approvalMinutes = Number(process.env.APPROVAL_MINUTES ?? 180);
const sleepMinutes = Number(process.env.SLEEPS ?? 0);
/** In test ETH. Sepolia's fees can rise two hundredfold within hours, and smaller sums would all go to them. */
const [deposit = "", asks = "", takes = "", registers = ""] = (process.env.SUMS ?? "0.005 0.003 0.001 0.003").split(" ");
const SUMS = { deposit, asks, takes, registers };
/** What the app says about one of them. */
const saying = (before: string, sum: string, after = "") => new RegExp(`^${before}${sum.replace(".", "\\.")}\\stest ETH${after}$`);
const seconds = (since: number) => `${String(Math.round((Date.now() - since) / 1000))} s`;
/** The chain asked again for two minutes, because the test's own question can come too soon. */
async function untilThere<T>(ask: () => Promise<T>, until = Date.now() + 120_000): Promise<T> {
  return ask().catch(async (error: unknown) => {
    if (Date.now() > until) throw error;
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    return untilThere(ask, until);
  });
}
const text = async (part: Locator) => (await part.innerText()).replace(/\n+/g, " | ");

/** Somebody using the app: their page, and what it says when something went wrong. */
type Person = ReturnType<typeof helpers> & { page: Page; trouble: Locator };
/** Opens the app as somebody with a browser of their own. What it reports as an error is added to `errors`. */
const opener = (browser: Browser, errors: string[]) => async (options: BrowserContextOptions): Promise<Person & { context: BrowserContext; hosts: Set<string> }> => {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`${message.text()} ${message.location().url}`);
  });
  return { context, page, hosts: outsideHosts(page), ...helpers(page), trouble: page.locator(".progress .bad").first() };
};
/** A button the app may offer next, what it should lead to, and how many minutes that may take. */
type Way = { button: Locator; to: Locator; minutes: number; first?: () => Promise<void>; then?: () => Promise<void>; shot?: string };

/** Offered when a transaction was sent and has no receipt yet. The quiet button of the same name is about approval. */
const checkAgain = ({ page }: Person) => page.locator("button:not(.quiet)", { hasText: /^Check again$/ });

/**
 * Presses whatever the app offers, as a person would, until the goal is on screen. Requests do get lost in
 * the mixnet: the app then says what happened and what to do next, and has to offer a way to do it.
 */
async function follow({ page, trouble, waitFor }: Person, goal: Locator, ways: readonly [Way, ...Way[]]) {
  for (let tries = 1; tries <= 20 && !(await goal.isVisible()); tries++) {
    await waitFor(ways.map(({ button }) => button).reduce((one, other) => one.or(other)).first(), 5);
    // Something that was still running can have got there in the meantime.
    if (await goal.isVisible()) break;
    for (const way of ways) {
      if (!(await way.button.isVisible())) continue;
      const name = await way.button.innerText();
      await way.first?.();
      const pressed = Date.now();
      await way.button.click();
      await way.then?.();
      const watch = setInterval(() => {
        void page.locator(".progress").allInnerTexts().then((now) => {
          console.log(`${new Date().toISOString()} "${name}", still going: ${now.join(" ").replace(/\s+/g, " ").slice(0, 160)}`);
        }, () => undefined);
      }, 60_000);
      await expect(way.to.or(trouble).first()).toBeVisible({ timeout: way.minutes * 60_000 }).finally(() => { clearInterval(watch); });
      const there = await way.to.isVisible();
      console.log(`${new Date().toISOString()} "${name}", ${seconds(pressed)} later:`, await text(there ? way.to : trouble));
      if (there && way.shot) await shot(page, way.shot);
      // Some answers ask for a minute or more, such as until 0xbow's lists have something new.
      if (/minute/.test((await page.locator(".progress").allInnerTexts()).join())) await page.waitForTimeout(60_000);
      break;
    }
  }
  await expect(goal).toBeVisible();
}

/** The newest transaction on the page. A narrow screen folds it away, so this reads what is there, not what is seen. */
async function lastHash(page: Page): Promise<Hex> {
  const hash = /0x[0-9a-f]{64}/.exec((await page.locator(".withdrawn").last().textContent()) ?? "")?.[0];
  if (!hash) throw new Error("the page shows no transaction");
  return hash as Hex;
}

/** Stops the whole browser, as a phone in a pocket or a closed laptop does. No tunnel outlives that for long. */
async function sleep(minutes: number) {
  const browsers = -Number(execFileSync("pgrep", ["-P", String(process.pid)], { encoding: "utf8" }).split("\n")[0]);
  process.kill(browsers, "SIGSTOP");
  await new Promise((wake) => setTimeout(wake, minutes * 60_000));
  process.kill(browsers, "SIGCONT");
}

test("live: one wallet pays another through a link, and the chain names neither of them nor the amount", async ({ browser }) => {
  test.skip(!funderKey || !saved, "set SEPOLIA_FUNDER_KEY and PAYER");
  if (!payeeDevice) throw new Error("PAYEE_DEVICE is not a device Playwright knows");
  test.setTimeout((approvalMinutes + 90) * 60_000);
  const errors: string[] = [];
  const open = opener(browser, errors);

  const resumed = existsSync(saved);
  const payer = await open(resumed ? { storageState: saved } : {});
  await payer.page.goto("/");
  if (resumed) await unlock(payer.page);
  else {
    const address = await createWallet(payer.page);
    await useSepolia(payer.page);
    if (!isAddress(address)) throw new Error("no address shown");
    await fund(funderKey ?? "0x", address, "0.01");
  }
  const payerAddress = await payer.page.locator(".address dd").first().innerText();
  await payer.openTunnel();
  if (!resumed) {
    const inPool = payer.page.getByRole("heading", { name: saying("", SUMS.deposit, " is in the pool\\.") });
    await follow(payer, inPool, [
      { button: checkAgain(payer), to: inPool, minutes: 7 },
      {
        button: payer.page.getByRole("button", { name: "Deposit", exact: true }),
        to: inPool,
        minutes: 7,
        first: () => payer.page.getByLabel("Amount in test ETH").fill(SUMS.deposit),
      },
    ]);
    await payer.context.storageState({ path: saved, indexedDB: true });
    console.log(new Date().toISOString(), "deposited, and the payer's sealed wallet is kept");
  }
  const waited = Date.now();
  await payer.waitFor(payer.page.getByRole("heading", { name: "Approved by 0xbow." }).first(), approvalMinutes);
  console.log(new Date().toISOString(), `approved, after ${seconds(waited)} of this run`);

  // Somebody else, on a device of their own, asks to be paid.
  const payee = await open(payeeDevice);
  await payee.page.goto("/");
  const payeeAddress = await createWallet(payee.page);
  await useSepolia(payee.page);
  if (!isAddress(payeeAddress)) throw new Error("no address shown");
  await payee.page.getByRole("button", { name: "Make a payment link" }).click();
  await payee.page.getByLabel(/Amount to ask for/).fill(SUMS.asks);
  await payee.page.getByRole("button", { name: "Make the link" }).click();
  const link = await payee.page.getByLabel("Your payment link").inputValue();

  // The payer pastes it, as from a message.
  await payer.page.getByRole("button", { name: "Pay someone privately" }).click();
  await payer.page.getByLabel("The payment link they sent you").fill(`Here you go: ${link} thanks!`);
  await payer.page.getByRole("button", { name: "Open the link" }).click();
  const request = payer.page.getByRole("region", { name: "Payment request" });
  const pay = request.getByRole("button", { name: saying("Pay ", SUMS.asks) });
  const paid = request.getByRole("heading", { name: "You paid this link." });
  const review = request.getByRole("group", { name: "Check the payment" });
  await expect(pay).toBeVisible();
  await shot(payer.page, "live-pay-ask");
  await follow(payer, paid, [
    { button: review.getByRole("button", { name: /^Pay / }), to: paid, minutes: 10 },
    { button: request.getByRole("button", { name: "Look again" }), to: paid, minutes: 10 },
    { button: pay, to: review, minutes: 20, shot: "live-pay-review" },
  ]);
  await expect(pay).toHaveCount(0);
  await shot(payer.page, "live-pay-done");
  // What is left can pay again, so keep it for the next run.
  await payer.context.storageState({ path: saved, indexedDB: true });

  // The payment itself, asked directly from this test: it names neither wallet, nor the amount.
  const payment = await lastHash(payer.page);
  const publicRecord = async (hash: Hex) => {
    // The free server is many computers, and not all of them have a new transaction at once.
    const receipt = await chain.waitForTransactionReceipt({ hash });
    const tx = await untilThere(() => chain.getTransaction({ hash }));
    expect(receipt.status).toBe("success");
    return { receipt, trace: JSON.stringify([receipt.from, receipt.to, tx.value.toString(16), receipt.logs.map(({ topics, data }) => [topics, data]), tx.input]).toLowerCase() };
  };
  const { receipt, trace } = await publicRecord(payment);
  console.log("payment tx:", payment, "block:", receipt.blockNumber, "gas:", receipt.gasUsed, "sent by:", receipt.from);
  for (const secret of [payerAddress, payeeAddress]) expect(trace).not.toContain(secret.slice(2).toLowerCase());
  expect(trace).not.toContain(parseEther(SUMS.asks).toString(16).padStart(64, "0"));

  // The payee finds it with nothing but their own keys.
  const looked = Date.now();
  await payee.openTunnel();
  const arrived = payee.page.getByRole("heading", { name: saying("", SUMS.asks, " was paid to you inside the pool\\.") });
  await payee.waitFor(arrived, 10);
  console.log(`found by the payee ${seconds(looked)} after opening the tunnel:`, await text(payee.page.locator("section.wallet")));
  await expect(payee.page.locator(".receipt").first()).toContainText(payment);
  await payee.waitFor(payee.page.getByRole("button", { name: "Withdraw privately" }), 8);
  await shot(payee.page, "live-paid");

  // And takes some of it out, to an address that has never held anything.
  const fresh = privateKeyToAccount(generatePrivateKey()).address;
  await payee.page.getByRole("button", { name: "Withdraw privately" }).click();
  await payee.page.getByLabel(/Send it to this address/).fill(fresh);
  await payee.page.getByLabel(/Amount to arrive/).fill(SUMS.takes);
  const out = payee.page.getByRole("group", { name: "Check the withdrawal" });
  const gone = payee.page.getByRole("heading", { name: saying("", SUMS.takes, " was withdrawn privately\\.") });
  const registered = payee.page.getByRole("heading", { name: "This wallet is registered." });
  let funded = false;
  let slept = sleepMinutes === 0;
  const pocket = async () => {
    if (slept) return;
    slept = true;
    await payer.context.close();
    await expect(payee.page.getByRole("heading", { name: "Looking for it in the pool’s log…" })).toBeVisible({ timeout: 120_000 });
    console.log(new Date().toISOString(), "the payee's device goes dark, after:", await text(payee.page.locator(".progress").first()));
    await sleep(sleepMinutes);
    console.log(new Date().toISOString(), "and is picked up again");
  };
  await follow(payee, gone, [
    { button: out.getByRole("button", { name: /^Withdraw / }), to: gone, minutes: 10, then: pocket },
    { button: payee.page.getByRole("button", { name: "Look again" }), to: gone, minutes: 10 },
    { button: checkAgain(payee), to: registered, minutes: 7, shot: "live-registered" },
    {
      button: payee.page.getByRole("button", { name: "Register this wallet" }),
      to: registered,
      minutes: 7,
      shot: "live-registered",
      // Sepolia takes a new wallet's key only from the wallet itself, which costs a little test ETH.
      first: async () => {
        if (funded) return;
        await shot(payee.page, "live-unregistered");
        await fund(funderKey ?? "0x", payeeAddress, SUMS.registers);
        funded = true;
      },
    },
    { button: payee.page.getByRole("button", { name: "See the fee" }), to: out, minutes: 20, shot: "live-withdraw-review" },
  ]);
  await shot(payee.page, "live-withdrawn");
  const withdrawal = await lastHash(payee.page);
  const end = await publicRecord(withdrawal);
  console.log("withdrawal tx:", withdrawal, "block:", end.receipt.blockNumber, "gas:", end.receipt.gasUsed, "to:", fresh);
  await expect.poll(() => chain.getBalance({ address: fresh }), { timeout: 60_000 }).toBe(parseEther(SUMS.takes));
  for (const secret of [payerAddress, payeeAddress]) expect(end.trace).not.toContain(secret.slice(2).toLowerCase());

  console.log("hosts contacted directly:", [...new Set([...payer.hosts, ...payee.hosts])].join(", "));
  expect([...payer.hosts, ...payee.hosts].filter((host) => !nymHosts.includes(host))).toEqual([]);
  expect(errors).toEqual([]);
});

// The same 12 words on two devices. OLD_COPY is a payer's file from before a payment that was then made from another
// copy of it: neither its own records nor its copy of the pool's history have that payment.
test("live: a device that is behind finds out that its money is spent, sends nothing, and finds what is left", async ({ browser }) => {
  const old = process.env.OLD_COPY ?? "";
  test.skip(!old, "set OLD_COPY");
  test.setTimeout(60 * 60_000);
  const errors: string[] = [];
  const open = opener(browser, errors);
  const payee = await open({});
  await payee.page.goto("/");
  await createWallet(payee.page);
  await useSepolia(payee.page);
  await payee.page.getByRole("button", { name: "Make a payment link" }).click();
  await payee.page.getByLabel(/Amount to ask for/).fill("0.0001");
  await payee.page.getByRole("button", { name: "Make the link" }).click();
  const link = await payee.page.getByLabel("Your payment link").inputValue();
  await payee.context.close();

  const behind = await open({ storageState: old });
  const { page } = behind;
  await page.goto("/");
  await unlock(page);
  await behind.openTunnel();
  const still = page.getByRole("heading", { name: / is in the pool\.$/ });
  await behind.waitFor(still, 5);
  console.log("this device still says:", (await still.innerText()).replace(/\n+/g, " "));
  await behind.waitFor(page.getByRole("heading", { name: "Approved by 0xbow." }).first(), 15);
  await page.getByRole("button", { name: "Pay someone privately" }).click();
  await page.getByLabel("The payment link they sent you").fill(link);
  await page.getByRole("button", { name: "Open the link" }).click();
  const cannot = page.getByRole("heading", { name: "This payment cannot happen." });
  // Only a request the relayer reads can be refused, and only the last step before sending hands it one.
  const sending = page.getByRole("group", { name: "Check the payment" });
  await follow(behind, cannot, [{ button: page.getByRole("button", { name: /^Pay 0\.0001/ }), to: cannot.or(sending), minutes: 20 }]);
  await expect(sending).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "This deposit is spent." })).toBeVisible();
  await shot(page, "live-behind");

  const searched = page.getByText(/found with this phrase|Nothing in the pool for this phrase/).first();
  await page.getByRole("button", { name: "Find money from this phrase" }).click();
  // The page still says why the payment stopped, so that is no sign of new trouble: only the result is.
  await expect(searched.or(page.getByRole("heading", { name: "The search did not finish." })).first()).toBeVisible({ timeout: 25 * 60_000 });
  await expect(searched).toBeVisible();
  await behind.waitFor(page.getByRole("heading", { name: "This deposit is spent." }), 1);
  console.log("after the search:", (await page.locator(".receipt h3").allInnerTexts()).join(" | ").replace(/\n+/g, " "));
  await shot(page, "live-behind-found");
  expect([...behind.hosts].filter((host) => !nymHosts.includes(host))).toEqual([]);
  expect(errors).toEqual([]);
});
