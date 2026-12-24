import { mnemonicToAccount } from "viem/accounts";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { Links, type LinksSaved, type LinkSources, type Published } from "./links";
import { linkSecrets, type LinkSecrets } from "./linkSecrets";
import { linkFor, readLink, type PaymentLink } from "./paymentLink";
import { BSC, NATIVE } from "./networks";
import { LABEL, payer, TX } from "./paid.fixture";

const PAYEE = mnemonicToAccount("test test test test test test test test test test test junk");
const NOW = Date.parse("2026-12-24T12:00:00Z");
const USDT = BSC.coins[1]?.tokenId ?? NATIVE;
let secrets: LinkSecrets;
let payment: Awaited<ReturnType<typeof payer>>;
beforeAll(async () => {
  payment = await payer();
  secrets = await linkSecrets(PAYEE, 11155111);
});

const nothing: Published = { events: [], recorded: new Map() };

function setup(change: Partial<LinkSources> = {}, saved: LinksSaved = { made: [], received: [] }, network: "sepolia" | "bsc" = "sepolia") {
  const disk = { saved };
  const pool = { recent: nothing, all: nothing };
  const all = vi.fn<LinkSources["all"]>(() => Promise.resolve({ ...pool.all, upTo: 90n }));
  // The newest blocks, 50 to 100, which began ten minutes ago.
  const recent = vi.fn<LinkSources["recent"]>(() => Promise.resolve({ ...pool.recent, from: 50n, upTo: 100n, since: NOW - 600_000 }));
  const sources: LinkSources = { reachable: () => true, secrets: () => Promise.resolve(secrets), recent, all, ...change };
  const journal = { read: () => Promise.resolve(disk.saved), write: (next: LinksSaved) => ((disk.saved = next), Promise.resolve()) };
  return { links: new Links(network, sources, journal, () => NOW), disk, pool, recent, all, journal };
}

