import { sepolia } from "viem/chains";
import { downloadClient } from "../net/downloads";
import { tunnel } from "../net/tunnel";
import { HttpASPDataProvider, type HTTPRequestOptions, type IHTTPClient } from "../sdk";
import { protocolKeysOf, type OpenWallet } from "./keys";
import { downloadPages, plan, type Page, type Range } from "./notePages";
import { Recovery, type Search } from "./recovery";
import { SEPOLIA_ASP_URL, SEPOLIA_DEPLOYMENT } from "./sepolia";
import { sepoliaHistory } from "./sepoliaKeyList";

// One part of the note list, about 130 KB, over a slow mixnet line.
const PART_TIMEOUT_MS = 120_000;
const JOURNAL = "sepolia-recovery";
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

async function part({ from, to }: Range): Promise<Page> {
  const watching = new Watching();
  const asp = new HttpASPDataProvider({
    aspUrl: SEPOLIA_ASP_URL,
    chainId: sepolia.id,
    entrypointAddress: SEPOLIA_DEPLOYMENT.entrypointAddress,
    httpClient: watching,
  });
  const { events } = await asp.getNoteEvents(`0x${from.toString(16)}`, `0x${to.toString(16)}`);
  return { events, hasMore: watching.hasMore };
}

export const sepoliaRecovery = ({ account, address, storage }: OpenWallet) =>
  new Recovery(
    {
      reachable: () => tunnel.state.phase === "open",
      // Every part from block zero, planned from the public history: the same for every wallet.
      notes: (history, progress) => downloadPages(plan(history), part, progress),
      history: async () => {
        const saved = await sepoliaHistory.saved().catch(() => undefined);
        return saved && Date.now() - Date.parse(saved.generatedAt) < FRESH_MS ? saved : sepoliaHistory.download();
      },
      keys: () => protocolKeysOf(account),
      owner: address,
    },
    { read: () => storage.get<Search>(JOURNAL), write: (search) => storage.set(JOURNAL, search) },
  );
