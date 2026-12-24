import { describe, expect, it, vi } from "vitest";
import type { EventSnapshot, Hex } from "../sdk";
import { copiesOf, createHistory, type History, type SavedHistory } from "./networkHistory";

const copy = (generatedAt: string) => ({ generatedAt }) as EventSnapshot;
const HISTORY: History = {
  saved: () => Promise.resolve(copy("2026-12-24T10:00:00Z")),
  refreshed: () => Promise.resolve(copy("2026-12-24T11:00:00Z")),
  download: () => Promise.resolve(copy("2026-12-24T12:00:00Z")),
  newest: () => Promise.reject(new Error("not asked for")),
};
const inTurn = (history: History, since?: number) => Promise.all(copiesOf(history, since).map(async (get) => (await get())?.generatedAt));

it("tries the copy on this device, then a refreshed one, before downloading, unless an attempt has failed since it was made", async () => {
  expect(await inTurn(HISTORY)).toEqual(["2026-12-24T10:00:00Z", "2026-12-24T11:00:00Z", "2026-12-24T12:00:00Z"]);
  expect(await inTurn(HISTORY, Date.parse("2026-12-24T09:59:00Z") / 1000)).toEqual(["2026-12-24T10:00:00Z", "2026-12-24T11:00:00Z", "2026-12-24T12:00:00Z"]);
  expect(await inTurn(HISTORY, Date.parse("2026-12-24T10:01:00Z") / 1000)).toEqual([undefined, "2026-12-24T11:00:00Z", "2026-12-24T12:00:00Z"]);
  expect(await inTurn({ ...HISTORY, refreshed: () => Promise.reject(new Error("no answer")) })).toEqual(["2026-12-24T10:00:00Z", undefined, "2026-12-24T12:00:00Z"]);
  expect(await inTurn({ ...HISTORY, saved: () => Promise.reject(new Error("full")) })).toEqual([undefined, "2026-12-24T11:00:00Z", "2026-12-24T12:00:00Z"]);
});

describe("a history the service cuts short", () => {
  const CUT = "0x64";
  const row = (block: Hex) => ({ blockNumber: block, blockTimestamp: "2026-12-24T09:00:00.000Z" });
  const base = (hasMore: boolean) => ({
    snapshot: { snapshotBlockNumber: CUT, generatedAt: "2026-12-24T12:00:00Z", deposits: [], transacts: [], ragequits: [], leaves: [row("0x63")], keystoreLeaves: [] } as unknown as EventSnapshot,
    hasMore,
  });
  const setUp = (hasMore: boolean) => {
    let kept: unknown;
    let head = 0x70;
    const sources = {
      cache: { read: () => Promise.resolve(kept as SavedHistory | undefined), write: vi.fn((next: SavedHistory) => ((kept = next), Promise.resolve())) },
      service: vi.fn(() => Promise.resolve(base(hasMore))),
      since: vi.fn((from: EventSnapshot, block: bigint) =>
        Promise.resolve({ ...from, leaves: [...from.leaves, row(`0x${(block + 1n).toString(16)}`)], snapshotBlockNumber: `0x${(head++).toString(16)}`, generatedAt: "2026-12-24T13:00:00Z" } as EventSnapshot),
      ),
    };
    return { sources, history: createHistory(sources) };
  };

  it("reads what comes after the cut from the chain, and keeps the whole", async () => {
    const { sources, history } = setUp(true);
    const whole = await history.download();
    expect(sources.since).toHaveBeenCalledWith(expect.anything(), 100n);
    expect(whole.leaves.map(({ blockNumber }) => blockNumber)).toEqual(["0x63", "0x65"]);
    expect((await history.saved())?.leaves).toHaveLength(2);
  });

  it("then asks only for what comes after the cut, always from the same block, and never adds it twice", async () => {
    const { sources, history } = setUp(true);
    await history.download();
    await history.refreshed();
    const again = await history.refreshed();
    expect(sources.service).toHaveBeenCalledTimes(1);
    expect(sources.since.mock.calls.map(([, block]) => block)).toEqual([100n, 100n, 100n]);
    expect(again?.leaves).toHaveLength(2);
    expect(again?.snapshotBlockNumber).toBe("0x72");
  });

  it("keeps the long part when the chain does not answer, but never takes it for a recent whole", async () => {
    const { sources, history } = setUp(true);
    sources.since.mockRejectedValueOnce(new Error("no answer"));
    await expect(history.download()).rejects.toThrow("no answer");
    expect((await history.saved())?.generatedAt).toBe("2026-12-24T09:00:00.000Z");
    expect((await history.refreshed())?.leaves).toHaveLength(2);
    expect(sources.service).toHaveBeenCalledTimes(1);
  });

  it("asks the chain for nothing when the service sent everything", async () => {
    const { sources, history } = setUp(false);
    await history.download();
    expect(await history.refreshed()).toBeUndefined();
    expect(sources.since).not.toHaveBeenCalled();
    await history.newest();
    expect(sources.service).toHaveBeenCalledTimes(2);
  });
});
