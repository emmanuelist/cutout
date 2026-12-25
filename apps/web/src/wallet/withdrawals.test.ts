import { describe, expect, it, vi } from "vitest";
import type { PendingNote } from "../sdk";
import { NotDownloaded } from "../net/sameOrigin";
import { ListUnconfirmed, ProofFailed } from "./deposits";
import { NATIVE } from "./networks";
import type { PaymentLink } from "./paymentLink";
import {
  AlreadyPaid,
  AlreadySpent,
  NotApproved,
  NotSent,
  RelayRefused,
  remaining,
  Unregistered,
  Withdrawals,
  type Prepared,
  type Price,
  type Spend,
  type Withdrawal,
  type WithdrawalChain,
  type WithdrawalJournal,
} from "./withdrawals";

const OWN = "0x00000000000000000000000000000000000000ee";
const noteOf = (commitment: string, value: bigint) => ({ commitment, value: `0x${value.toString(16)}`, ownerAddress: OWN }) as unknown as PendingNote;
const DEPOSIT = { hash: "0xde", note: noteOf("0x2a", 1000n) } as const;
const TO = "0x00000000000000000000000000000000000000aa";
const WITHDRAWN = { hash: "0xff", block: "0x9", total: "0x1f8" } as const;
const CHANGE = noteOf("0x2b", 496n);
const PROVEN = { nullifier: "0x77", change: CHANGE } as unknown as Awaited<ReturnType<Price["prove"]>>;
const OURS: Spend = { nullifier: 0x77n, outputs: [0x2bn], withdrawn: WITHDRAWN };

// Shares worth two of their coin each.
const SHARES = { unitsFor: (amount: bigint) => amount / 2n, arrives: (units: bigint) => units * 2n };

/** A relayer that charges 4, and a pool that records at once what it is handed. */
function setup(change: { chain?: Partial<WithdrawalChain>; price?: Partial<Price>; prepared?: Partial<Prepared>; saved?: Withdrawal[]; waitMs?: number } = {}) {
  const disk = { saved: change.saved ?? [] };
  const pool = { spends: [] as Spend[], until: 100 };
  const relay = vi.fn<Price["relay"]>(() => {
    pool.spends.push(OURS);
    return Promise.resolve();
  });
  const price = vi.fn<Prepared["price"]>((units) =>
    Promise.resolve({ fee: 4n, total: units + 4n, prove: () => Promise.resolve(PROVEN), relay, ...change.price }),
  );
  const estimate = vi.fn<Prepared["estimate"]>(() => Promise.resolve(4n));
  const prepare = vi.fn<WithdrawalChain["prepare"]>(() =>
    Promise.resolve({
      registers: false,
      unitsFor: (amount) => amount,
      arrives: (units) => units,
      estimate,
      price,
      current: () => Promise.resolve(true),
      ...change.prepared,
    }),
  );
  const chain: WithdrawalChain = {
    reachable: () => true,
    prepare,
    head: () => Promise.resolve({ block: 5n, time: 100 }),
    madeLink: () => Promise.resolve(false),
    spendsSince: () => Promise.resolve({ ...pool }),
    ...change.chain,
  };
  const journal: WithdrawalJournal = {
    read: () => Promise.resolve(disk.saved),
    write: (all) => {
      disk.saved = all;
      return Promise.resolve();
    },
  };
  const exclusive = <T>(work: () => Promise<T>) => work();
  const withdrawals = new Withdrawals(chain, journal, { pollMs: 1, waitMs: change.waitMs ?? 10, exclusive });
  return { withdrawals, disk, pool, relay, estimate, price, prepare, journal };
}

async function offered(change: Parameters<typeof setup>[0] = {}, amount: bigint | "all" = 500n) {
  const parts = setup(change);
  await parts.withdrawals.begin(DEPOSIT, amount, TO);
  expect(parts.withdrawals.state.problem).toBeUndefined();
  return parts;
}

