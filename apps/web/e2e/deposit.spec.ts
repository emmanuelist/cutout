import { expect, test, type Locator, type Page } from "@playwright/test";
import { createPublicClient, createWalletClient, http, isAddress, parseEther, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { GATEWAYS, NYM_DIRECTORY } from "../src/net/gateways.ts";

const PASSWORD = "a password for this test";

function outsideHosts(page: Page): Set<string> {
  const hosts = new Set<string>();
  const own = new URL(test.info().project.use.baseURL ?? "").hostname;
  page.context().on("request", (request) => {
    const url = new URL(request.url());
    if (/^(https?|wss?):$/.test(url.protocol) && url.hostname !== own) hosts.add(url.hostname);
  });
  return hosts;
}

async function createWallet(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Create a wallet" }).click();
  await expect(page.getByRole("list", { name: "Recovery phrase" }).getByRole("listitem")).toHaveCount(12, { timeout: 30_000 });
  await page.getByLabel("Choose a password for this device").fill(PASSWORD);
  await page.getByRole("checkbox", { name: /I have written down/ }).check();
  await page.getByRole("button", { name: "Save the wallet" }).click();
  await expect(page.locator(".address dd")).not.toHaveCount(0, { timeout: 90_000 });
  return page.locator(".address dd").first().innerText();
}

/** The live tests run on Sepolia, where coins are free; the wallet opens on BNB Chain. */
async function useSepolia(page: Page) {
  await page.getByRole("radio", { name: "Sepolia, a test network" }).check();
  await expect(page.locator(".address dt").first()).toHaveText("Your deposit address, on Sepolia");
}

async function unlock(page: Page) {
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.locator(".address dd")).not.toHaveCount(0, { timeout: 90_000 });
}

test("makes a wallet, keeps it sealed, and opens it again after a reload, sending nothing", async ({ page }) => {
  test.setTimeout(240_000);
  const hosts = outsideHosts(page);
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/");
  const address = await createWallet(page);
  expect(isAddress(address)).toBe(true);
  // Once the deposit code is there, the keyboard and a screen reader are at the new step, not the top of the page.
  await expect(page.getByRole("button", { name: "Show the recovery phrase" })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#wallet-title")).toBeFocused();
  await page.getByRole("button", { name: "Show the recovery phrase" }).click();
  const words = await page.getByRole("list", { name: "Recovery phrase" }).getByRole("listitem").allInnerTexts();
  const stored = await page.evaluate(() => JSON.stringify(Object.entries(localStorage)));
  expect(stored).not.toContain(words.join(" "));
  expect(stored.toLowerCase()).not.toContain(address.slice(2).toLowerCase());
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await expect(page.getByRole("radio", { name: "BNB Chain" })).toBeChecked();
  await expect(page.locator(".address dt").first()).toHaveText("Your deposit address, on BNB Chain");
  await useSepolia(page);
  expect(await page.evaluate(() => JSON.stringify(Object.entries(localStorage)).toLowerCase())).not.toContain("sepolia");

  await page.reload();
  await page.getByLabel("Password").fill("not the password");
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByRole("alert")).toContainText("does not open this wallet", { timeout: 90_000 });
  await unlock(page);
  expect(await page.locator(".address dd").first().innerText()).toBe(address);
  // The choice was kept, sealed with the wallet.
  await expect(page.getByRole("radio", { name: "Sepolia, a test network" })).toBeChecked();
  await expect(page.getByText("Open the tunnel to read your balance")).toBeVisible();
  expect([...hosts]).toEqual([]);
});

test("every visitor downloads the wallet's code, then the proving files, whatever they came to do", async ({ page }) => {
  test.setTimeout(90_000);
  const files: string[] = [];
  let codeArrived = false;
  let tooEarly = false;
  page.on("requestfinished", (request) => {
    if (/\/assets\/sdk-.*\.js$/.test(request.url())) codeArrived = true;
  });
  page.on("request", (request) => {
    if (!request.url().includes("/circuits/")) return;
    tooEarly ||= !codeArrived;
    files.push(new URL(request.url()).pathname.replace("/circuits/", ""));
  });
  await page.goto("/");
  await expect.poll(() => files.sort(), { timeout: 60_000 }).toEqual(
    ["deposit", "ragequit", "transact_1x1", "transact_1x2"].flatMap((name) => [`${name}/${name}.wasm`, `${name}/groth16_pkey.zkey`, `${name}/groth16_vkey.json`]).sort(),
  );
  expect(tooEarly).toBe(false);
});

