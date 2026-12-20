import { parseAbi, toHex } from "viem";
import { sepolia } from "viem/chains";
import { requestLog } from "../net/requestLog";
import { createRoutedFetch } from "../net/routedFetch";
import { RoutedHttpClient } from "../net/sdkHttpClient";
import { tunnel } from "../net/tunnel";
import { CryptoService, HttpASPDataProvider, NoteComputationService, PoseidonHashService } from "../sdk";
import { Approvals, rootInSlices } from "./approvals";
import { SEPOLIA_ASP_URL, SEPOLIA_DEPLOYMENT, sepoliaClient } from "./sepolia";

// The list is about 0.7 MB, and the mixnet carries about 12 KB/s on a slow line.
const DOWNLOAD_TIMEOUT_MS = 300_000;

const registry = parseAbi(["function latestASPRoot() view returns (uint256)"]);

const asp = new HttpASPDataProvider({
  aspUrl: SEPOLIA_ASP_URL,
  chainId: sepolia.id,
  entrypointAddress: SEPOLIA_DEPLOYMENT.entrypointAddress,
  httpClient: new RoutedHttpClient(createRoutedFetch(tunnel, requestLog, DOWNLOAD_TIMEOUT_MS), DOWNLOAD_TIMEOUT_MS),
});

export const latestApprovedRoot = () =>
  sepoliaClient.readContract({
    address: SEPOLIA_DEPLOYMENT.aspRegistryAddress,
    abi: registry,
    functionName: "latestASPRoot",
  });

export const sepoliaApprovals = () => {
  const hashing = PoseidonHashService.create();
  return new Approvals({
    chainRoot: latestApprovedRoot,
    download: async () => (await asp.getLeaves()).map(BigInt),
    computeRoot: async (labels) => {
      const hashService = await hashing;
      return rootInSlices(labels, (left, right) => BigInt(hashService.hash([toHex(left), toHex(right)])));
    },
    labelOf: async ({ label }) =>
      BigInt(
        new NoteComputationService({ hashService: await hashing, cryptoService: new CryptoService() }).computeLabelHash(label),
      ),
  });
};