describe("Withdrawals", () => {
  it("shows the most the fee can be, and sends nothing until it is confirmed", async () => {
    const { withdrawals, relay, disk } = await offered();
    expect(withdrawals.state.offer).toMatchObject({ amount: 500n, maxFee: 5n, recipient: TO });
    expect(relay).not.toHaveBeenCalled();
    expect(disk.saved).toEqual([]);
    await withdrawals.confirm();
    expect(withdrawals.state).toMatchObject({ problem: undefined, offer: undefined, working: undefined });
    expect(disk.saved).toMatchObject([{ outcome: "succeeded", withdrawn: WITHDRAWN, spends: "0x2a" }]);
    expect(remaining(DEPOSIT.note, disk.saved).note).toBe(CHANGE);
  });

  it("spends what is left over the second time, not the deposit again", async () => {
    const { withdrawals, prepare } = await offered();
    await withdrawals.confirm();
    await withdrawals.begin(DEPOSIT, 100n, TO);
    expect(prepare.mock.lastCall?.[0]).toBe(CHANGE);
  });

  it("works out the amount when everything is asked for, and refuses more than there is", async () => {
    const { withdrawals } = await offered({}, "all");
    expect(withdrawals.state.offer?.amount).toBe(995n);
    for (const amount of [996n, 1000n]) {
      await withdrawals.begin(DEPOSIT, amount, TO);
      expect(withdrawals.state).toMatchObject({ problem: "too-much", offer: undefined });
    }
  });

  it("saves the withdrawal and the leftover note before the relayer gets it", async () => {
    let savedWhenSent: Withdrawal[] = [];
    const parts = await offered();
    parts.relay.mockImplementation(() => {
      savedWhenSent = parts.disk.saved;
      return Promise.resolve();
    });
    await parts.withdrawals.confirm();
    expect(savedWhenSent).toMatchObject([{ change: CHANGE, nullifier: "0x77", fee: "0x4" }]);
  });

  it("sends nothing when the record cannot be saved", async () => {
    const { withdrawals, journal, relay } = await offered();
    journal.write = () => Promise.reject(new Error("full"));
    await withdrawals.confirm();
    expect(relay).not.toHaveBeenCalled();
    expect(withdrawals.state).toMatchObject({ problem: "unsaved", withdrawals: [] });
    expect(withdrawals.state.offer).toBeDefined();
  });

  it("asks again when the fee rose above what was shown", async () => {
    const { withdrawals, relay } = await offered({ price: { fee: 6n } });
    await withdrawals.confirm();
    expect(relay).not.toHaveBeenCalled();
    expect(withdrawals.state).toMatchObject({ problem: "fee-rose", offer: { amount: 500n, maxFee: 8n } });
  });

  it("gets ready again when the pool has moved on since the offer", async () => {
    const { withdrawals, prepare } = await offered({ prepared: { current: () => Promise.resolve(false) } });
    await withdrawals.confirm();
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(withdrawals.state.problem).toBeUndefined();
  });

  it("says why nothing could be prepared", async () => {
    for (const [error, problem] of [
      [new NotApproved(), "not-approved"],
      [new ListUnconfirmed(), "list-unconfirmed"],
      [new AlreadySpent(), "replaced"],
      [new Error("timed out"), "unreachable"],
    ] as const) {
      const { withdrawals } = setup({ chain: { prepare: () => Promise.reject(error) } });
      await withdrawals.begin(DEPOSIT, 1n, TO);
      expect(withdrawals.state).toMatchObject({ problem, offer: undefined });
    }
  });

  it("keeps the offer when nothing left the device", async () => {
    for (const [price, problem] of [
      [{ prove: () => Promise.reject(new ProofFailed()) }, "proof"],
      [{ relay: () => Promise.reject(new NotSent()) }, "not-sent"],
    ] as const) {
      const { withdrawals, disk } = await offered({ price });
      await withdrawals.confirm();
      expect(withdrawals.state.problem).toBe(problem);
      expect(withdrawals.state.offer).toBeDefined();
      expect(disk.saved).toEqual([]);
    }
  });

  it("stops before proving when a proving file was not downloaded at page load, and sends nothing", async () => {
    const relay = vi.fn(() => Promise.resolve());
    const { withdrawals, disk } = await offered({
      price: { prove: () => Promise.reject(new NotDownloaded("/circuits/transact_1x1/groth16_pkey.zkey")), relay },
    });
    await withdrawals.confirm();
    expect(withdrawals.state.problem).toBe("files-missing");
    expect(relay).not.toHaveBeenCalled();
    expect(disk.saved).toEqual([]);
  });

  it("finds a withdrawal whose answer was lost, and never hands it over twice", async () => {
    const { withdrawals, relay, pool, disk } = await offered();
    relay.mockImplementation(() => {
      pool.spends.push(OURS);
      return Promise.reject(new Error("timed out"));
    });
    await withdrawals.confirm();
    expect(relay).toHaveBeenCalledOnce();
    expect(disk.saved).toMatchObject([{ outcome: "succeeded" }]);
  });

  it("stays open while the pool has no record, then gives the money back once the price is long gone", async () => {
    const { withdrawals, relay, pool, disk } = await offered();
    relay.mockRejectedValue(new Error("timed out"));
    await withdrawals.confirm();
    expect(withdrawals.state).toMatchObject({ problem: "unconfirmed", offer: undefined });
    await withdrawals.settle();
    expect(withdrawals.state.problem).toBe("unconfirmed");
    pool.until = 401;
    await withdrawals.settle();
    expect(withdrawals.state.problem).toBe("lapsed");
    expect(remaining(DEPOSIT.note, disk.saved).note).toBe(DEPOSIT.note);
  });

  it("keeps looking by itself until it can say that the withdrawal did not happen, and not a second sooner", async () => {
    // The chain's clock moves a second at every look, not with the real one, so a slow computer cannot run out of time.
    const looks: number[] = [];
    const spendsSince = () => {
      const until = 399 + looks.length;
      looks.push(until);
      return Promise.resolve({ spends: [], until });
    };
    const { withdrawals, relay } = await offered({ chain: { spendsSince }, waitMs: 60_000 });
    relay.mockRejectedValue(new Error("timed out"));
    await withdrawals.confirm();
    expect(relay).toHaveBeenCalledOnce();
    expect(looks).toEqual([399, 400, 401]);
    expect(withdrawals.state.problem).toBe("lapsed");
  });

  it("notices before the next withdrawal that one it gave up on went through", async () => {
    const { withdrawals, relay, pool, prepare } = await offered();
    relay.mockRejectedValue(new RelayRefused());
    await withdrawals.confirm();
    expect(withdrawals.state).toMatchObject({ problem: "refused", withdrawals: [{ outcome: "refused" }] });
    pool.spends.push(OURS);
    await withdrawals.begin(DEPOSIT, 100n, TO);
    expect(withdrawals.state.withdrawals).toMatchObject([{ outcome: "succeeded" }]);
    expect(prepare.mock.lastCall?.[0]).toBe(CHANGE);
  });

  // The copy of the history on this device may be older than what another device did with the same money.
  it("asks for a newer history after an attempt that failed, and for any before that", async () => {
    const { withdrawals, relay, prepare } = await offered();
    expect(prepare.mock.lastCall?.[2]).toBeUndefined();
    relay.mockRejectedValue(new RelayRefused());
    await withdrawals.confirm();
    prepare.mockRejectedValue(new AlreadySpent());
    await withdrawals.begin(DEPOSIT, 100n, TO);
    expect(prepare.mock.lastCall?.[2]).toBe(100);
    expect(withdrawals.state).toMatchObject({ problem: "replaced", offer: undefined });
  });

  it("does not call another withdrawal of the same note ours", async () => {
    const { withdrawals, relay, pool } = await offered();
    relay.mockImplementation(() => {
      pool.spends.push({ ...OURS, outputs: [1n] });
      return Promise.resolve();
    });
    await withdrawals.confirm();
    expect(withdrawals.state).toMatchObject({ problem: "replaced", withdrawals: [{ outcome: "replaced" }] });
  });

  it("stops waiting when the tunnel closes", async () => {
    const { withdrawals, relay } = await offered({ chain: { reachable: () => false } });
    relay.mockResolvedValue();
    await withdrawals.confirm();
    expect(withdrawals.state.problem).toBe("unconfirmed");
  });
});