// A real deposit of free test ETH over the real Nym network. Runs on request, not in CI:
// SEPOLIA_FUNDER_KEY is a throwaway key that holds test ETH. Set SHOTS to a folder for screenshots,
// APPROVAL_MINUTES to stay until 0xbow approves the deposit, WITHDRAW to send half of it privately
// to a fresh address, and TAKE_BACK to take out what is left.
const approvalMinutes = Number(process.env.APPROVAL_MINUTES ?? 0);
const funderKey = process.env.SEPOLIA_FUNDER_KEY as Hex | undefined;
function helpers(page: Page) {
  const shot = async (name: string) => {
    const folder = process.env.SHOTS;
    if (!folder) return;
    for (const [width, height] of [[375, 812], [1440, 900]] as const) {
      await page.setViewportSize({ width, height });
      await page.locator("section.wallet").screenshot({ path: `${folder}/${name}-${String(width)}.png` });
    }
  };
  const openTunnel = async () => {
    await page.getByRole("button", { name: "Open the tunnel" }).click();
    await expect(page.getByRole("heading", { name: "Tunnel open." })).toBeVisible({ timeout: 120_000 });
  };
  // Nym exits do stop answering. The app then closes the tunnel and says so; do what a person would.
  const waitFor = async (target: Locator, minutes: number) => {
    const until = Date.now() + minutes * 60_000;
    while (!(await target.isVisible()) && Date.now() < until) {
      const again = page.getByRole("button", { name: /^(Open it again|Open the tunnel|Try again|Read again)$/ });
      if (await again.isVisible()) {
        console.log(new Date().toISOString(), "opening the tunnel again:", await page.getByRole("heading", { level: 2 }).first().innerText());
        await again.click();
      }
      await page.waitForTimeout(3_000);
    }
    await expect(target).toBeVisible();
  };
  return { shot, openTunnel, waitFor };
}

