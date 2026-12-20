import { parseAbi } from "viem";
import { sepolia } from "viem/chains";
import { requestLog } from "../net/requestLog";
import { createRoutedFetch } from "../net/routedFetch";
import { RoutedHttpClient } from "../net/sdkHttpClient";
import { tunnel } from "../net/tunnel";
import { snapshotCache } from "../pool/snapshotCache";
import { HttpASPDataProvider } from "../sdk";
import { SEPOLIA_ASP_URL, SEPOLIA_DEPLOYMENT, sepoliaClient } from "./sepolia";
import type { KeyList } from "./takeBack";

// The keys come inside the pool's whole history, about 5 MB on Sepolia (1 MB on BNB Chain). The
// Nym client cannot unpack compressed answers, and carries about 12 KB/s on a slow line.
const DOWNLOAD_TIMEOUT_MS = 900_000;
const CACHE_KEY = `${String(sepolia.id)}:${SEPOLIA_DEPLOYMENT.entrypointAddress}`;

const registry = parseAbi(["function isKnownRoot(uint256 root) view returns (bool)"]);

const asp = new HttpASPDataProvider({
  aspUrl: SEPOLIA_ASP_URL,
  chainId: sepolia.id,
  entrypointAddress: SEPOLIA_DEPLOYMENT.entrypointAddress,
  httpClient: new RoutedHttpClient(createRoutedFetch(tunnel, requestLog, DOWNLOAD_TIMEOUT_MS), DOWNLOAD_TIMEOUT_MS),
});

/** Public data, the same for everybody, and checked against the chain again before every use. */
export const sepoliaHistory = {
  saved: () => snapshotCache.read(CACHE_KEY),
  download: async () => {
    const snapshot = await asp.getEventSnapshot();
    await snapshotCache.write(CACHE_KEY, snapshot).catch(() => undefined);
    return snapshot;
  },
};

export const sepoliaKeyList: KeyList = {
  saved: async () => (await sepoliaHistory.saved())?.keystoreLeaves,
  download: async () => (await sepoliaHistory.download()).keystoreLeaves,
  isKnownRoot: (root) =>
    sepoliaClient.readContract({
      address: SEPOLIA_DEPLOYMENT.keystoreAddress,
      abi: registry,
      functionName: "isKnownRoot",
      args: [root],
    }),
};