describe("a coin the pool holds as shares", () => {
  it("is asked for as it arrives, and leaves the pool in shares", async () => {
    const { withdrawals, estimate, price, disk } = await offered({ prepared: SHARES });
    expect(estimate.mock.calls).toEqual([[250n, TO]]);
    expect(withdrawals.state.offer).toMatchObject({ amount: 500n, units: 250n, maxFee: 5n });
    await withdrawals.confirm();
    // The amount goes along, because it is the least that must arrive.
    expect(price.mock.calls).toEqual([[250n, TO, 500n]]);
    expect(disk.saved).toMatchObject([{ amount: "0x1f4", fee: "0x4" }]);
  });

  it("offers everything for what is sure to arrive, and refuses more shares than there are", async () => {
    const { withdrawals } = await offered({ prepared: SHARES }, "all");
    expect(withdrawals.state.offer).toMatchObject({ amount: 1990n, units: 995n });
    await withdrawals.begin(DEPOSIT, 1992n, TO);
    expect(withdrawals.state.problem).toBe("too-much");
    // Less than anybody can be sent is not an offer.
    const dust = setup({ prepared: { ...SHARES, arrives: () => 0n } });
    await dust.withdrawals.begin(DEPOSIT, "all", TO);
    expect(dust.withdrawals.state).toMatchObject({ problem: "too-much", offer: undefined });
  });

  it("sends the shares that were offered, even when the pool has moved on since", async () => {
    let rate = 2n;
    const { withdrawals, price } = await offered({ prepared: { unitsFor: (amount) => amount / rate, arrives: (units) => units * rate, current: () => Promise.resolve(false) } });
    rate = 4n;
    await withdrawals.confirm();
    expect(price.mock.lastCall).toEqual([250n, TO, 500n]);
  });
});

