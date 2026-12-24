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

/** One kind of money the pool takes. */
export type Coin = {
  /** As the UI writes it. */
  name: string;
  /** How a note in the pool names it. */
  tokenId: Address;
  /** What the first deposit form suggests. */
  firstAmount: string;
  /** What a smaller amount looks like, for the fields that ask for one. */
  example: string;
  /**
   * Set when the pool holds shares in a lending vault, not the coin itself. The router turns one into the
   * other on the way in and out of the pool, and the zap does it for shares that are already out.
   */
  vault?: Vault;
};
/** `shares` is what the shares are called. */
export type Vault = { shares: string; token: Address; router: Address; zap: Address };

/** Where the wallet works: one chain, its Privacy Pools deployment, and the services that serve it. */
export type Network = {
  key: "bsc" | "sepolia";
  id: number;
  name: string;
  /** The chain's own coin, as the UI writes it. It pays the network fees. */
  coin: string;
  /** What the pool takes, the chain's own coin first. */
  coins: readonly [Coin, ...Coin[]];
  /** Free coins, worth nothing. */
  testnet: boolean;
  rpc: string;
  /** A server that keeps events of every age, for a pool whose history 0xbow's service cuts short (D-040). */
  logsRpc?: string;
  aspUrl: string;
  deployment: Deployment;
  relayer: Relayer;
  /** The free RPC answers for at most 10,000 blocks of logs. */
  logRange: bigint;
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
  coins: [{ name: "test ETH", tokenId: NATIVE, firstAmount: "0.001", example: "0.0005" }],
  testnet: true,
  rpc: "https://ethereum-sepolia-rpc.publicnode.com",
  logsRpc: "https://rpc.sepolia.ethpandaops.io",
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
  sizes: { history: "about 5 MB", notes: "about 2 MB", approvals: "about 0.7 MB" },
};

// The pool takes no USDT itself: it holds ppUSDT, 0xbow's shares in USDT lent on Aave. The router
// names this pool, both contracts and this zap, and all four addresses have code (read onchain 2026-12-24).
const USDT = "0x55d398326f99059fF775485246999027B3197955";
const PPUSDT = "0x6C17bE9c864254CA4b2d36223f31AdE94B4d64c2";

// The production deployment and the 0xbow relayer that serves it, read from its `/v1/details` and
// checked onchain 2026-12-21: the relay contract has code and names this entrypoint (docs/CONTEXT.md).
export const BSC: Network = {
  key: "bsc",
  id: 56,
  name: "BNB Chain",
  coin: "BNB",
  coins: [
    { name: "BNB", tokenId: NATIVE, firstAmount: "0.02", example: "0.0005" },
    {
      name: "USDT",
      tokenId: PPUSDT,
      firstAmount: "20",
      example: "5",
      vault: {
        shares: "ppUSDT",
        token: USDT,
        router: "0x9929Ad2Edc2E0B5D59C3f5b2910812D0c8b84E16",
        zap: "0xc0FBB5D5936a6f089C1B30Ff0Fd0BEAd27b9F766",
      },
    },
  ],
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
  sizes: { history: "about 1 MB", notes: "about 0.4 MB", approvals: "about 130 KB" },
};

export const NETWORKS = { bsc: BSC, sepolia: SEPOLIA } as const;

/** The pool's own addresses, its coins' contracts, and the empty one: money sent there would be lost or refused. */
export const isPoolAddress = ({ deployment, relayer, coins }: Pick<Network, "deployment" | "relayer" | "coins">, address: Address): boolean =>
  [
    ...Object.values(deployment),
    relayer.processorAddress,
    ...coins.flatMap(({ tokenId, vault }) => (vault ? [tokenId, vault.token, vault.router, vault.zap] : [tokenId])),
  ].some((one) => isAddressEqual(one, address));
