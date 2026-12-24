import type { Hex } from "viem";
import { describe, expect, it, vi } from "vitest";
import type { PendingNote } from "../sdk";
import { Deposits, FeeRose, ListUnconfirmed, ProofFailed, Refused, type DepositChain, type Journal, type Receipt, type SentTransaction } from "./deposits";

const CALL = { to: "0x01", data: "0x", value: 1n } as const;
const NOTE = { commitment: "0x2a", value: "0x5" } as unknown as PendingNote;
const DONE: Receipt = { succeeded: true, block: 7n, fee: 1n, deposited: { value: 5n, commitment: 42n } };

/** A chain that mines everything at once, unless told otherwise, and a journal that outlives a reload. */
function setup(change: Partial<DepositChain> = {}, saved: SentTransaction[] = []) {
  const disk = { saved };
  const sent: Hex[] = [];
  let nonce = 0;
  const journal: Journal = {
    read: () => Promise.resolve(disk.saved),
    // As the real one does: what is written goes through JSON.
    write: (transactions) => {
      disk.saved = JSON.parse(JSON.stringify(transactions)) as SentTransaction[];
      return Promise.resolve();
    },
  };
  const chain: DepositChain = {
    reachable: () => true,
    readAccount: () => Promise.resolve({ balance: 9n, minimum: 1n, maxFeePerGas: 1n, block: 1n }),
    sign: () => {
      nonce += 1;
      return Promise.resolve({ raw: `0xaa0${String(nonce)}`, hash: `0xbb0${String(nonce)}`, nonce });
    },
    broadcast: (raw) => {
      sent.push(raw);
      return Promise.resolve();
    },
    receipt: () => Promise.resolve(sent.length > 0 ? DONE : undefined),
    minedIn: () => Promise.resolve(undefined),
    poolRecord: () => Promise.reject(new Error("not asked")),
    settledNonce: () => Promise.resolve(0),
    prepareKeys: () => Promise.resolve([]),
    prepareDeposit: () => Promise.resolve({ call: CALL, note: NOTE }),
    prepareTakeBack: () => Promise.resolve(CALL),
    priceSend: () => Promise.reject(new Error("not asked")),
    ...change,
  };
  const options = { pollMs: 1, receiptMs: 20, exclusive: <T>(work: () => Promise<T>) => work() };
  return { disk, sent, chain, journal, deposits: new Deposits(chain, journal, options), options };
}

