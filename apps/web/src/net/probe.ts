import { requestLog, type RequestLog } from "./requestLog";
import { createRoutedFetch } from "./routedFetch";
import { PATIENCE_MS, tunnel, type Probe } from "./tunnel";

/** BNB Chain's public RPC. The app reads it through the tunnel; so does the tunnel's own check. */
export const BSC_RPC = "https://bsc-rpc.publicnode.com";

/** A block number, when it was read and how long the read took. */
export type BlockRead = { block: bigint; at: number; ms: number };

/**
 * The small read the tunnel sends through itself: BNB Chain's latest block number, a few bytes each
 * way. The last one read is kept for the connection panel.
 */
export class LatestBlock {
  #read: BlockRead | undefined;
  readonly #log: RequestLog;
  readonly #listeners = new Set<() => void>();

  constructor(log: RequestLog) {
    this.#log = log;
  }

  get read(): BlockRead | undefined {
    return this.#read;
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  /** Resolves when anything at all comes back: a server that refuses still shows the tunnel works. */
  readonly ask: Probe = async (via, why) => {
    const started = Date.now();
    const routed = createRoutedFetch(via, this.#log, PATIENCE_MS.busy, why === "keep-alive");
    const response = await routed(BSC_RPC, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }),
    });
    const at = Date.now();
    const answer = (await response.json().catch(() => undefined)) as { result?: unknown } | undefined;
    if (typeof answer?.result !== "string" || !/^0x[0-9a-f]+$/i.test(answer.result)) return;
    this.#read = { block: BigInt(answer.result), at, ms: at - started };
    for (const listener of this.#listeners) listener();
  };
}

export const latestBlock = new LatestBlock(requestLog);

/** Has the tunnel check each new exit with that read, and keep itself open with it. */
export function watchTunnel(): void {
  tunnel.watchWith(latestBlock.ask);
}
