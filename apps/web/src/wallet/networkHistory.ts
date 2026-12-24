import { parseAbi } from "viem";
import { downloadClient } from "../net/downloads";
import { snapshotCache } from "../pool/snapshotCache";
import { HttpASPDataProvider, type EventSnapshot } from "../sdk";
import { clientOf } from "./networkClients";
import type { Network } from "./networks";
import type { KeyList } from "./takeBack";

// The keys come inside the pool's whole history, about 5 MB on Sepolia (1 MB on BNB Chain). The
// Nym client cannot unpack compressed answers, and carries about 12 KB/s on a slow line.
const DOWNLOAD_TIMEOUT_MS = 900_000;
// A saved history older than this may miss something recent, so it is downloaded again.
const FRESH_MS = 3_600_000;

const registry = parseAbi(["function isKnownRoot(uint256 root) view returns (bool)"]);

export type History = { saved(): Promise<EventSnapshot | undefined>; download(): Promise<EventSnapshot> };

const histories = new Map<Network["key"], History>();

/** The pool's public history: the same for everybody, and checked against the chain again before every use. */
export function historyOf(network: Network): History {
  let history = histories.get(network.key);
  if (!history) {
    const key = `${String(network.id)}:${network.deployment.entrypointAddress}`;
    const asp = new HttpASPDataProvider({
      aspUrl: network.aspUrl,
      chainId: network.id,
      entrypointAddress: network.deployment.entrypointAddress,
      httpClient: downloadClient(DOWNLOAD_TIMEOUT_MS),
    });
    history = {
      saved: () => snapshotCache.read(key),
      download: async () => {
        const snapshot = await asp.getEventSnapshot();
        await snapshotCache.write(key, snapshot).catch(() => undefined);
        return snapshot;
      },
    };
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
  () => history.download(),
];

export async function latestHistory(network: Network) {
  const saved = await historyOf(network).saved().catch(() => undefined);
  return saved && Date.now() - Date.parse(saved.generatedAt) < FRESH_MS ? saved : historyOf(network).download();
}

/** Every registered key, from the history, accepted only if the Keystore knows its root. */
export const keyListOf = (network: Network): KeyList => ({
  saved: async () => (await historyOf(network).saved())?.keystoreLeaves,
  download: async () => (await historyOf(network).download()).keystoreLeaves,
  isKnownRoot: (root) =>
    clientOf(network).readContract({
      address: network.deployment.keystoreAddress,
      abi: registry,
      functionName: "isKnownRoot",
      args: [root],
    }),
});
