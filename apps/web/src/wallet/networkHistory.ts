import { parseAbi } from "viem";
import { downloadClient } from "../net/downloads";
import { snapshotCache } from "../pool/snapshotCache";
import { HttpASPDataProvider, type EventSnapshot, type Hex } from "../sdk";
import { clientOf, logsOf } from "./networkClients";
import type { Network } from "./networks";
import { poolChanges, withChanges, type Change } from "./poolChanges";
import type { KeyList } from "./takeBack";
import { Watching } from "./watching";

// The keys come inside the pool's whole history, about 5 MB on Sepolia (1 MB on BNB Chain). The
// Nym client cannot unpack compressed answers, and carries about 12 KB/s on a slow line.
const DOWNLOAD_TIMEOUT_MS = 900_000;
// A saved history older than this may miss something recent, so it is downloaded again.
const FRESH_MS = 3_600_000;
const PARTS_AT_ONCE = 4;

const registry = parseAbi(["function isKnownRoot(uint256 root) view returns (bool)"]);

/**
 * The pool's history as kept here. The service sends the first 5,000 leaves and then stops (seen on Sepolia on
 * 2026-12-24, when the pool passed that number). `cutAt` is the last block it sent whole, the same for everybody.
 */
export type SavedHistory = EventSnapshot & { cutAt?: Hex };
export type History = {
  saved(): Promise<SavedHistory | undefined>;
  /** For a history the service cuts short: the part kept here, with everything since read from the chain again. */
  refreshed(): Promise<EventSnapshot | undefined>;
  download(): Promise<EventSnapshot>;
  /** The quickest way to a history that is right up to now. */
  newest(): Promise<EventSnapshot>;
};
export type HistorySources = {
  cache: { read: () => Promise<SavedHistory | undefined>; write: (history: SavedHistory) => Promise<void> };
  service: () => Promise<{ snapshot: EventSnapshot; hasMore: boolean }>;
  /** Adds what the chain recorded after this block. The question holds that block and nothing of this wallet's. */
  since: (history: EventSnapshot, block: bigint) => Promise<EventSnapshot>;
};

export function createHistory({ cache, service, since }: HistorySources): History {
  const keep = (history: SavedHistory) => cache.write(history).catch(() => undefined);
  const complete = async (start: EventSnapshot, cutAt: Hex) => {
    const whole = { ...(await since(start, BigInt(cutAt))), cutAt };
    await keep(whole);
    return whole;
  };
  const history: History = {
    saved: () => cache.read(),
    async refreshed() {
      const saved = await cache.read().catch(() => undefined);
      return saved?.cutAt ? complete(upTo(saved, BigInt(saved.cutAt)), saved.cutAt) : undefined;
    },
    async download() {
      const { snapshot, hasMore } = await service();
      if (!hasMore) {
        await keep(snapshot);
        return snapshot;
      }
      const cutAt = snapshot.snapshotBlockNumber;
      // Kept at once, dated by its last row, so that a failure below costs minutes only the first time.
      await keep({ ...snapshot, generatedAt: snapshot.leaves.at(-1)?.blockTimestamp ?? new Date(0).toISOString(), cutAt });
      return complete(snapshot, cutAt);
    },
    newest: async () => (await history.refreshed().catch(() => undefined)) ?? history.download(),
  };
  return history;
}

/** Without the rows read from the chain, which are read again. */
function upTo(history: EventSnapshot, block: bigint): EventSnapshot {
  const early = <T extends { blockNumber: Hex | null }>(rows: T[]) => rows.filter(({ blockNumber }) => !blockNumber || BigInt(blockNumber) <= block);
  return {
    ...history,
    deposits: early(history.deposits),
    transacts: early(history.transacts),
    ragequits: early(history.ragequits),
    leaves: early(history.leaves),
    keystoreLeaves: early(history.keystoreLeaves),
  };
}

/** Reads the chain's own events in parts the servers accept, a few at a time. A part that fails is asked for once more. */
async function sinceOnChain(network: Network, history: EventSnapshot, block: bigint): Promise<EventSnapshot> {
  const client = logsOf(network);
  const { poolAddress, keystoreAddress } = network.deployment;
  const { number, timestamp } = await client.getBlock();
  const starts: bigint[] = [];
  for (let from = block + 1n; from <= number; from += network.logRange) starts.push(from);
  const part = (fromBlock: bigint) =>
    client.getLogs({
      address: [poolAddress, keystoreAddress],
      events: poolChanges,
      strict: true,
      fromBlock,
      toBlock: fromBlock + network.logRange - 1n < number ? fromBlock + network.logRange - 1n : number,
    });
  const changes: Change[] = [];
  for (let next = 0; next < starts.length; next += PARTS_AT_ONCE) {
    const parts = await Promise.all(starts.slice(next, next + PARTS_AT_ONCE).map((from) => part(from).catch(() => part(from))));
    changes.push(...parts.flat());
  }
  return withChanges(history, changes, { number, timestamp }, network.deployment);
}

const histories = new Map<Network["key"], History>();

/** The pool's public history: the same for everybody, and checked against the chain again before every use. */
export function historyOf(network: Network): History {
  let history = histories.get(network.key);
  if (!history) {
    const key = `${String(network.id)}:${network.deployment.entrypointAddress}`;
    history = createHistory({
      cache: { read: () => snapshotCache.read(key), write: (whole) => snapshotCache.write(key, whole) },
      async service() {
        const watching = new Watching(downloadClient(DOWNLOAD_TIMEOUT_MS));
        const asp = new HttpASPDataProvider({
          aspUrl: network.aspUrl,
          chainId: network.id,
          entrypointAddress: network.deployment.entrypointAddress,
          httpClient: watching,
        });
        return { snapshot: await asp.getEventSnapshot(), hasMore: watching.hasMore };
      },
      since: (start, block) => sinceOnChain(network, start, block),
    });
    histories.set(network.key, history);
  }
  return history;
}

/** The copies to try, in turn. The one on this device is left out when it was made before `since`, in seconds. */
export const copiesOf = (history: History, since = 0): (() => Promise<EventSnapshot | undefined>)[] => [
  async () => {
    const saved = await history.saved().catch(() => undefined);
    return saved && Date.parse(saved.generatedAt) / 1000 > since ? saved : undefined;
  },
  () => history.refreshed().catch(() => undefined),
  () => history.download(),
];

export async function latestHistory(network: Network) {
  const saved = await historyOf(network).saved().catch(() => undefined);
  return saved && Date.now() - Date.parse(saved.generatedAt) < FRESH_MS ? saved : historyOf(network).newest();
}

/** Every registered key, from the history, accepted only if the Keystore knows its root. */
export const keyListOf = (network: Network): KeyList => ({
  saved: async () => (await historyOf(network).saved())?.keystoreLeaves,
  refreshed: async () => (await historyOf(network).refreshed())?.keystoreLeaves,
  download: async () => (await historyOf(network).download()).keystoreLeaves,
  isKnownRoot: (root) =>
    clientOf(network).readContract({
      address: network.deployment.keystoreAddress,
      abi: registry,
      functionName: "isKnownRoot",
      args: [root],
    }),
});
