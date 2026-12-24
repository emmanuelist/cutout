import { expect, test, type Locator, type Page } from "@playwright/test";
import { createPublicClient, createWalletClient, http, parseEther, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { GATEWAYS, NYM_DIRECTORY } from "../src/net/gateways.ts";

export const PASSWORD = "a password for this test";

/** Everything this page contacts besides its own site. */
export function outsideHosts(page: Page): Set<string> {
  const hosts = new Set<string>();
  const own = new URL(test.info().project.use.baseURL ?? "").hostname;
  page.context().on("request", (request) => {
    const url = new URL(request.url());
    if (/^(https?|wss?):$/.test(url.protocol) && url.hostname !== own) hosts.add(url.hostname);
  });
  return hosts;
}

export async function createWallet(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Create a wallet" }).click();
  await expect(page.getByRole("list", { name: "Recovery phrase" }).getByRole("listitem")).toHaveCount(12, { timeout: 30_000 });
  await page.getByLabel("Choose a password for this device").fill(PASSWORD);
  await page.getByRole("checkbox", { name: /I have written down/ }).check();
  await page.getByRole("button", { name: "Save the wallet" }).click();
  await expect(page.locator(".address dd")).not.toHaveCount(0, { timeout: 90_000 });
  return page.locator(".address dd").first().innerText();
}

/** The live tests run on Sepolia, where coins are free; the wallet opens on BNB Chain. */
export async function useSepolia(page: Page) {
  await page.getByRole("radio", { name: "Sepolia, a test network" }).check();
  await expect(page.locator(".address dt").first()).toHaveText("Your deposit address, on Sepolia");
}

export async function unlock(page: Page) {
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.locator(".address dd")).not.toHaveCount(0, { timeout: 90_000 });
}

/** How long a person would watch checks fail before doing what the app advises. */
const HALF_SILENT_MS = 90_000;

export function helpers(page: Page) {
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
    let failingSince: number | undefined;
    while (!(await target.isVisible()) && Date.now() < until) {
      // An exit can also go half silent: open, but passing little on. The app says to close it and open it again.
      if (await page.getByText("close the tunnel and open it again").first().isVisible()) failingSince ??= Date.now();
      const close = page.getByRole("button", { name: "Close the tunnel" });
      if (failingSince !== undefined && Date.now() - failingSince > HALF_SILENT_MS && (await close.isVisible())) {
        console.log(new Date().toISOString(), "closing a tunnel that passes little on");
        await close.click();
        failingSince = undefined;
      }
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

/** The only outside hosts the wallet may reach directly: Nym's directory and its gateways. */
export const nymHosts = [new URL(NYM_DIRECTORY).hostname, ...GATEWAYS.map((gateway) => gateway.host)];

/** Sepolia asked directly by the test, never by the page: to fund a wallet, and to check what the page shows. */
const transport = http("https://ethereum-sepolia-rpc.publicnode.com");
export const chain = createPublicClient({ chain: sepolia, transport });
export async function fund(key: Hex, to: Hex, eth: string) {
  const hash = await createWalletClient({ account: privateKeyToAccount(key), chain: sepolia, transport }).sendTransaction({ to, value: parseEther(eth) });
  await chain.waitForTransactionReceipt({ hash });
}
