import { describe, expect, it } from "vitest";
import type { Hex, NoteEvent } from "../sdk";
import { downloadPages, plan, type Page, type Range } from "./notePages";
import type { History } from "./recovery";

const at = "2026-12-20T10:00:00.000Z";
const hex = (n: number): Hex => `0x${n.toString(16)}`;
const deposit = (block: number | null): History["deposits"][number] => ({
  txHash: `0x${"d".repeat(64)}`, logIndex: 0, depositAddress: "0x0", outputCommitment: "0x1", depositedValue: "0x1",
  fee: "0x0", blockNumber: block === null ? null : hex(block), blockTimestamp: at, asset: "0x0",
});
const transact = (block: number, outputs: number): History["transacts"][number] => ({
  txHash: `0x${"e".repeat(64)}`, logIndex: 0, outputCommitments: Array.from({ length: outputs }, () => "0x1"), nullifierHashes: [],
  caller: "0x0", withdrawnValue: "0x1", encryptedPayload: null, blockNumber: hex(block), blockTimestamp: at, asset: "0x0",
});
const history = (snapshot: number, deposits: (number | null)[], transacts: [number, number][] = []): History => ({
  snapshotBlockNumber: hex(snapshot),
  deposits: deposits.map(deposit),
  transacts: transacts.map(([block, outputs]) => transact(block, outputs)),
  ragequits: [],
});
const event = (block: bigint): NoteEvent => ({ blockNumber: `0x${block.toString(16)}`, txHash: "0x1", hint: "0x1", ephemeralPubKey: "0x1", encryptedPayload: "0x1" });

describe("planning the note list in parts", () => {
  it("covers every block from zero to the snapshot with no gap, each part holding at most the limit", () => {
    const ranges = plan(history(100, [10, 10, 20, 30, 40], [[50, 2], [60, 1]]), 3);
    expect(ranges).toEqual([
      { from: 0n, to: 20n },
      { from: 21n, to: 40n },
      { from: 41n, to: 100n },
    ]);
  });

  it("keeps one busy block whole, even past the limit", () => {
    expect(plan(history(30, [5, 9, 9, 9]), 2)).toEqual([
      { from: 0n, to: 5n },
      { from: 6n, to: 30n },
    ]);
  });

  it("is one part for a quiet pool, and still asks to the snapshot when the history holds no row", () => {
    expect(plan(history(30, [3, 4]), 200)).toEqual([{ from: 0n, to: 30n }]);
    expect(plan(history(30, []), 200)).toEqual([{ from: 0n, to: 30n }]);
  });

  it("is the same for every wallet: it reads only the public history", () => {
    const h = history(100, [10, 20, null, 30], [[40, 3]]);
    expect(plan(h, 2)).toEqual(plan(structuredClone(h), 2));
  });
});

describe("downloading the parts", () => {
  const all = (ranges: Range[]) => ranges.flatMap(({ from, to }) => (from <= to ? [event(from)] : []));

  it("asks for every part in order, and reports each one done", async () => {
    const asked: Range[] = [];
    const done: [number, number][] = [];
    const events = await downloadPages(
      [{ from: 0n, to: 9n }, { from: 10n, to: 19n }],
      (range) => (asked.push(range), Promise.resolve({ events: all([range]), hasMore: false })),
      (n, of) => done.push([n, of]),
    );
    expect(asked).toEqual([{ from: 0n, to: 9n }, { from: 10n, to: 19n }]);
    expect(events.map((e) => e.blockNumber)).toEqual(["0x0", "0xa"]);
    expect(done).toEqual([[0, 2], [1, 2], [2, 2]]);
  });

  it("asks a failed part once more, then gives up rather than search a list with a hole", async () => {
    let calls = 0;
    const flaky = (range: Range): Promise<Page> =>
      ++calls === 1 ? Promise.reject(new Error("dropped")) : Promise.resolve({ events: all([range]), hasMore: false });
    await expect(downloadPages([{ from: 0n, to: 9n }], flaky)).resolves.toHaveLength(1);
    expect(calls).toBe(2);

    const dead = () => Promise.reject(new Error("timed out"));
    await expect(downloadPages([{ from: 0n, to: 9n }], dead)).rejects.toThrow("timed out");
  });

  it("splits a part the server answered only in part, and fails if a single block is too big", async () => {
    const asked: Range[] = [];
    const capped = (range: Range): Promise<Page> => {
      asked.push(range);
      return Promise.resolve({ events: all([range]), hasMore: range.to - range.from > 4n });
    };
    await downloadPages([{ from: 0n, to: 9n }], capped);
    expect(asked).toEqual([{ from: 0n, to: 9n }, { from: 0n, to: 4n }, { from: 5n, to: 9n }]);

    const never = () => Promise.resolve({ events: [], hasMore: true });
    await expect(downloadPages([{ from: 3n, to: 3n }], never)).rejects.toThrow(/block 3/);
  });
});
