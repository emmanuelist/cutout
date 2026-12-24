import { parseAbi, toHex, type Hex } from "viem";
import { tunnel } from "../net/tunnel";
import { decodeNoteData, type NoteEvent } from "../sdk";
import type { OpenWallet } from "./keys";
import { Links, type LinksSaved, type Published } from "./links";
import { linkSecrets, type LinkSecrets } from "./linkSecrets";
import { clientOf } from "./networkClients";
import type { Network } from "./networks";
import { latestHistory } from "./networkHistory";
import { everyNote } from "./networkRecovery";
import type { History } from "./recovery";

// As in IPoolVault.sol.
export const poolNotes = parseAbi([
  "event Note(bytes32 indexed hint, bytes data)",
  "event Transacted(uint256[] outputCommitments, uint256[] nullifierHashes, address indexed asset, uint256 withdrawnValue, address indexed caller)",
]);

export function linksOn(network: Network, { account, storage }: OpenWallet) {
  const rpc = clientOf(network);
  let secrets: Promise<LinkSecrets> | undefined;
  return new Links(
    network.key,
    {
      reachable: () => tunnel.state.phase === "open",
      secrets: () => (secrets ??= linkSecrets(account, network.id)),
      // The same blocks and the same two events for everybody, so asking does not say which payment is awaited.
      async recent() {
        const { number: upTo } = await rpc.getBlock();
        const from = upTo > network.logRange ? upTo - network.logRange : 0n;
        const [first, logs] = await Promise.all([
          rpc.getBlock({ blockNumber: from }),
          rpc.getLogs({ address: network.deployment.poolAddress, events: poolNotes, strict: true, fromBlock: from, toBlock: upTo }),
        ]);
        return { ...published(logs), from, upTo, since: Number(first.timestamp) * 1000 };
      },
      async all(progress) {
        const history = await latestHistory(network);
        return { ...publishedInHistory(await everyNote(network, history, progress), history), upTo: BigInt(history.snapshotBlockNumber) };
      },
    },
    {
      read: () => storage.get<LinksSaved>(`${network.key}-links`),
      write: (saved) => storage.set(`${network.key}-links`, saved),
    },
  );
}

type Log = { transactionHash: Hex; blockNumber: bigint } & (
  | { eventName: "Note"; args: { hint: Hex; data: Hex } }
  | { eventName: "Transacted"; args: { outputCommitments: readonly bigint[] } }
);

export function published(logs: readonly Log[]): Published {
  const events: NoteEvent[] = [];
  const recorded = new Map<bigint, { hash: Hex; block: Hex }>();
  for (const { transactionHash, blockNumber, ...log } of logs) {
    const block = toHex(blockNumber);
    if (log.eventName === "Transacted") {
      for (const output of log.args.outputCommitments) recorded.set(output, { hash: transactionHash, block });
      continue;
    }
    try {
      events.push({ blockNumber: block, txHash: transactionHash, hint: log.args.hint, ...decodeNoteData(log.args.data) });
    } catch {
      // Too short to hold a note. The text is the sender's own, and nothing checks it onchain.
    }
  }
  return { events, recorded };
}

export function publishedInHistory(events: NoteEvent[], { transacts }: Pick<History, "transacts">): Published {
  const recorded = new Map<bigint, { hash: Hex; block: Hex }>();
  for (const { txHash, blockNumber, outputCommitments } of transacts) {
    if (!txHash || !blockNumber) continue;
    for (const output of outputCommitments) recorded.set(BigInt(output), { hash: txHash, block: blockNumber });
  }
  return { events, recorded };
}
