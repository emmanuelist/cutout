import type { EventSnapshot } from "../sdk";
import type { SnapshotCache } from "./snapshotCache";
import type { Trees } from "./trees";

/** The public BNB Chain RPC serves about 10,000 blocks of logs, so anything newer than the
 *  snapshot can still be read if it is at most this far behind (about an hour). */
export const MAX_BLOCKS_BEHIND = 8_000n;
/** RPC nodes lag each other a little. A snapshot further ahead of the chain than this is wrong. */
const MAX_BLOCKS_AHEAD = 200n;

export type VerifiedPool = {
  snapshot: EventSnapshot;
  trees: Trees;
  /** The snapshot covers the chain up to this block. */
  toBlock: bigint;
  /** The block at which both contracts confirmed the roots. */
  checkedAt: bigint;
  source: "downloaded" | "saved";
};

export type PoolFailure =
  /** The approval service did not deliver the snapshot. */
  | "unreachable"
  /** It delivered something incomplete or malformed. */
  | "unreadable"
  /** BNB Chain did not answer the check. */
  | "unchecked"
  /** A contract does not know the root we computed. */
  | "refused"
  /** The snapshot is too far from the chain's current block. */
  | "stale"
  /** Our own code did not download. */
  | "unstarted";

export type PoolState =
  | { phase: "idle" }
  | { phase: "loading"; step: "starting" | "downloading" | "checking"; startedAt: number }
  | { phase: "ready"; pool: VerifiedPool }
  | { phase: "failed"; reason: PoolFailure };

export type ChainCheck = { stateKnown: boolean; keystoreKnown: boolean; block: bigint };

export type PoolSources = {
  key: string;
  download(): Promise<EventSnapshot>;
  build(snapshot: EventSnapshot): Promise<Trees>;
  /** Asks both contracts whether they know these roots. */
  check(trees: Trees): Promise<ChainCheck>;
  cache: SnapshotCache;
};

class Failure extends Error {
  readonly reason: PoolFailure;
  constructor(reason: PoolFailure, cause?: unknown) {
    super(reason, { cause });
    this.reason = reason;
  }
}

const orFail = <T>(work: Promise<T>, reason: PoolFailure): Promise<T> =>
  work.catch((cause: unknown) => {
    throw new Failure(reason, cause);
  });

/** The pool's public history, usable only once both of its trees are confirmed onchain. */
export class Pool {
  #state: PoolState = { phase: "idle" };
  readonly #listeners = new Set<() => void>();
  readonly #sources: () => Promise<PoolSources>;

  /** The sources load on first use, because they bring the SDK with them. */
  constructor(sources: () => Promise<PoolSources>) {
    this.#sources = sources;
  }

  get state(): PoolState {
    return this.#state;
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  /** Uses the saved snapshot if it is recent enough, otherwise downloads a new one. */
  async load(): Promise<void> {
    if (this.#state.phase === "loading") return;
    const startedAt = Date.now();
    const step = (name: "starting" | "downloading" | "checking") => {
      this.#set({ phase: "loading", step: name, startedAt });
    };
    step("starting");
    try {
      const sources = await orFail(this.#sources(), "unstarted");
      step("checking");
      const saved = await sources.cache.read(sources.key).catch(() => undefined);
      const pool = saved && (await this.#useSaved(sources, saved));
      if (pool) {
        this.#set({ phase: "ready", pool });
        return;
      }
      step("downloading");
      const snapshot = await orFail(sources.download(), "unreachable");
      step("checking");
      const fresh = await verify(sources, snapshot, "downloaded");
      this.#set({ phase: "ready", pool: fresh });
      // Saving can fail (private windows, full disk). The next visit then downloads it again.
      await sources.cache.write(sources.key, snapshot).catch(() => undefined);
    } catch (error) {
      this.#set({ phase: "failed", reason: error instanceof Failure ? error.reason : "unreadable" });
    }
  }

  /** A saved snapshot that fails for its own reasons is replaced. If the chain is silent, we stop. */
  async #useSaved(sources: PoolSources, saved: EventSnapshot): Promise<VerifiedPool | undefined> {
    try {
      return await verify(sources, saved, "saved");
    } catch (error) {
      if (error instanceof Failure && error.reason === "unchecked") throw error;
      return undefined;
    }
  }

  #set(state: PoolState) {
    this.#state = state;
    for (const listener of this.#listeners) listener();
  }
}

async function verify(
  sources: PoolSources,
  snapshot: EventSnapshot,
  source: VerifiedPool["source"],
): Promise<VerifiedPool> {
  const trees = await orFail(sources.build(snapshot), "unreadable");
  const { stateKnown, keystoreKnown, block } = await orFail(sources.check(trees), "unchecked");
  if (!stateKnown || !keystoreKnown) throw new Failure("refused");
  const toBlock = BigInt(snapshot.snapshotBlockNumber);
  if (block - toBlock > MAX_BLOCKS_BEHIND || toBlock - block > MAX_BLOCKS_AHEAD) throw new Failure("stale");
  return { snapshot, trees, toBlock, checkedAt: block, source };
}

/** The app's one pool. */
export const pool = new Pool(async () => (await import("./bscSources")).bscSources);
