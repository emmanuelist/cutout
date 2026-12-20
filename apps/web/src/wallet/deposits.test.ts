import type { Hex } from "viem";
import { describe, expect, it, vi } from "vitest";
import type { PendingNote } from "../sdk";
import { Deposits, ListUnconfirmed, ProofFailed, Refused, type DepositChain, type Journal, type Receipt, type SentTransaction } from "./deposits";

const CALL = { to: "0x01", data: "0x", value: 1n } as const;
const NOTE = { commitment: "0x2a" } as unknown as PendingNote;
const DONE: Receipt = { succeeded: true, block: 7n, fee: 1n, deposited: { value: 5n, commitment: 42n } };

/** A chain that mines everything at once, unless told otherwise, and a journal that outlives a reload. */
function setup(change: Partial<DepositChain> = {}, saved: SentTransaction[] = []) {
  const disk = { saved };
  const sent: Hex[] = [];
  let nonce = 0;
  const journal: Journal = {
    read: () => Promise.resolve(disk.saved),
    write: (transactions) => {
      disk.saved = transactions;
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
    settledNonce: () => Promise.resolve(0),
    prepareKeys: () => Promise.resolve([]),
    prepareDeposit: () => Promise.resolve({ call: CALL, note: NOTE }),
    prepareTakeBack: () => Promise.resolve(CALL),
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
