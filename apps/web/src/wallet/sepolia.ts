import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { DEFAULT_TIMEOUT_MS, routedFetch } from "../net/routedFetch";

export * from "./sepoliaPool";

export const SEPOLIA_RPC = "https://ethereum-sepolia-rpc.publicnode.com";
export const SEPOLIA_ASP_URL = "https://api-dev.0xbow.io";
/** Reads and writes Sepolia through the tunnel, or not at all. Calls made together travel together. */
export const sepoliaClient = createPublicClient({
  // A request can take several blocks to cross the mixnet, so leave room for the base fee to rise.
  chain: { ...sepolia, fees: { baseFeeMultiplier: 3 } },
  transport: http(SEPOLIA_RPC, {
    fetchFn: routedFetch,
    timeout: DEFAULT_TIMEOUT_MS,
    retryCount: 0,
    batch: { wait: 20 },
  }),
});
