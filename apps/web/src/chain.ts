import { createPublicClient, http } from "viem";
import { bsc } from "viem/chains";
import { BSC_RPC } from "./net/probe";
import { DEFAULT_TIMEOUT_MS, routedFetch } from "./net/routedFetch";

export { BSC_RPC };

/** Reads and writes BNB Chain through the tunnel, or not at all. */
export const bscClient = createPublicClient({
  chain: bsc,
  // Calls made together travel together: one trip through the mixnet. The RPC accepts batches (2026-12-21).
  transport: http(BSC_RPC, { fetchFn: routedFetch, timeout: DEFAULT_TIMEOUT_MS, retryCount: 0, batch: { wait: 20 } }),
});