test("live: deposits on Sepolia through Nym and shows the chain's receipt, also after a reload", async ({ page }) => {
  test.skip(!funderKey, "set SEPOLIA_FUNDER_KEY");
  test.setTimeout(2_700_000 + approvalMinutes * 60_000);
  const hosts = outsideHosts(page);
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`${message.text()} ${message.location().url}`);
  });
  const { shot, openTunnel, waitFor } = helpers(page);

  await page.goto("/");
  const address = await createWallet(page);
  await useSepolia(page);
  if (!isAddress(address)) throw new Error("no address shown");
  const account = privateKeyToAccount(funderKey ?? "0x");
  const transport = http("https://ethereum-sepolia-rpc.publicnode.com");
  const chain = createPublicClient({ chain: sepolia, transport });
  const hash = await createWalletClient({ account, chain: sepolia, transport }).sendTransaction({
    to: address,
    value: parseEther("0.002"),
  });
  await chain.waitForTransactionReceipt({ hash });

  await openTunnel();
  await expect(page.getByText(/^0\.002\stest ETH at block/)).toBeVisible({ timeout: 120_000 });
  await shot("ready");
  const started = Date.now();
  await page.getByRole("button", { name: "Deposit", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Registering your pool keys, 2 of 2/ })).toBeVisible({ timeout: 200_000 });
  await shot("working");
  const receipt = page.getByRole("heading", { name: /^0\.001\stest ETH is in the pool\.$/ });
  await expect(receipt.or(page.locator(".progress .bad"))).toBeVisible({ timeout: 300_000 });
  console.log(`after ${String(Math.round((Date.now() - started) / 1000))} s:`, (await page.locator("section.wallet").innerText()).replace(/\n+/g, " | "));
  await expect(receipt).toBeVisible();
  await shot("done");

  // The page's figures against the chain, asked directly from this test.
  const shown = await page.locator(".receipt").innerText();
  const deposit = /0x[0-9a-f]{64}/.exec(shown)?.[0] as Hex;
  const onchain = await chain.getTransactionReceipt({ hash: deposit });
  expect(onchain.status).toBe("success");
  expect(onchain.from.toLowerCase()).toBe(address.toLowerCase());
  expect(shown).toContain(onchain.blockNumber.toLocaleString("en-US"));

  const answer = page.getByRole("heading", { name: /^(Not approved yet|Approved by 0xbow)\.$/ });
  await expect(page.getByRole("heading", { name: "Checking approval…" })).toBeVisible();
  await shot("checking");
  // The app gives this download five minutes.
  await expect(answer).toBeVisible({ timeout: 330_000 });
  console.log(`${String(Math.round((Date.now() - started) / 1000))} s after pressing Deposit:`, await answer.innerText());
  await shot("answer");

  await page.reload();
  await unlock(page);
  await expect(page.getByText(/Open the tunnel to read its receipt/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Approval not checked." })).toBeVisible();
  await waitFor(receipt, 8);
  await waitFor(answer, 8);

  if (approvalMinutes > 0) {
    const mined = Number((await chain.getBlock({ blockNumber: onchain.blockNumber })).timestamp) * 1000;
    await waitFor(page.getByRole("heading", { name: "Approved by 0xbow." }), approvalMinutes);
    console.log(`approved, seen ${((Date.now() - mined) / 60_000).toFixed(1)} min after the deposit's block:`, deposit);
    await shot("approved");
  }

  if (process.env.WITHDRAW) {
    // A new address that has never held anything, so whatever is on it came from the pool.
    const fresh = privateKeyToAccount(generatePrivateKey()).address;
    const before = await chain.getTransactionCount({ address });
    await waitFor(page.getByRole("button", { name: "Withdraw privately" }), 3);
    await page.getByRole("button", { name: "Withdraw privately" }).click();
    await page.getByLabel(/Send it to this address/).fill(fresh);
    await page.getByLabel(/Amount to arrive/).fill("0.0005");
    await shot("withdraw-ask");
    const review = page.getByRole("group", { name: "Check the withdrawal" });
    const gone = page.getByRole("heading", { name: /^0\.0005\stest ETH was withdrawn privately\.$/ });
    const trouble = page.locator(".progress .bad");
    const toRelayer = page.locator(".report").getByRole("row", { name: /relayer/ });
    // A request can be lost in the mixnet. The app says so and sends nothing twice; a person tries again.
    for (let tries = 1; tries <= 4 && !(await gone.isVisible()); tries++) {
      const asked = Date.now();
      await waitFor(page.getByRole("button", { name: "See the fee" }), 5);
      await page.getByRole("button", { name: "See the fee" }).click();
      if (tries === 1) {
        await expect(page.getByRole("heading", { name: /Checking the approved list|Getting the pool’s history/ })).toBeVisible();
        await shot("withdraw-history");
      }
      await expect(review.or(trouble)).toBeVisible({ timeout: 1_200_000 });
      const seconds = () => String(Math.round((Date.now() - asked) / 1000));
      if (!(await review.isVisible())) {
        console.log(`try ${String(tries)}, no fee after ${seconds()} s:`, await trouble.innerText());
        continue;
      }
      console.log(`try ${String(tries)}, fee after ${seconds()} s:`, (await review.innerText()).replace(/\n+/g, " | "));
      await shot("withdraw-review");
      const confirmed = Date.now();
      await page.getByRole("button", { name: /^Withdraw 0\.0005\stest ETH$/ }).click();
      const rows = new Set<string>();
      while (!(await gone.or(trouble).isVisible()) && Date.now() - confirmed < 600_000) {
        for (const row of await toRelayer.allInnerTexts()) rows.add(row.replace(/\s+/g, " "));
        await page.waitForTimeout(1_000);
      }
      const ended = (await gone.isVisible()) ? "withdrawn" : await trouble.innerText();
      console.log(`try ${String(tries)}, ${String(Math.round((Date.now() - confirmed) / 1000))} s after confirming: ${ended}`, [...rows]);
      if (ended !== "withdrawn") await shot(`withdraw-trouble-${String(tries)}`);
    }
    console.log((await page.locator("section.wallet").innerText()).replace(/\n+/g, " | "));
    await expect(gone).toBeVisible();
    await shot("withdraw-done");
    const paid = /0x[0-9a-f]{64}/.exec(await page.locator(".withdrawn").innerText())?.[0] as Hex;
    const settled = await chain.getTransactionReceipt({ hash: paid });
    console.log("withdrawal tx:", paid, "gas:", settled.gasUsed, "sent by:", settled.from, "to:", fresh);
    expect(settled.status).toBe("success");
    expect(await chain.getBalance({ address: fresh })).toBe(parseEther("0.0005"));
    // Nothing onchain names the depositor: not the sender, not the logs, not the call itself.
    const { input } = await chain.getTransaction({ hash: paid });
    const trace = JSON.stringify([settled.from, settled.to, settled.logs.map(({ topics, data }) => [topics, data]), input]).toLowerCase();
    expect(trace).not.toContain(address.slice(2).toLowerCase());
    expect(await chain.getTransactionCount({ address })).toBe(before);
    // It is still there after a reload, from this device's own sealed record.
    await page.reload();
    await unlock(page);
    await expect(gone).toBeVisible();
    await waitFor(answer, 8);
  }

  // Back out again, before any approval if it has not come yet. The history is about 5 MB here.
  if (process.env.TAKE_BACK) {
    // What is left after a withdrawal, less the relayer's fee, is whatever the button says.
    const balanceBefore = await chain.getBalance({ address });
    await waitFor(page.getByRole("button", { name: /^Take (this deposit|the rest) back$/ }), 3);
    await page.getByRole("button", { name: /^Take (this deposit|the rest) back$/ }).click();
    await shot("take-back-ask");
    const asked = Date.now();
    const taking = page.getByRole("button", { name: /^Take back 0\.\d+\stest ETH$/ });
    const amount = /0\.\d+/.exec(await taking.innerText())?.[0] ?? "";
    if (!process.env.WITHDRAW) expect(amount).toBe("0.001");
    await taking.click();
    if (!process.env.WITHDRAW) {
      await expect(page.getByRole("heading", { name: /Getting the pool’s list of keys/ })).toBeVisible();
      await shot("take-back-list");
    }
    const back = page.getByRole("heading", { name: /^0\.\d+\stest ETH is back at your address\.$/ });
    await expect(back.or(page.locator(".progress .bad"))).toBeVisible({ timeout: 1_200_000 });
    console.log(`take-back after ${String(Math.round((Date.now() - asked) / 1000))} s:`, (await page.locator("section.wallet").innerText()).replace(/\n+/g, " | "));
    await expect(back).toBeVisible();
    await shot("take-back-done");
    const returned = /0x[0-9a-f]{64}/.exec(await page.locator(".receipt > .facts").innerText())?.[0] as Hex;
    const settled = await chain.getTransactionReceipt({ hash: returned });
    const fee = settled.gasUsed * settled.effectiveGasPrice;
    console.log("take-back gas:", settled.gasUsed, "tx:", returned);
    expect(settled.status).toBe("success");
    // The whole deposit came back, less the network fee.
    expect((await chain.getBalance({ address })) - balanceBefore).toBe(parseEther(amount) - fee);
  }

  const allowed = [new URL(NYM_DIRECTORY).hostname, ...GATEWAYS.map((gateway) => gateway.host)];
  console.log("hosts contacted directly:", [...hosts].join(", "));
  expect([...hosts].filter((host) => !allowed.includes(host))).toEqual([]);
  expect(errors).toEqual([]);
});

