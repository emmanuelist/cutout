import { requestLog } from "./requestLog";
import { createRoutedFetch } from "./routedFetch";
import { PROBE_MS, tunnel } from "./tunnel";

/** BNB Chain's public RPC. The app reads it through the tunnel; so does the tunnel's own check. */
export const BSC_RPC = "https://bsc-rpc.publicnode.com";

const routed = createRoutedFetch(tunnel, requestLog, PROBE_MS);

/** Reads BNB Chain's latest block number through the tunnel: a few bytes each way. */
export async function readLatestBlock(): Promise<void> {
  const response = await routed(BSC_RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }),
  });
  const answer = (await response.json()) as { result?: unknown };
  if (!response.ok || typeof answer.result !== "string") throw new Error("no block number");
}

/** Lets the tunnel test itself with that read when it has gone quiet. */
export function watchTunnel(): void {
  tunnel.watchWith(readLatestBlock);
}