describe("links to get paid", () => {
  it("makes a new link each time, and keeps it before showing it", async () => {
    const { links, disk } = setup();
    const [one, two] = [await links.make(500n, NATIVE), await links.make(500n, NATIVE)];
    expect(one).toMatchObject({ network: "sepolia", amount: 500n, expiresAt: Math.floor(NOW / 1000) + 604_800 });
    expect(one?.paymentId).not.toBe(two?.paymentId);
    expect(disk.saved.made).toHaveLength(2);
    expect(await links.linkOf(disk.saved.made[0]?.index ?? -1)).toEqual(one);
  });

  it("asks for USDT when told to, and still does after a reload", async () => {
    const { links, disk, pool } = setup({}, undefined, "bsc");
    const link = await links.make(5n, USDT);
    if (!link) throw new Error("no link");
    expect(link).toMatchObject({ network: "bsc", tokenId: USDT, amount: 5n });
    const reopened = setup({}, JSON.parse(JSON.stringify(disk.saved)) as LinksSaved, "bsc").links;
    await reopened.load();
    expect(await reopened.linkOf(disk.saved.made[0]?.index ?? -1)).toEqual(link);
    pool.recent = payment(link, { value: 4n });
    await links.check();
    expect(links.state.received).toMatchObject([{ note: { value: "0x4", tokenId: USDT } }]);
  });

  it("reads a link saved before there was a choice as one for the chain's own coin", async () => {
    const { links } = setup({}, { made: [{ index: 3, amount: "0x1f4", createdAt: NOW, expiresAt: NOW / 1000 + 9 }], received: [] }, "bsc");
    await links.load();
    expect(await links.linkOf(3)).toMatchObject({ tokenId: NATIVE, amount: 500n });
  });

  it("makes links that a payer's browser reads back whole, whatever the numbers in them", () => {
    // About one hash in three starts with a zero, which must not shorten the link.
    for (let index = 0; index < 60; index++) {
      const { paymentId, noteAddressHash, paymentPubKey } = secrets.at(index);
      const link: PaymentLink = { network: "sepolia", tokenId: NATIVE, amount: 5n, paymentId, noteAddressHash, paymentPubKey, expiresAt: 2_000_000_000 };
      expect(readLink(new URL(linkFor(link, "https://cutout.example")).hash)).toEqual({ ok: link });
    }
  });

  it("shows no link that it could not save", async () => {
    const { links, journal } = setup();
    journal.write = () => Promise.reject(new Error("full"));
    expect(await links.make(500n, NATIVE)).toBeUndefined();
    expect(links.state).toMatchObject({ problem: "unsaved", made: [] });
  });

  it("knows its own links, even with no record of them", async () => {
    const link = await setup().links.make(500n, NATIVE);
    if (!link) throw new Error("no link");
    const restored = setup().links;
    expect(await restored.isOurs(link)).toBe(true);
    expect(await restored.isOurs({ ...link, paymentId: "0x0a" })).toBe(false);
  });

  it("finds a payment in the pool's newest blocks, and keeps it", async () => {
    const { links, pool, disk, all } = setup();
    const link = await links.make(500n, NATIVE);
    if (!link) throw new Error("no link");
    pool.recent = payment(link);
    await links.check();
    expect(links.state).toMatchObject({ problem: undefined, working: undefined, received: [{ hash: TX, block: "0x64", note: { value: "0x1f4", label: LABEL, ownerAddress: PAYEE.address } }] });
    expect(disk.saved.received).toHaveLength(1);
    expect(all).not.toHaveBeenCalled();
    await links.check();
    expect(links.state.received).toHaveLength(1);
  });

  it("tells money that has just arrived from money that was there when the wallet opened", async () => {
    const { links, pool, disk } = setup();
    const link = await links.make(500n, NATIVE);
    if (!link) throw new Error("no link");
    expect(links.state.arrived).toBeUndefined();
    pool.recent = payment(link);
    await links.check();
    expect(links.state.arrived).toMatchObject({ hash: TX });
    const reopened = setup({}, disk.saved).links;
    await reopened.load();
    await reopened.check();
    expect(reopened.state.received).toHaveLength(1);
    expect(reopened.state.arrived).toBeUndefined();
  });

  it("does not believe a payment the pool did not record, whatever the payer wrote", async () => {
    const { links, pool } = setup();
    const link = await links.make(500n, NATIVE);
    if (!link) throw new Error("no link");
    pool.recent = payment(link, { value: 1n, claims: 500n });
    await links.check();
    expect(links.state.received).toEqual([]);
    // Recorded, but in another transaction than the one that published it.
    const real = payment(link);
    pool.recent = { ...real, recorded: new Map([...real.recorded].map(([key]) => [key, { hash: "0x99", block: "0x64" }])) };
    await links.check();
    expect(links.state.received).toEqual([]);
  });

  it("shows what really arrived when it differs from what was asked", async () => {
    const { links, pool } = setup();
    const link = await links.make(500n, NATIVE);
    if (!link) throw new Error("no link");
    pool.recent = payment(link, { value: 300n });
    await links.check();
    expect(links.state.received).toMatchObject([{ note: { value: "0x12c" } }]);
  });

  it("says it has not looked far enough back for an older link, and reads the whole list only when told to", async () => {
    const day = NOW - 86_400_000;
    const { links, pool, all } = setup({}, { made: [{ index: 3, amount: "0x1f4", createdAt: day, expiresAt: day / 1000 + 604_800 }], received: [] });
    await links.load();
    const link = await links.linkOf(3);
    if (!link) throw new Error("no link");
    await links.check();
    expect(all).not.toHaveBeenCalled();
    expect(links.state).toMatchObject({ behind: true, checkedAt: undefined, problem: undefined });
    await links.check(true);
    expect(all).toHaveBeenCalledOnce();
    expect(links.state).toMatchObject({ behind: false, checkedAt: NOW });
    // The list ends at block 90 and the newest blocks start at 50, so nothing between was missed.
    pool.recent = payment(link);
    await links.check();
    expect(all).toHaveBeenCalledOnce();
    expect(links.state.received).toHaveLength(1);
  });

  it("stops waiting for a link once it is paid, or was looked for after it expired", async () => {
    const { links, pool, disk } = setup();
    const [one] = [await links.make(500n, NATIVE), await links.make(700n, NATIVE)];
    if (!one) throw new Error("no link");
    expect(links.waiting).toHaveLength(2);
    pool.recent = payment(one);
    await links.check();
    expect(links.waiting.map(({ amount }) => amount)).toEqual(["0x2bc"]);
    const later = setup({}, { ...disk.saved, checkedAt: NOW + 8 * 86_400_000 }).links;
    await later.load();
    expect(later.waiting).toEqual([]);
  });

  it("keeps what another tab saved in the meantime", async () => {
    const { links, disk, pool } = setup();
    const mine = await links.make(1n, NATIVE);
    if (!mine) throw new Error("no link");
    const theirs = { index: 63, amount: "0x9", createdAt: NOW, expiresAt: NOW / 1000 + 600 } as const;
    disk.saved = { ...disk.saved, made: [...disk.saved.made, theirs] };
    pool.recent = payment(mine);
    await links.check();
    expect(disk.saved.made).toHaveLength(2);
    expect(disk.saved.received).toHaveLength(1);
    expect(links.state.made).toContainEqual(theirs);
  });

  it("asks for nothing while the tunnel is closed or no link was made", async () => {
    const closed = setup({ reachable: () => false });
    await closed.links.make(1n, NATIVE);
    await closed.links.check();
    expect(closed.links.state.problem).toBe("unreachable");
    expect(closed.recent).not.toHaveBeenCalled();
    const none = setup();
    await none.links.check();
    expect(none.recent).not.toHaveBeenCalled();
  });

  it("says so when the pool cannot be read, and keeps what it had", async () => {
    const { links } = setup({ recent: () => Promise.reject(new Error("timed out")) });
    await links.make(1n, NATIVE);
    await links.check();
    expect(links.state).toMatchObject({ problem: "unreachable", working: undefined });
    expect(links.state.made).toHaveLength(1);
  });

  it("keeps saying that the last look failed until one succeeds, so the words do not flicker", async () => {
    let answer = () => Promise.reject(new Error("timed out"));
    const { links, pool } = setup({ recent: () => answer() });
    await links.make(1n, NATIVE);
    await links.check();
    const said: (string | undefined)[] = [];
    links.subscribe(() => said.push(links.state.problem));
    await links.check();
    expect(new Set(said)).toEqual(new Set(["unreachable"]));
    answer = () => Promise.resolve({ ...pool.recent, from: 50n, upTo: 100n, since: 0 }) as Promise<never>;
    await links.check();
    expect(links.state.problem).toBeUndefined();
  });
});
