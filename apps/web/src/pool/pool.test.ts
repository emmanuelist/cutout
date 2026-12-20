import { beforeAll, describe, expect, it, vi } from "vitest";
import { BSC_DEPLOYMENT } from "../bsc";
import { RoutedHttpClient } from "../net/sdkHttpClient";
import { HttpASPDataProvider, type EventSnapshot } from "../sdk";
import { MAX_BLOCKS_BEHIND, Pool, type ChainCheck, type PoolSources } from "./poolState";
import fixture from "./snapshot.fixture.json";
import { buildTrees, SnapshotUnreadable } from "./trees";

// The first 20 pool leaves and 13 keystore leaves from BNB Chain, as the approval service sent
// them on 2026-12-20. Each row carries the root the contract emitted after that insertion.
// They pass through the SDK's own reader, as in the app.
const read = (body: unknown) =>
  new HttpASPDataProvider({
    aspUrl: "https://asp.example",
    chainId: 56,
    entrypointAddress: BSC_DEPLOYMENT.entrypointAddress,
    httpClient: new RoutedHttpClient(() => Promise.resolve(Response.json(body))),
  }).getEventSnapshot();
const snapshot: EventSnapshot = await read(fixture);
const rootAfter = (rows: { root: string }[], index: number) => BigInt(rows[index]?.root ?? 0);

describe("rebuilding the trees", () => {
  it("gets the roots the contracts emitted", async () => {
    const trees = await buildTrees(snapshot, 56);
    expect(trees.state.leaves).toHaveLength(20);
    expect(BigInt(trees.state.root)).toBe(rootAfter(fixture.leaves, 19));
    expect(BigInt(trees.keystore.root)).toBe(rootAfter(fixture.keystoreLeaves, 12));
  });

  it("gets a different root when one leaf is changed, whatever root the snapshot claims", async () => {
    const leaves = snapshot.leaves.map((row, i) => (i === 7 ? { ...row, leaf: "0x1234" as const } : row));
    const trees = await buildTrees({ ...snapshot, leaves }, 56);
    expect(BigInt(trees.state.root)).not.toBe(rootAfter(fixture.leaves, 19));
  });

  it("refuses a missing leaf, a malformed leaf, no leaves and another chain", async () => {
    const without = { ...snapshot, leaves: snapshot.leaves.filter((_, i) => i !== 7) };
    const broken = structuredClone(fixture);
    if (broken.leaves[3]) broken.leaves[3].leaf = "not a number";
    await expect(buildTrees(without, 56)).rejects.toBeInstanceOf(SnapshotUnreadable);
    await expect(buildTrees(await read(broken), 56)).rejects.toBeInstanceOf(
      SnapshotUnreadable,
    );
    await expect(buildTrees({ ...snapshot, keystoreLeaves: [] }, 56)).rejects.toBeInstanceOf(SnapshotUnreadable);
    await expect(buildTrees(snapshot, 1)).rejects.toBeInstanceOf(SnapshotUnreadable);
  });
});

describe("loading the pool", () => {
  const toBlock = BigInt(snapshot.snapshotBlockNumber);
  const confirmed: ChainCheck = { stateKnown: true, keystoreKnown: true, block: toBlock + 10n };
  let trees: Awaited<ReturnType<typeof buildTrees>>;
  beforeAll(async () => {
    trees = await buildTrees(snapshot, 56);
  });

  function setup(over: Partial<PoolSources> = {}, saved?: EventSnapshot) {
    const store = new Map(saved ? [["bsc", saved]] : []);
    const download = vi.fn(() => Promise.resolve(snapshot));
    const sources: PoolSources = {
      key: "bsc",
      download,
      build: () => Promise.resolve(trees),
      check: () => Promise.resolve(confirmed),
      cache: {
        read: (key) => Promise.resolve(store.get(key)),
        write: (key, value) => {
          store.set(key, value);
          return Promise.resolve();
        },
      },
      ...over,
    };
    return { pool: new Pool(() => Promise.resolve(sources)), download, store };
  }

  it("downloads, checks, then saves", async () => {
    const { pool, store } = setup();
    const steps: string[] = [];
    pool.subscribe(() => {
      steps.push(pool.state.phase === "loading" ? pool.state.step : pool.state.phase);
    });
    await pool.load();
    expect(steps).toEqual(["starting", "checking", "downloading", "checking", "ready"]);
    expect(pool.state).toMatchObject({ phase: "ready", pool: { toBlock, source: "downloaded" } });
    expect(store.get("bsc")).toBe(snapshot);
  });

  it("uses a recent saved copy, but still checks it onchain", async () => {
    const check = vi.fn(() => Promise.resolve(confirmed));
    const { pool, download } = setup({ check }, snapshot);
    await pool.load();
    expect(pool.state).toMatchObject({ phase: "ready", pool: { source: "saved" } });
    expect(check).toHaveBeenCalledOnce();
    expect(download).not.toHaveBeenCalled();
  });

  it("replaces a saved copy the contracts refuse", async () => {
    const check = vi
      .fn<PoolSources["check"]>()
      .mockResolvedValueOnce({ ...confirmed, stateKnown: false })
      .mockResolvedValue(confirmed);
    const { pool, download } = setup({ check }, snapshot);
    await pool.load();
    expect(download).toHaveBeenCalledOnce();
    expect(pool.state).toMatchObject({ phase: "ready", pool: { source: "downloaded" } });
  });

  const down = () => Promise.reject(new Error("down"));
  it.each<[string, Partial<PoolSources>]>([
    ["unreachable", { download: down }],
    ["unreadable", { build: down }],
    ["unchecked", { check: down }],
    ["refused", { check: () => Promise.resolve({ ...confirmed, stateKnown: false }) }],
    ["refused", { check: () => Promise.resolve({ ...confirmed, keystoreKnown: false }) }],
    ["stale", { check: () => Promise.resolve({ ...confirmed, block: toBlock + MAX_BLOCKS_BEHIND + 1n }) }],
    ["stale", { check: () => Promise.resolve({ ...confirmed, block: toBlock - 1_000n }) }],
  ])("never becomes ready or saves when %s", async (reason, over) => {
    const { pool, store } = setup(over);
    await pool.load();
    expect(pool.state).toEqual({ phase: "failed", reason });
    expect(store.size).toBe(0);
  });

  it("does not download again when only the chain is silent", async () => {
    const { pool, download } = setup({ check: down }, snapshot);
    await pool.load();
    expect(pool.state).toEqual({ phase: "failed", reason: "unchecked" });
    expect(download).not.toHaveBeenCalled();
  });

  it("works when nothing can be saved on this device", async () => {
    const { pool } = setup({ cache: { read: down, write: down } });
    await pool.load();
    expect(pool.state.phase).toBe("ready");
  });

  it("recovers on a second try", async () => {
    const download = vi.fn<PoolSources["download"]>().mockRejectedValueOnce(new Error("down")).mockResolvedValue(snapshot);
    const { pool } = setup({ download });
    await pool.load();
    expect(pool.state.phase).toBe("failed");
    await pool.load();
    expect(pool.state.phase).toBe("ready");
  });
});
