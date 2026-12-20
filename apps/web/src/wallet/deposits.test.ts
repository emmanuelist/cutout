import type { Hex } from "viem";
import { describe, expect, it, vi } from "vitest";
import type { PendingNote } from "../sdk";
import { Deposits, ProofFailed, Refused, type DepositChain, type Journal, type Receipt, type SentTransaction } from "./deposits";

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