test("live: sends from the wallet's own address, then everything that is left", async ({ page }) => {
  test.skip(!funderKey || !process.env.SEND, "set SEPOLIA_FUNDER_KEY and SEND");
  test.setTimeout(1_500_000);
  const hosts = outsideHosts(page);
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`${message.text()} ${message.location().url}`);
  });
  const { shot, openTunnel, waitFor } = helpers(page);
  await page.goto("/");
  const address = await createWallet(page);
  await useSepolia(page);
  if (!isAddress(address)) throw new Error("no address shown");
  const funder = privateKeyToAccount(funderKey ?? "0x");
  const transport = http("https://ethereum-sepolia-rpc.publicnode.com");
  const chain = createPublicClient({ chain: sepolia, transport });
  const funded = await createWalletClient({ account: funder, chain: sepolia, transport }).sendTransaction({
    to: address,
    value: parseEther("0.001"),
  });
  await chain.waitForTransactionReceipt({ hash: funded });
  await openTunnel();
  await waitFor(page.getByText(/^0\.001\stest ETH at block/), 5);

  const trouble = page.locator(".progress .bad");
  const review = page.getByRole("group", { name: "Check the payment" });
  const pay = async (to: string, amount: string, name: string) => {
    await waitFor(page.getByRole("button", { name: "Send to another address" }), 5);
    await page.getByRole("button", { name: "Send to another address" }).click();
    await page.getByLabel(/Send from your deposit address to/).fill(to);
    if (amount === "all") await page.getByRole("checkbox", { name: /Send everything/ }).check();
    else await page.getByLabel(/Amount to send/).fill(amount);
    await shot(`${name}-ask`);
    const asked = Date.now();
    await page.getByRole("button", { name: "See the network fee" }).click();
    await expect(review.or(trouble).first()).toBeVisible({ timeout: 240_000 });
    await expect(review).toBeVisible();
    expect(await review.innerText()).not.toMatch(/runs code/);
    console.log(`${name}, fee after ${String(Math.round((Date.now() - asked) / 1000))} s:`, (await review.innerText()).replace(/\n+/g, " | "));
    await shot(`${name}-review`);
    const arrives = /0\.\d+/.exec(await review.innerText())?.[0] ?? "";
    const confirmed = Date.now();
    await page.getByRole("button", { name: /^Send 0\.\d+\stest ETH$/ }).click();
    const done = page.getByRole("heading", { name: new RegExp(`^${arrives.replace(".", "\\.")}\\stest ETH was sent\\.$`) });
    await expect(done.or(trouble).first()).toBeVisible({ timeout: 300_000 });
    await expect(done).toBeVisible();
    console.log(`${name}, sent after ${String(Math.round((Date.now() - confirmed) / 1000))} s`);
    await shot(`${name}-done`);
    // The page's figures against the chain, asked directly from this test.
    const shown = await page.locator(".receipt").first().innerText();
    const hash = /0x[0-9a-f]{64}/.exec(shown)?.[0] as Hex;
    const [receipt, tx] = await Promise.all([chain.getTransactionReceipt({ hash }), chain.getTransaction({ hash })]);
    console.log(name, hash, "gas:", receipt.gasUsed);
    expect(receipt.status).toBe("success");
    expect([tx.from, tx.to, tx.value]).toEqual([address.toLowerCase(), to.toLowerCase(), parseEther(arrives)]);
    expect(await review.count()).toBe(0);
    expect(shown).toContain(receipt.blockNumber.toLocaleString("en-US"));
  };

  const fresh = privateKeyToAccount(generatePrivateKey()).address;
  await pay(fresh, "0.0004", "send");
  expect(await chain.getBalance({ address: fresh })).toBe(parseEther("0.0004"));
  await pay(funder.address, "all", "send-all");
  console.log("left at the address, in wei:", await chain.getBalance({ address }));

  // Both are still there after a reload, read again from the chain.
  await page.reload();
  await unlock(page);
  await waitFor(page.getByRole("heading", { name: /^0\.0004\stest ETH was sent\.$/ }), 8);
  const allowed = [new URL(NYM_DIRECTORY).hostname, ...GATEWAYS.map((gateway) => gateway.host)];
  console.log("hosts contacted directly:", [...hosts].join(", "));
  expect([...hosts].filter((host) => !allowed.includes(host))).toEqual([]);
  expect(errors).toEqual([]);
});