describe("Deposits", () => {
  it("registers the missing keys first, then deposits, and keeps the chain's receipt", async () => {
    const { deposits, disk, sent } = setup({
      prepareKeys: () =>
        Promise.resolve([
          { purpose: "keys", call: CALL },
          { purpose: "viewing-key", call: CALL },
        ]),
    });
    await deposits.deposit(5n);
    expect(deposits.state.problem).toBeUndefined();
    expect(sent).toHaveLength(3);
    expect(disk.saved.map(({ purpose, outcome }) => [purpose, outcome])).toEqual([
      ["keys", "succeeded"],
      ["viewing-key", "succeeded"],
      ["deposit", "succeeded"],
    ]);
    expect(deposits.state.receipts.get("0xbb03")).toEqual(DONE);
  });

  it("registers the keys alone when that is all that was asked, and moves no money", async () => {
    const prepareDeposit = vi.fn();
    const { deposits, disk, sent } = setup({ prepareKeys: () => Promise.resolve([{ purpose: "keys", call: CALL }]), prepareDeposit });
    await deposits.register();
    expect(deposits.state).toMatchObject({ problem: undefined, task: "register" });
    expect(sent).toHaveLength(1);
    expect(disk.saved.map(({ purpose, outcome }) => [purpose, outcome])).toEqual([["keys", "succeeded"]]);
    expect(prepareDeposit).not.toHaveBeenCalled();
  });

  it("saves the deposit and its note before sending it", async () => {
    let savedWhenSent: SentTransaction[] = [];
    const { deposits, disk } = setup({
      broadcast: () => {
        savedWhenSent = disk.saved;
        return Promise.resolve();
      },
      receipt: () => Promise.resolve(DONE),
    });
    await deposits.deposit(5n);
    expect(savedWhenSent).toMatchObject([{ purpose: "deposit", hash: "0xbb01", note: NOTE }]);
  });

  it("sends nothing when the record cannot be saved", async () => {
    const { deposits, journal, sent } = setup();
    journal.write = () => Promise.reject(new Error("full"));
    await deposits.deposit(5n);
    expect(deposits.state.problem).toBe("unsaved");
    expect(sent).toEqual([]);
    expect(deposits.open).toBeUndefined();
  });

  it("when no answer comes back, keeps the transaction and never signs a second one", async () => {
    const sign = vi.fn<DepositChain["sign"]>(() => Promise.resolve({ raw: "0xaa", hash: "0xbb", nonce: 1 }));
    const sent: Hex[] = [];
    let mined = false;
    const { deposits, disk } = setup({
      sign,
      broadcast: (raw) => {
        sent.push(raw);
        return Promise.reject(new Error("timed out"));
      },
      receipt: () => Promise.resolve(mined ? DONE : undefined),
    });
    await deposits.deposit(5n);
    expect(deposits.state.problem).toBe("unconfirmed");
    expect(disk.saved).toMatchObject([{ hash: "0xbb" }]);
    expect(disk.saved[0]?.outcome).toBeUndefined();

    // Pressing deposit again finishes the first one. It does not make another.
    mined = true;
    await deposits.deposit(5n);
    expect(deposits.state.problem).toBeUndefined();
    expect(disk.saved).toMatchObject([{ hash: "0xbb", outcome: "succeeded" }]);
    expect(sign).toHaveBeenCalledTimes(1);
    expect(new Set(sent)).toEqual(new Set(["0xaa"]));
  });

  it("finds an unfinished deposit after a reload and sends the same bytes again", async () => {
    const before: SentTransaction = { purpose: "deposit", raw: "0xaa", hash: "0xbb", nonce: 3, sentAt: 1, note: NOTE };
    const { deposits, sent } = setup({}, [before]);
    await deposits.refresh();
    expect(deposits.open).toEqual(before);
    expect(sent).toEqual([]); // looking sends nothing
    await deposits.settle();
    expect(sent).toEqual(["0xaa"]);
    expect(deposits.open).toBeUndefined();
  });

  it("knows its records without the tunnel", async () => {
    const { deposits, sent } = setup({ readAccount: () => Promise.reject(new Error("closed")) }, [
      { purpose: "deposit", raw: "0xaa", hash: "0xbb", nonce: 3, sentAt: 1, note: NOTE, outcome: "succeeded" },
    ]);
    await deposits.load();
    expect(deposits.state.transactions).toHaveLength(1);
    expect(sent).toEqual([]);
  });

  it("stops waiting at once when the tunnel drops", async () => {
    const { deposits } = setup({ reachable: () => false, receipt: () => Promise.reject(new Error("closed")) });
    const started = Date.now();
    await deposits.deposit(5n);
    expect(deposits.state.problem).toBe("unconfirmed");
    expect(Date.now() - started).toBeLessThan(15);
  });

  it("says a transaction was replaced when another took its place", async () => {
    const { deposits, sent } = setup({ settledNonce: () => Promise.resolve(4), receipt: () => Promise.resolve(undefined) }, [
      { purpose: "deposit", raw: "0xaa", hash: "0xbb", nonce: 3, sentAt: 1, note: NOTE },
    ]);
    await deposits.settle();
    expect(deposits.state.problem).toBe("replaced");
    expect(sent).toEqual([]);
  });

  it("forgets a transaction the node refused, because it will never be mined", async () => {
    const { deposits, disk } = setup({ broadcast: () => Promise.reject(new Refused("insufficient funds", true)) });
    await deposits.deposit(5n);
    expect(deposits.state.problem).toBe("lacks-funds");
    expect(disk.saved).toEqual([]);
  });

  it("does not deposit when the key registration reverted", async () => {
    const { deposits, sent } = setup({
      prepareKeys: () => Promise.resolve([{ purpose: "keys", call: CALL }]),
      receipt: () => Promise.resolve({ succeeded: false, block: 7n, fee: 1n }),
    });
    await deposits.deposit(5n);
    expect(deposits.state.problem).toBe("reverted");
    expect(sent).toHaveLength(1);
  });

  it("does not call it a deposit when the receipt records a different one", async () => {
    const { deposits } = setup({
      receipt: () => Promise.resolve({ ...DONE, deposited: { value: 5n, commitment: 1n } }),
    });
    await deposits.deposit(5n);
    expect(deposits.state.problem).toBe("mismatch");
  });

  it("sends nothing when the proof fails or the chain does not answer", async () => {
    for (const [error, problem] of [
      [new ProofFailed("late"), "proof"],
      [new Error("no answer"), "unreachable"],
    ] as const) {
      const { deposits, sent } = setup({ prepareDeposit: () => Promise.reject(error) });
      await deposits.deposit(5n);
      expect(deposits.state.problem).toBe(problem);
      expect(sent).toEqual([]);
    }
  });

  it("never signs for a place in the queue it has already used", async () => {
    const floors: number[] = [];
    const { deposits } = setup(
      {
        sign: (_call, floor) => {
          floors.push(floor);
          return Promise.resolve({ raw: "0xaa", hash: "0xbb", nonce: floor });
        },
      },
      [{ purpose: "keys", raw: "0x1", hash: "0x2", nonce: 8, sentAt: 1, outcome: "succeeded" }],
    );
    await deposits.deposit(5n);
    expect(floors).toEqual([9]);
  });
});

