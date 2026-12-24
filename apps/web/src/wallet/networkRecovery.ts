import { downloadClient } from "../net/downloads";
import { tunnel } from "../net/tunnel";
import { HttpASPDataProvider, type HTTPRequestOptions, type IHTTPClient } from "../sdk";
import { protocolKeysOf, type OpenWallet } from "./keys";
import { downloadPages, plan, type Page, type Range } from "./notePages";
import { linkSecrets } from "./linkSecrets";
import { Recovery, type History, type Search } from "./recovery";
import { historyOf } from "./networkHistory";
import type { Network } from "./networks";

// One part of the note list, about 130 KB, over a slow mixnet line.
const PART_TIMEOUT_MS = 120_000;
// A saved history older than this may miss a recent spend, so it is downloaded again.
const FRESH_MS = 3_600_000;

const client = downloadClient(PART_TIMEOUT_MS);

/** Keeps the service's `hasMore`, which the SDK's answer leaves out, so a cut-short part is seen. */
class Watching implements IHTTPClient {
  hasMore = false;
  async get<T>(url: string, options?: HTTPRequestOptions): Promise<T> {
    const answer = await client.get<T>(url, options);
    this.hasMore = (answer as { hasMore?: unknown } | null)?.hasMore === true;
    return answer;
  }
  post<T>(url: string, body: unknown, options?: HTTPRequestOptions): Promise<T> {
    return client.post<T>(url, body, options);
  }
  getBinary(url: string, options?: HTTPRequestOptions): Promise<Uint8Array> {
    return client.getBinary(url, options);
  }
}

async function part(network: Network, { from, to }: Range): Promise<Page> {
  const watching = new Watching();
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

export async function latestHistory(network: Network) {
  const saved = await historyOf(network).saved().catch(() => undefined);
  return saved && Date.now() - Date.parse(saved.generatedAt) < FRESH_MS ? saved : historyOf(network).download();
}

export const recoveryOn = (network: Network, { account, address, storage }: OpenWallet) =>
  new Recovery(
    {
      reachable: () => tunnel.state.phase === "open",
      notes: (history, progress) => everyNote(network, history, progress),
      history: () => latestHistory(network),
      keys: () => protocolKeysOf(account),
      links: () => linkSecrets(account, network.id),
      owner: address,
    },
    { read: () => storage.get<Search>(`${network.key}-recovery`), write: (search) => storage.set(`${network.key}-recovery`, search) },
  );