test("live: a fresh browser finds a deposit from the recovery phrase alone, and takes it back", async ({ page, browser }) => {
  test.skip(!funderKey || !process.env.RESTORE, "set SEPOLIA_FUNDER_KEY and RESTORE");
  test.setTimeout(2_700_000);
  const { openTunnel, waitFor } = helpers(page);
  await page.goto("/");
  const address = await createWallet(page);
  await useSepolia(page);
  if (!isAddress(address)) throw new Error("no address shown");
  await page.getByRole("button", { name: "Show the recovery phrase" }).click();
  const words = (await page.getByRole("list", { name: "Recovery phrase" }).getByRole("listitem").allInnerTexts()).join(" ");
  const funder = privateKeyToAccount(funderKey ?? "0x");
  const transport = http("https://ethereum-sepolia-rpc.publicnode.com");
  const chain = createPublicClient({ chain: sepolia, transport });
  const funded = await createWalletClient({ account: funder, chain: sepolia, transport }).sendTransaction({ to: address, value: parseEther("0.002") });
  await chain.waitForTransactionReceipt({ hash: funded });
  await openTunnel();
  await waitFor(page.getByText(/^0\.002\stest ETH at block/), 5);
  const deposited = page.getByRole("heading", { name: /^0\.001\stest ETH is in the pool\.$/ });
  // A request can be lost in the mixnet. The app says nothing was sent; a person presses Deposit again.
  for (let tries = 1; tries <= 3 && !(await deposited.isVisible()); tries++) {
    await waitFor(page.getByRole("button", { name: "Deposit", exact: true }), 5);
    await page.getByRole("button", { name: "Deposit", exact: true }).click();
    await expect(deposited.or(page.locator(".progress .bad")).first()).toBeVisible({ timeout: 400_000 });
    if (!(await deposited.isVisible())) console.log(`deposit try ${String(tries)}:`, await page.locator(".progress .bad").first().innerText());
  }
  await expect(deposited).toBeVisible();
  const deposit = /0x[0-9a-f]{64}/.exec(await page.locator(".receipt").first().innerText())?.[0] as Hex;
  console.log("deposited:", deposit);
  await page.close();

  // A browser with nothing saved: only the words.
  const context = await browser.newContext();
  const fresh = await context.newPage();
  const hosts = outsideHosts(fresh);
  const errors: string[] = [];
  fresh.on("console", (message) => {
    if (message.type() === "error") errors.push(`${message.text()} ${message.location().url}`);
  });
  const { shot, openTunnel: open2, waitFor: wait2 } = helpers(fresh);
  await fresh.goto("/");
  await fresh.getByRole("button", { name: "Use a recovery phrase" }).click();
  await fresh.getByLabel("The 12 words, in order").fill(words);
  await fresh.getByLabel("Choose a password for this device").fill(PASSWORD);
  await fresh.getByRole("button", { name: "Restore the wallet" }).click();
  await expect(fresh.locator(".address dd").first()).toHaveText(address, { timeout: 90_000 });
  await useSepolia(fresh);
  await open2();
  await shot("restore-ask");
  const started = Date.now();
  const found = fresh.getByRole("heading", { name: /^0\.001\stest ETH is in the pool\.$/ });
  const unfinished = fresh.getByRole("heading", { name: "The search did not finish." });
  // A list can be lost in the mixnet. The app says nothing was searched; a person reopens the tunnel and searches again.
  for (let tries = 1; tries <= 3 && !(await found.isVisible()); tries++) {
    const button = fresh.getByRole("button", { name: /^(Find money from this phrase|Search again)$/ });
    await wait2(button, 5);
    await button.click();
    await expect(found.or(unfinished).first()).toBeVisible({ timeout: 1_500_000 });
    console.log(`search try ${String(tries)}, after ${String(Math.round((Date.now() - started) / 1000))} s:`, (await fresh.locator("section.wallet").innerText()).replace(/\n+/g, " | "));
    if (!(await unfinished.isVisible())) continue;
    console.log("report:", (await fresh.locator(".report").innerText()).replace(/\n+/g, " | ").slice(-3000));
    // As the app advises when nothing answers: close the tunnel and open it again, with a new identity.
    await fresh.getByRole("button", { name: "Close the tunnel" }).click();
    await open2();
  }
  await expect(found).toBeVisible();
  await expect(fresh.locator(".receipt").first()).toContainText(deposit);
  await shot("restore-found");

  // The found note can be spent: take it back to the address, from this browser.
  const before = await chain.getBalance({ address });
  await fresh.getByRole("button", { name: "Take this deposit back" }).click();
  await fresh.getByRole("button", { name: /^Take back 0\.001\stest ETH$/ }).click();
  const back = fresh.getByRole("heading", { name: /^0\.001\stest ETH is back at your address\.$/ });
  await expect(back.or(fresh.locator(".progress .bad")).first()).toBeVisible({ timeout: 1_200_000 });
  console.log("take-back:", (await fresh.locator("section.wallet").innerText()).replace(/\n+/g, " | "));
  await expect(back).toBeVisible();
  await shot("restore-back");
  const returned = /0x[0-9a-f]{64}/.exec(await fresh.locator(".receipt > .facts").first().innerText())?.[0] as Hex;
  const settled = await chain.getTransactionReceipt({ hash: returned });
  console.log("take-back tx:", returned, "gas:", settled.gasUsed);
  expect(settled.status).toBe("success");
  expect((await chain.getBalance({ address })) - before).toBe(parseEther("0.001") - settled.gasUsed * settled.effectiveGasPrice);
  const allowed = [new URL(NYM_DIRECTORY).hostname, ...GATEWAYS.map((gateway) => gateway.host)];
  console.log("hosts contacted directly:", [...hosts].join(", "));
  expect([...hosts].filter((host) => !allowed.includes(host))).toEqual([]);
  expect(errors).toEqual([]);
  await context.close();
});