describe("taking a deposit back", () => {
  const made: SentTransaction = { purpose: "deposit", raw: "0x1", hash: "0xd1", nonce: 0, sentAt: 1, note: NOTE, outcome: "succeeded" };
  const BACK: Receipt = { succeeded: true, block: 9n, fee: 1n, returned: { value: 5n, commitment: 42n, to: "0x0a" } };
  const receipt = (hash: Hex) => Promise.resolve(hash === "0xd1" ? DONE : BACK);

  it("proves the saved deposit, sends once, and records which deposit came back", async () => {
    const prepareTakeBack = vi.fn<DepositChain["prepareTakeBack"]>(() => Promise.resolve(CALL));
    const { deposits, disk, sent } = setup({ prepareTakeBack, receipt }, [made]);
    await deposits.takeBack("0xd1");
    expect(deposits.state.problem).toBeUndefined();
    expect(prepareTakeBack.mock.calls[0]?.slice(0, 2)).toEqual([NOTE, "0xd1"]);
    expect(disk.saved).toMatchObject([made, { purpose: "take-back", takesBack: "0xd1", outcome: "succeeded" }]);
    expect(deposits.state.receipts.get("0xbb01")).toEqual(BACK);

    await deposits.takeBack("0xd1");
    expect(sent).toHaveLength(1);
  });

  it("takes back only what is left after a withdrawal, and checks the receipt against that", async () => {
    const made: SentTransaction = { purpose: "deposit", raw: "0xaa", hash: "0xd1", nonce: 0, sentAt: 1, note: NOTE, outcome: "succeeded" };
    const left = { commitment: "0x2b" } as unknown as PendingNote;
    const prepareTakeBack = vi.fn<DepositChain["prepareTakeBack"]>(() => Promise.resolve(CALL));
    for (const [commitment, problem] of [[43n, undefined], [42n, "mismatch"]] as const) {
      const receipt: Receipt = { succeeded: true, block: 8n, fee: 1n, returned: { value: 2n, commitment, to: "0x0a" } };
      const { deposits } = setup({ prepareTakeBack, receipt: () => Promise.resolve(receipt) }, [made]);
      await deposits.takeBack("0xd1", left);
      expect(prepareTakeBack.mock.lastCall?.[0]).toBe(left);
      expect(deposits.state.problem).toBe(problem);
    }
  });

  it("registers the keys first for money this device did not deposit, and does not ask about them otherwise", async () => {
    const prepareKeys = vi.fn<DepositChain["prepareKeys"]>(() => Promise.resolve([{ purpose: "keys", call: CALL }]));
    const paid = setup({ prepareKeys, receipt: () => Promise.resolve(BACK) });
    await paid.deposits.takeBack("0xf5", undefined, NOTE);
    expect(paid.deposits.state).toMatchObject({ problem: undefined, task: "take-back" });
    expect(paid.disk.saved.map(({ purpose, outcome }) => [purpose, outcome])).toEqual([["keys", "succeeded"], ["take-back", "succeeded"]]);
    prepareKeys.mockClear();
    await setup({ prepareKeys, receipt }, [made]).deposits.takeBack("0xd1");
    expect(prepareKeys).not.toHaveBeenCalled();
  });

  it("does not say the money is back unless the pool recorded this deposit as returned", async () => {
    for (const returned of [undefined, { value: 5n, commitment: 1n, to: "0x0a" }] as const) {
      const { deposits } = setup({ receipt: () => Promise.resolve({ ...DONE, ...(returned && { returned }) }) }, [made]);
      await deposits.takeBack("0xd1");
      expect(deposits.state).toMatchObject({ problem: "mismatch", task: "take-back" });
    }
  });

  it("can be tried again after it failed, and sends nothing for a deposit that never happened", async () => {
    let fails = true;
    const { deposits, sent } = setup(
      { receipt: (hash) => (fails && hash !== "0xd1" ? Promise.resolve({ succeeded: false, block: 9n, fee: 1n }) : receipt(hash)) },
      [made, { ...made, hash: "0xd2", outcome: "reverted" }],
    );
    await deposits.takeBack("0xd1");
    expect(deposits.state).toMatchObject({ problem: "reverted", task: "take-back" });
    fails = false;
    await deposits.takeBack("0xd1");
    expect(deposits.state.problem).toBeUndefined();
    expect(sent).toHaveLength(2);
    await deposits.takeBack("0xd2");
    expect(sent).toHaveLength(2);
  });

  it("after a lost answer, settles the same transaction instead of making a second", async () => {
    const waiting: SentTransaction = { purpose: "take-back", raw: "0xaa", hash: "0xbb", nonce: 1, sentAt: 2, takesBack: "0xd1" };
    const { deposits, disk, sent } = setup({ receipt }, [made, waiting]);
    await deposits.takeBack("0xd1");
    expect(sent.filter((raw) => raw !== "0xaa")).toEqual([]);
    expect(disk.saved[1]).toMatchObject({ hash: "0xbb", outcome: "succeeded" });
  });

  it("sends nothing when the key list is not confirmed or does not arrive", async () => {
    for (const [error, problem] of [
      [new ListUnconfirmed(), "list-unconfirmed"],
      [new Error("no answer"), "unreachable"],
    ] as const) {
      const { deposits, sent } = setup({ prepareTakeBack: () => Promise.reject(error), receipt }, [made]);
      await deposits.takeBack("0xd1");
      expect(deposits.state).toMatchObject({ problem, task: "take-back" });
      expect(sent).toEqual([]);
    }
  });
});

