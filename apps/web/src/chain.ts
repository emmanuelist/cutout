import { createPublicClient, http } from "viem";
import { bsc } from "viem/chains";
import { DEFAULT_TIMEOUT_MS, routedFetch } from "./net/routedFetch";

export const BSC_RPC = "https://bsc-rpc.publicnode.com";

/** Reads BNB Chain through the tunnel, or not at all. */
export const bscClient = createPublicClient({
  chain: bsc,
  transport: http(BSC_RPC, { fetchFn: routedFetch, timeout: DEFAULT_TIMEOUT_MS, retryCount: 0 }),
});
