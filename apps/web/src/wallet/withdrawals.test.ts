import { describe, expect, it, vi } from "vitest";
import type { PendingNote } from "../sdk";
import { NotDownloaded } from "../net/sameOrigin";
import { ListUnconfirmed, ProofFailed } from "./deposits";
import type { PaymentLink } from "./paymentLink";
import {
  AlreadyPaid,
  NotApproved,
  NotSent,
  RelayRefused,
  remaining,
  Unregistered,
  Withdrawals,
  type Price,
  type Spend,
  type Withdrawal,
  type WithdrawalChain,
  type WithdrawalJournal,
} from "./withdrawals";

const noteOf = (commitment: string, value: bigint) => ({ commitment, value: `0x${value.toString(16)}` }) as unknown as PendingNote;
const DEPOSIT = { hash: "0xde", note: noteOf("0x2a", 1000n) } as const;
const TO = "0x00000000000000000000000000000000000000aa";
const WITHDRAWN = { hash: "0xff", block: "0x9", total: "0x1f8" } as const;
const CHANGE = noteOf("0x2b", 496n);
const PROVEN = { nullifier: "0x77", change: CHANGE } as unknown as Awaited<ReturnType<Price["prove"]>>;
const OURS: Spend = { nullifier: 0x77n, outputs: [0x2bn], withdrawn: WITHDRAWN };

/** A relayer that charges 4, and a pool that records at once what it is handed. */
function setup(change: { chain?: Partial<WithdrawalChain>; price?: Partial<Price>; current?: () => Promise<boolean>; registers?: boolean; saved?: Withdrawal[] } = {}) {
  const disk = { saved: change.saved ?? [] };
  const pool = { spends: [] as Spend[], until: 100 };
  const relay = vi.fn<Price["relay"]>(() => {
    pool.spends.push(OURS);
    return Promise.resolve();
  });
  const price = vi.fn((amount: bigint): Promise<Price> =>
    Promise.resolve({ fee: 4n, total: amount + 4n, prove: () => Promise.resolve(PROVEN), relay, ...change.price }),
  );
  const prepare = vi.fn<WithdrawalChain["prepare"]>(() =>
    Promise.resolve({ registers: change.registers ?? false, estimate: () => Promise.resolve(4n), price, current: change.current ?? (() => Promise.resolve(true)) }),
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
  const withdrawals = new Withdrawals(chain, journal, { pollMs: 1, waitMs: 10, exclusive });
  return { withdrawals, disk, pool, relay, price, prepare, journal };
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
    const { withdrawals, prepare } = await offered({ current: () => Promise.resolve(false) });
    await withdrawals.confirm();
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(withdrawals.state.problem).toBeUndefined();
  });

  it("says why nothing could be prepared", async () => {
    for (const [error, problem] of [
      [new NotApproved(), "not-approved"],
      [new ListUnconfirmed(), "list-unconfirmed"],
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

  it("keeps looking by itself until it can say that the withdrawal did not happen", async () => {
    const { withdrawals, relay, pool } = await offered();
    relay.mockImplementation(() => {
      pool.until = 399;
      return Promise.reject(new Error("timed out"));
    });
    const chainMoves = setInterval(() => (pool.until += 1), 1);
    await withdrawals.confirm();
    clearInterval(chainMoves);
    expect(relay).toHaveBeenCalledOnce();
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

it("says in the offer when the relayer would also register this wallet, because its address then shows", async () => {
  expect((await offered()).withdrawals.state.offer?.registers).toBe(false);
  expect((await offered({ registers: true })).withdrawals.state.offer?.registers).toBe(true);
});

describe("paying a link", () => {
  const LINK: PaymentLink = { network: "sepolia", amount: 500n, paymentId: "0x0a", noteAddressHash: "0x0b", paymentPubKey: "0x0c", expiresAt: Date.now() / 1000 + 600 };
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
    expect(price).toHaveBeenLastCalledWith(500n, LINK);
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