// The pool pays out only for a key it knows. Registering names this wallet's own address, so it is done
// apart, and never in the transaction that pays the address the user typed.
describe("a wallet the pool has never seen", () => {
  it("is offered its registration first: nothing is paid out, and the typed address is not in it", async () => {
    const { withdrawals, estimate, price, disk } = await offered({ prepared: { registers: true } });
    expect(estimate.mock.calls).toEqual([[0n, OWN]]);
    expect(withdrawals.state.offer).toMatchObject({ amount: 0n, units: 0n, recipient: OWN, maxFee: 5n, registers: true });
    await withdrawals.confirm();
    expect(price.mock.calls).toEqual([[0n, OWN, 0n]]);
    expect(disk.saved).toMatchObject([{ registers: true, recipient: OWN, amount: "0x0", outcome: "succeeded" }]);
    // The fee came out of the note, so the next step spends what is left.
    expect(remaining(DEPOSIT.note, disk.saved).note).toBe(CHANGE);
  });

  it("is told apart from a wallet it knows, in the offer and in the record", async () => {
    const { withdrawals, disk } = await offered();
    expect(withdrawals.state.offer?.registers).toBe(false);
    await withdrawals.confirm();
    expect(disk.saved[0]).not.toHaveProperty("registers");
  });

  it("cannot be registered with less than the fee", async () => {
    const { withdrawals } = setup({ prepared: { registers: true, estimate: () => Promise.resolve(900n) } });
    await withdrawals.begin(DEPOSIT, 1n, TO);
    expect(withdrawals.state).toMatchObject({ problem: "too-much", offer: undefined });
  });
});