describe("sending from the wallet's own address", () => {
  const TO = "0x00000000000000000000000000000000000000CD";
  const offer = {
    call: { to: TO, data: "0x", value: 5n, limit: { gas: 21_000n, maxFeePerGas: 3n, maxPriorityFeePerGas: 1n } },
    maxFee: 63_000n,
    leaves: 0n,
    runsCode: false,
  } as const;
  const PAID: Receipt = { succeeded: true, block: 9n, fee: 1n, paid: { to: TO.toLowerCase() as Hex, value: 5n } };
  const priceSend = () => Promise.resolve(offer);

  it("signs nothing until the payment is confirmed, then sends exactly what was shown", async () => {
    const sign = vi.fn<DepositChain["sign"]>(() => Promise.resolve({ raw: "0xaa", hash: "0xbb", nonce: 1 }));
    const { deposits, disk, sent } = setup({ priceSend, sign, receipt: () => Promise.resolve(PAID) });
    await deposits.send();
    await deposits.priceSend(TO, "all");
    expect(deposits.state).toMatchObject({ offer, problem: undefined });
    expect(sign).not.toHaveBeenCalled();
    await deposits.send();
    expect(sign.mock.calls).toEqual([[offer.call, 0]]);
    expect(sent).toEqual(["0xaa"]);
    expect(disk.saved).toMatchObject([{ purpose: "send", sends: { to: TO, value: "0x5" }, outcome: "succeeded" }]);
    expect(deposits.state).toMatchObject({ offer: undefined, problem: undefined });
    await deposits.send();
    expect(sent).toHaveLength(1);
  });

  it("after a lost answer, pays once however often it is asked", async () => {
    const sign = vi.fn<DepositChain["sign"]>(() => Promise.resolve({ raw: "0xaa", hash: "0xbb", nonce: 1 }));
    let mined = false;
    const { deposits, sent } = setup({
      priceSend,
      sign,
      broadcast: (raw) => {
        sent.push(raw);
        return Promise.reject(new Error("timed out"));
      },
      receipt: () => Promise.resolve(mined ? PAID : undefined),
    });
    await deposits.priceSend(TO, 5n);
    await deposits.send();
    expect(deposits.state).toMatchObject({ problem: "unconfirmed", task: "send", offer: undefined });
    mined = true;
    // Asking for a new payment settles the first, and stops there.
    await deposits.priceSend(TO, 5n);
    expect(deposits.open).toBeUndefined();
    expect(deposits.state.offer).toBeUndefined();
    expect(sign).toHaveBeenCalledTimes(1);
    expect(new Set(sent)).toEqual(new Set(["0xaa"]));
  });

  it("says so when the chain recorded another amount or address", async () => {
    for (const paid of [undefined, { to: TO, value: 4n }, { to: "0x0a", value: 5n }] as const) {
      const { deposits } = setup({ priceSend, receipt: () => Promise.resolve({ succeeded: true, block: 9n, fee: 1n, ...(paid && { paid }) }) });
      await deposits.priceSend(TO, 5n);
      await deposits.send();
      expect(deposits.state.problem).toBe("mismatch");
    }
  });

  it("keeps the payment on offer only when trying it again is safe", async () => {
    for (const [error, problem, kept] of [
      [new Error("no answer"), "unreachable", true],
      [new FeeRose(), "fee-rose", false],
      [new Refused("insufficient funds", true), "lacks-funds", false],
    ] as const) {
      const { deposits, disk, sent } = setup({ priceSend, sign: () => Promise.reject(error) });
      await deposits.priceSend(TO, 5n);
      await deposits.send();
      expect(deposits.state).toMatchObject({ problem, task: "send" });
      expect(deposits.state.offer !== undefined).toBe(kept);
      expect([sent, disk.saved]).toEqual([[], []]);
    }
  });
});

