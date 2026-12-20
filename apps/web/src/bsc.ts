// Where Privacy Pools lives on BNB Chain. Every address was read back onchain (docs/CONTEXT.md).
export const BSC_DEPLOYMENT = {
  entrypointAddress: "0xca1e072236D231130059eeA6Bfceb7F4e9a1F0C3",
  poolAddress: "0x0Eb42804BF897662aF851370eaeAdcDBEC1b97ed",
  keystoreAddress: "0x6E463391c79b7e1A88eF26E0B023f9A6C9938a71", // public contract address gitleaks:allow
  aspRegistryAddress: "0x259C0BEa1d783c202509BD3b2688d23b8AEf58B0",
  relaySwapsAddress: "0x0000000000000000000000000000000000000000",
} as const;

/** The 0xbow approval service. It also publishes the pool's public history. */
export const ASP_URL = "https://api-v2.0xbow.io";
