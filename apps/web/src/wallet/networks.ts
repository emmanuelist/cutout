import { isAddressEqual, type Address } from "viem";
import { BSC_DEPLOYMENT, ASP_URL } from "../bsc";

/** How Privacy Pools names the chain's own coin. */
export const NATIVE = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE" as const;

type Deployment = {
  entrypointAddress: Address;
  poolAddress: Address;
  keystoreAddress: Address;
  aspRegistryAddress: Address;
  relaySwapsAddress: Address;
};
type Relayer = {
  name: string;
  url: string;
  chainId: number;
  chainType: "evm";
  status: "active";
  address: Address;
  /** The relay contract that pays the recipient and the fee: `contracts.relay` in the relayer's `/v1/details`. */
  processorAddress: Address;
  /** Whether it can register a new wallet's key inside its first withdrawal, so the wallet needs no coins. */
  registers: boolean;
};

/** Where the wallet works: one chain, its Privacy Pools deployment, and the services that serve it. */
export type Network = {
  key: "bsc" | "sepolia";
  id: number;
  name: string;
  /** The coin, as the UI writes it. */
  coin: string;
  /** Free coins, worth nothing. */
  testnet: boolean;
  rpc: string;
  aspUrl: string;
  deployment: Deployment;
  relayer: Relayer;
  /** The free RPC answers for at most 10,000 blocks of logs. */
  logRange: bigint;
  /** What the first deposit form suggests. */
  firstAmount: string;
  /** Download sizes, as the UI writes them (docs/CONTEXT.md, measured 2026-12-20). */
  sizes: { history: string; notes: string; approvals: string };
};

// The Privacy Pools test deployment that the 0xbow testing relayer serves. Every address was read
// back onchain (docs/CONTEXT.md). The SDK's own built-in Sepolia table is a different deployment.
export const SEPOLIA: Network = {
  key: "sepolia",
  id: 11_155_111,
  name: "Sepolia",
  coin: "test ETH",
  testnet: true,
  rpc: "https://ethereum-sepolia-rpc.publicnode.com",
  aspUrl: "https://api-dev.0xbow.io",
  deployment: {
    entrypointAddress: "0x3191ED61Bc961667f368600caf147F08CffA2559",
    poolAddress: "0x4DECEef285a24CA05999870887C895042731D7cB",
    keystoreAddress: "0x5b8883a2F8339560d8ebFeaabf93Ce4e7056c4cA", // public contract address gitleaks:allow
    aspRegistryAddress: "0x836aCbf56832FD11492E4a4ba1BA40F6e361df66",
    relaySwapsAddress: "0x0000000000000000000000000000000000000000",
  },
  relayer: {
    name: "0xbow testing relayer",
    url: "https://relayer-v2-testing-149184580131.us-east1.run.app",
    chainId: 11_155_111,
    chainType: "evm",
    status: "active",
    address: "0x4Ba5fF376865b370790A56276C63e7984DCFf1f7",
    processorAddress: "0x87a5BFbAd7cA6B1FF3d9E631877B5930f17C24B0",
    // These older contracts have no `setAuthPolicyWithSig` and no `registerAndRelay` (read onchain 2026-12-24).
    registers: false,
  },
  logRange: 9_000n,
  firstAmount: "0.001",
  sizes: { history: "about 5 MB", notes: "about 2 MB", approvals: "about 0.7 MB" },
};

// The production deployment and the 0xbow relayer that serves it, read from its `/v1/details` and
// checked onchain 2026-12-21: the relay contract has code and names this entrypoint (docs/CONTEXT.md).
export const BSC: Network = {
  key: "bsc",
  id: 56,
  name: "BNB Chain",
  coin: "BNB",
  testnet: false,
  rpc: "https://bsc-rpc.publicnode.com",
  aspUrl: ASP_URL,
  deployment: BSC_DEPLOYMENT,
  relayer: {
    name: "0xbow relayer",
    url: "https://relayer-v2-prod-149184580131.us-east1.run.app",
    chainId: 56,
    chainType: "evm",
    status: "active",
    address: "0x9e2f1B234953F46c6091636290E9035618EA3C07",
    processorAddress: "0x01a8Fa4dbb60187aD8d3c3d08E7Fb8C14198A461",
    // Both functions are there, and this relayer had used them 12 times (read onchain 2026-12-24).
    registers: true,
  },
  // About 0.45 s a block: 9,000 blocks is about an hour.
  logRange: 9_000n,
  firstAmount: "0.02",
  sizes: { history: "about 1 MB", notes: "about 0.4 MB", approvals: "about 130 KB" },
};

export const NETWORKS = { bsc: BSC, sepolia: SEPOLIA } as const;

/** The pool's own addresses, and the empty one: money sent there would be lost or refused. */
export const isPoolAddress = (network: Pick<Network, "deployment" | "relayer">, address: Address): boolean =>
  [...Object.values(network.deployment), network.relayer.processorAddress, NATIVE].some((one) => isAddressEqual(one, address));
