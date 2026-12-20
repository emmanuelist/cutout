import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { DEFAULT_TIMEOUT_MS, routedFetch } from "../net/routedFetch";

// The Privacy Pools test deployment that the 0xbow testing relayer serves. Every address was read
// back onchain (docs/CONTEXT.md). The SDK's own built-in Sepolia table is a different deployment.
export const SEPOLIA_DEPLOYMENT = {
  entrypointAddress: "0x3191ED61Bc961667f368600caf147F08CffA2559",
  poolAddress: "0x4DECEef285a24CA05999870887C895042731D7cB",
  keystoreAddress: "0x5b8883a2F8339560d8ebFeaabf93Ce4e7056c4cA", // public contract address gitleaks:allow
  aspRegistryAddress: "0x836aCbf56832FD11492E4a4ba1BA40F6e361df66",
  relaySwapsAddress: "0x0000000000000000000000000000000000000000",
} as const;

export const SEPOLIA_RPC = "https://ethereum-sepolia-rpc.publicnode.com";
export const SEPOLIA_ASP_URL = "https://api-dev.0xbow.io";
export const SEPOLIA_RELAYER = {
  name: "0xbow testing relayer",
  url: "https://relayer-v2-testing-149184580131.us-east1.run.app",
  chainId: sepolia.id,
  chainType: "evm",
  status: "active",
  address: "0x4Ba5fF376865b370790A56276C63e7984DCFf1f7",
  processorAddress: "0x87a5BFbAd7cA6B1FF3d9E631877B5930f17C24B0",
} as const;

/** How Privacy Pools names the chain's own coin. */
export const NATIVE = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";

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
