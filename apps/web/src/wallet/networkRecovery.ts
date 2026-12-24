import { downloadClient } from "../net/downloads";
import { tunnel } from "../net/tunnel";
import { HttpASPDataProvider } from "../sdk";
import { protocolKeysOf, type OpenWallet } from "./keys";
import { downloadPages, plan, type Page, type Range } from "./notePages";
import { linkSecrets } from "./linkSecrets";
import { Recovery, type History, type Search } from "./recovery";
import { latestHistory } from "./networkHistory";
import type { Network } from "./networks";
import { Watching } from "./watching";

// One part of the note list, about 130 KB, over a slow mixnet line.
const PART_TIMEOUT_MS = 120_000;

const client = downloadClient(PART_TIMEOUT_MS);

async function part(network: Network, { from, to }: Range): Promise<Page> {
  const watching = new Watching(client);
  const asp = new HttpASPDataProvider({
    aspUrl: network.aspUrl,
    chainId: network.id,
    entrypointAddress: network.deployment.entrypointAddress,
    httpClient: watching,
  });
  const { events } = await asp.getNoteEvents(`0x${from.toString(16)}`, `0x${to.toString(16)}`);
  return { events, hasMore: watching.hasMore };
}

/** Every part from block zero, planned from the public history: the same for every wallet. */
export const everyNote = (network: Network, history: History, progress: (done: number, of: number) => void) =>
  downloadPages(plan(history), (range) => part(network, range), progress);

export const recoveryOn = (network: Network, { account, address, storage }: OpenWallet) =>
  new Recovery(
    {
      reachable: () => tunnel.state.phase === "open",
      notes: (history, progress) => everyNote(network, history, progress),
      history: () => latestHistory(network),
      keys: () => protocolKeysOf(account),
      links: () => linkSecrets(account, network.id),
      owner: address,
      network,
    },
    { read: () => storage.get<Search>(`${network.key}-recovery`), write: (search) => storage.set(`${network.key}-recovery`, search) },
  );