// The free servers keep receipts for about 10,000 blocks: 75 minutes on BNB Chain, which then refuses to
// answer, and 33 hours on Sepolia, which then says there is none.
describe("a receipt the chain's server no longer keeps", () => {
  const unsettled: SentTransaction = { purpose: "deposit", raw: "0x1", hash: "0xd1", nonce: 3, sentAt: 1, note: NOTE };
  const made: SentTransaction = { ...unsettled, outcome: "succeeded" };
  const refused: DepositChain["receipt"] = () => Promise.reject(new Error("Archive requests require a personal token"));
  const missing: DepositChain["receipt"] = () => Promise.resolve(undefined);
  const gone = [refused, missing];
  const settledNonce = () => Promise.resolve(4);
  const minedIn = () => Promise.resolve(7n);

  it("is not needed again: it is kept with the record, and shown without the tunnel", async () => {
    const receipt = vi.fn<DepositChain["receipt"]>(() => Promise.resolve(DONE));
    const { deposits, chain, journal, options } = setup({ receipt });
    await deposits.deposit(5n);
    receipt.mockClear();
    const later = new Deposits(chain, journal, options);
    await later.load();
    expect(later.state.receipts.get("0xbb01")).toEqual(DONE);
    await later.refresh();
    expect(receipt).not.toHaveBeenCalled();
  });

  it("leaves an older record its amount, and the block the chain has it in", async () => {
    for (const receipt of gone) {
      const { deposits, disk } = setup({ receipt, minedIn }, [made]);
      await deposits.refresh();
      expect(deposits.state).toMatchObject({ accountFailed: false, receiptsFailed: false });
      expect(deposits.state.receipts.get("0xd1")).toEqual({ succeeded: true, block: 7n, deposited: DONE.deposited });
      expect(disk.saved[0]?.receipt).toBeDefined();
    }
  });

  it("does not pass for an unread balance when only the receipt goes unanswered", async () => {
    const silent = () => Promise.reject(new Error("no answer"));
    const { deposits } = setup({ receipt: silent, minedIn: silent }, [made]);
    await deposits.refresh();
    expect(deposits.state).toMatchObject({ accountFailed: false, receiptsFailed: true, account: { balance: 9n } });
  });

  it("settles a deposit from the pool's public record, and sends nothing", async () => {
    for (const receipt of gone) {
      const poolRecord = vi.fn<DepositChain["poolRecord"]>(() => Promise.resolve({ succeeded: true, deposited: { value: 5n, commitment: 42n } }));
      const { deposits, disk, sent } = setup({ receipt, minedIn, settledNonce, poolRecord }, [unsettled]);
      await deposits.settle();
      expect(deposits.state.problem).toBeUndefined();
      expect(poolRecord.mock.calls).toEqual([["0xd1", 7n]]);
      expect(disk.saved).toMatchObject([{ hash: "0xd1", outcome: "succeeded" }]);
      expect(deposits.state.receipts.get("0xd1")).toEqual({ succeeded: true, block: 7n, deposited: DONE.deposited });
      expect(sent).toEqual([]);
    }
  });

  it("does not count a deposit the pool's record does not have, and keeps asking when the record does not answer", async () => {
    for (const [poolRecord, problem, outcome] of [
      [() => Promise.resolve({ succeeded: false }), "reverted", "reverted"],
      [() => Promise.reject(new Error("the record does not reach that block yet")), "unconfirmed", undefined],
    ] as const) {
      const { deposits, disk } = setup({ receipt: refused, minedIn, settledNonce, poolRecord }, [unsettled]);
      await deposits.settle();
      expect(deposits.state.problem).toBe(problem);
      expect(disk.saved[0]?.outcome).toBe(outcome);
    }
  });

  it("settles a key registration from the keys that are still missing", async () => {
    const keys: SentTransaction = { purpose: "keys", raw: "0x1", hash: "0xd1", nonce: 3, sentAt: 1 };
    for (const [left, outcome] of [["viewing-key", "succeeded"], ["keys", "reverted"]] as const) {
      const prepareKeys = () => Promise.resolve([{ purpose: left, call: CALL }]);
      const { deposits, disk } = setup({ receipt: missing, minedIn, settledNonce, prepareKeys }, [keys]);
      await deposits.settle();
      expect(disk.saved[0]?.outcome).toBe(outcome);
    }
  });

  it("settles a payment to a plain address, which cannot refuse it, and says when it cannot tell", async () => {
    const paid = { to: "0x0c", value: "0x5" } as const;
    for (const [sends, problem, outcome] of [
      [{ ...paid, plain: true }, undefined, "succeeded"],
      [paid, "unread", "unread"],
    ] as const) {
      const { deposits, disk } = setup({ receipt: refused, minedIn, settledNonce }, [
        { purpose: "send", raw: "0x1", hash: "0xd1", nonce: 3, sentAt: 1, sends },
      ]);
      await deposits.settle();
      expect(deposits.state.problem).toBe(problem);
      expect(disk.saved[0]?.outcome).toBe(outcome);
      expect(deposits.open).toBeUndefined(); // the wallet can go on
    }
  });
});