describe("paying a link", () => {
  const LINK: PaymentLink = { network: "sepolia", tokenId: NATIVE, amount: 500n, paymentId: "0x0a", noteAddressHash: "0x0b", paymentPubKey: "0x0c", expiresAt: Date.now() / 1000 + 600 };
  const paid = { ...PROVEN, paid: "0x2c" } as typeof PROVEN;
  const settled: Spend = { ...OURS, outputs: [0x2bn, 0x2cn] };

  async function asked(change: Parameters<typeof setup>[0] = {}, link = LINK) {
    const parts = setup({ ...change, price: { prove: () => Promise.resolve(paid), ...change.price } });
    parts.relay.mockImplementation(() => {
      parts.pool.spends.push(settled);
      return Promise.resolve();
    });
    await parts.withdrawals.begin(DEPOSIT, link.amount, link);
    return parts;
  }

  it("offers exactly what the link asks for, and remembers which link it paid", async () => {
    const { withdrawals, disk, price } = await asked();
    expect(withdrawals.state.offer).toMatchObject({ amount: 500n, maxFee: 5n, recipient: LINK });
    await withdrawals.confirm();
    expect(price).toHaveBeenLastCalledWith(500n, LINK, 500n);
    expect(disk.saved).toMatchObject([{ outcome: "succeeded", recipient: "0x0b", pays: { paymentId: "0x0a", commitment: "0x2c" } }]);
    expect(remaining(DEPOSIT.note, disk.saved).note).toBe(CHANGE);
  });

  it("calls it paid only when the pool recorded the very note the link asked for", async () => {
    const { withdrawals, relay, pool } = await asked();
    relay.mockImplementation(() => {
      pool.spends.push({ ...settled, outputs: [0x2bn, 0x99n] });
      return Promise.resolve();
    });
    await withdrawals.confirm();
    expect(withdrawals.state).toMatchObject({ problem: "replaced", withdrawals: [{ outcome: "replaced" }] });
  });

  it("knows whether it is paying or withdrawing, so a problem is worded for the right one", async () => {
    const { withdrawals } = await asked({ chain: { prepare: () => Promise.reject(new Error("timed out")) } });
    expect(withdrawals.state).toMatchObject({ problem: "unreachable", paying: true });
    await withdrawals.begin(DEPOSIT, 500n, TO);
    expect(withdrawals.state.paying).toBe(false);
  });

  it("does not pay a link this wallet made itself", async () => {
    const { withdrawals, prepare } = await asked({ chain: { madeLink: () => Promise.resolve(true) } });
    expect(withdrawals.state).toMatchObject({ problem: "own-link", offer: undefined });
    expect(prepare).not.toHaveBeenCalled();
  });

  it("does not pay the same link twice from this device", async () => {
    const { withdrawals, relay, prepare } = await asked();
    await withdrawals.confirm();
    await withdrawals.begin(DEPOSIT, 500n, LINK);
    expect(withdrawals.state).toMatchObject({ problem: "already-paid", offer: undefined });
    expect(relay).toHaveBeenCalledOnce();
    expect(prepare).toHaveBeenCalledOnce();
  });

  it("can try again when the first try did not happen", async () => {
    const { withdrawals, relay } = await asked();
    relay.mockRejectedValueOnce(new RelayRefused());
    await withdrawals.confirm();
    expect(withdrawals.state.problem).toBe("refused");
    await withdrawals.begin(DEPOSIT, 500n, LINK);
    expect(withdrawals.state.offer).toBeDefined();
  });

  it("does not pay a link that has run out, before or after the offer", async () => {
    const late = await asked({}, { ...LINK, expiresAt: Date.now() / 1000 - 1 });
    expect(late.withdrawals.state).toMatchObject({ problem: "link-expired", offer: undefined });
    expect(late.prepare).not.toHaveBeenCalled();
    const soon = await asked({}, { ...LINK, expiresAt: Date.now() / 1000 + 0.2 });
    await new Promise((resolve) => setTimeout(resolve, 250));
    await soon.withdrawals.confirm();
    expect(soon.relay).not.toHaveBeenCalled();
    expect(soon.withdrawals.state.problem).toBe("link-expired");
  });

  it("registers a new wallet first, and can pay the same link after that", async () => {
    let known = false;
    const { withdrawals, disk, prepare, relay, pool, price } = await asked({ prepared: { ...SHARES, registers: true } });
    expect(withdrawals.state).toMatchObject({ paying: true, offer: { registers: true, recipient: OWN } });
    relay.mockImplementation(() => {
      pool.spends.push(known ? settled : OURS);
      return Promise.resolve();
    });
    await withdrawals.confirm();
    expect(withdrawals.state).toMatchObject({ paying: true, problem: undefined });
    expect(disk.saved[0]).not.toHaveProperty("pays");

    known = true;
    pool.spends.length = 0;
    prepare.mockResolvedValue({ ...(await prepare(CHANGE, () => undefined)), registers: false });
    await withdrawals.begin(DEPOSIT, LINK.amount, LINK);
    expect(withdrawals.state).toMatchObject({ problem: undefined, offer: { registers: false, amount: 500n, units: 250n, recipient: LINK } });
    await withdrawals.confirm();
    // What the link asked for is what arrives; the note is made of shares.
    expect(price).toHaveBeenLastCalledWith(250n, LINK, 500n);
  });

  it("says so when the pool already holds this payment, or does not know this wallet yet", async () => {
    for (const [error, problem] of [
      [new AlreadyPaid(), "already-paid"],
      [new Unregistered(), "unregistered"],
    ] as const) {
      const { withdrawals, relay } = await asked({ price: { prove: () => Promise.reject(error) } });
      await withdrawals.confirm();
      expect(relay).not.toHaveBeenCalled();
      expect(withdrawals.state.problem).toBe(problem);
    }
  });
});
