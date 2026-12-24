import { createPublicClient, http, type PublicClient } from "viem";
import { sepolia } from "viem/chains";
import { bscClient } from "../chain";
import { DEFAULT_TIMEOUT_MS, routedFetch } from "../net/routedFetch";
import { SEPOLIA, type Network } from "./networks";

const sepoliaClient = createPublicClient({
  // A request can take several blocks to cross the mixnet, so leave room for the base fee to rise.
  chain: { ...sepolia, fees: { baseFeeMultiplier: 3 } },
  // Calls made together travel together: one trip through the mixnet.
  transport: http(SEPOLIA.rpc, { fetchFn: routedFetch, timeout: DEFAULT_TIMEOUT_MS, retryCount: 0, batch: { wait: 20 } }),
});

/**
 * Reads and writes the network through the tunnel, or not at all. Kept apart from the network
 * list so that the wallet's first screen does not carry the RPC code. On BNB Chain the base fee is
 * 0 and the price is the tip alone, about 0.05 gwei (2026-12-21).
 */
export const clientOf = (network: Network): PublicClient => (network.key === "bsc" ? bscClient : sepoliaClient);

// No batching here: each part of the pool's history is large enough to travel alone.
const sepoliaLogs = createPublicClient({ chain: sepolia, transport: http(SEPOLIA.logsRpc, { fetchFn: routedFetch, timeout: DEFAULT_TIMEOUT_MS, retryCount: 0 }) });

/** Where old events are read. The usual free servers keep about the last 10,000 blocks of them. */
export const logsOf = (network: Network): PublicClient => (network.logsRpc ? sepoliaLogs : clientOf(network));
