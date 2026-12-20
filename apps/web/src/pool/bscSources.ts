import { parseAbi } from "viem";
import { bsc } from "viem/chains";
import { ASP_URL, BSC_DEPLOYMENT } from "../bsc";
import { bscClient } from "../chain";
import { requestLog } from "../net/requestLog";
import { createRoutedFetch } from "../net/routedFetch";
import { RoutedHttpClient } from "../net/sdkHttpClient";
import { tunnel } from "../net/tunnel";
import { HttpASPDataProvider } from "../sdk";
import type { PoolSources } from "./poolState";
import { snapshotCache } from "./snapshotCache";
import { buildTrees } from "./trees";

// The snapshot is about 1 MB, and the mixnet carries about 12 KB/s on a slow line.
const DOWNLOAD_TIMEOUT_MS = 300_000;

const isKnownRoot = parseAbi(["function isKnownRoot(uint256 root) view returns (bool)"]);
const blockNumber = parseAbi(["function getBlockNumber() view returns (uint256)"]);

const asp = new HttpASPDataProvider({
  aspUrl: ASP_URL,
  chainId: bsc.id,
  entrypointAddress: BSC_DEPLOYMENT.entrypointAddress,
  httpClient: new RoutedHttpClient(
    createRoutedFetch(tunnel, requestLog, DOWNLOAD_TIMEOUT_MS),
    DOWNLOAD_TIMEOUT_MS,
  ),
});

export const bscSources: PoolSources = {
  key: `${String(bsc.id)}:${BSC_DEPLOYMENT.entrypointAddress}`,
  download: () => asp.getEventSnapshot(),
  build: (snapshot) => buildTrees(snapshot, bsc.id),
  // One request, so both answers and the block number are from the same block.
  check: async ({ state, keystore }) => {
    const [stateKnown, keystoreKnown, block] = await bscClient.multicall({
      allowFailure: false,
      contracts: [
        { address: BSC_DEPLOYMENT.poolAddress, abi: isKnownRoot, functionName: "isKnownRoot", args: [BigInt(state.root)] },
        { address: BSC_DEPLOYMENT.keystoreAddress, abi: isKnownRoot, functionName: "isKnownRoot", args: [BigInt(keystore.root)] },
        { address: bsc.contracts.multicall3.address, abi: blockNumber, functionName: "getBlockNumber" },
      ],
    });
    return { stateKnown, keystoreKnown, block };
  },
  cache: snapshotCache,
};