// BNB Chain, real money, so nothing is sent: an empty wallet reads its balance and the pool's
// minimum, searches the pool's notes from its phrase, and is refused a payment it cannot cover.
// Every request crosses Nym. Run with BSC_READ=1.
test("live: on BNB Chain an empty wallet reads the chain, searches the pool and is refused a payment, sending nothing", async ({ page }) => {
  test.skip(!process.env.BSC_READ, "set BSC_READ");
  test.setTimeout(1_500_000);
  const hosts = outsideHosts(page);
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`${message.text()} ${message.location().url}`);
  });
  const { shot, openTunnel, waitFor } = helpers(page);
  await page.goto("/");
  await createWallet(page);
  await expect(page.locator(".address dt").first()).toHaveText("Your deposit address, on BNB Chain");
  await openTunnel();
  await waitFor(page.getByText(/^0\sBNB at block [\d,]+/), 5);
  const block = /at block ([\d,]+)/.exec(await page.getByText(/^0\sBNB at block/).innerText())?.[1];
  console.log("balance read at block", block);
  await expect(page.getByText(/Send at least 0\.02\d*\sBNB to the address above/)).toBeVisible();
  await shot("bsc-empty");

  // The search downloads the pool's history and every published note, in parts, through Nym.
  const nothing = page.getByText(/^Nothing in the pool for this phrase\. Searched up to block [\d,]+/);
  const unfinished = page.getByRole("heading", { name: "The search did not finish." });
  for (let tries = 1; tries <= 3 && !(await nothing.isVisible()); tries++) {
    const button = page.getByRole("button", { name: /^(Find money from this phrase|Search again)$/ });
    await waitFor(button, 5);
    await button.click();
    await expect(nothing.or(unfinished).first()).toBeVisible({ timeout: 1_000_000 });
    if (await unfinished.isVisible()) {
      console.log(`search try ${String(tries)}:`, (await page.locator(".report").innerText()).replace(/\n+/g, " | ").slice(-1500));
      await page.getByRole("button", { name: "Close the tunnel" }).click();
      await openTunnel();
    }
  }
  await expect(nothing).toBeVisible();
  console.log("search:", await nothing.innerText());

  // A payment the balance cannot cover: BNB Chain refuses to price it, and nothing is signed.
  await page.getByRole("button", { name: "Send to another address" }).click();
  await page.getByLabel(/Send from your deposit address/).fill("0x000000000000000000000000000000000000dEaD");
  await page.getByRole("checkbox", { name: /Send everything/ }).check();
  await page.getByRole("button", { name: "See the network fee" }).click();
  await waitFor(page.getByRole("heading", { name: "Not enough BNB." }), 5);
  await shot("bsc-refused");

  const allowed = [new URL(NYM_DIRECTORY).hostname, ...GATEWAYS.map((gateway) => gateway.host)];
  console.log("hosts contacted directly:", [...hosts].join(", "));
  expect([...hosts].filter((host) => !allowed.includes(host))).toEqual([]);
  expect(errors).toEqual([]);
});
