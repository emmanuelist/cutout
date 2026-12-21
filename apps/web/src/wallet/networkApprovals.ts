import { parseAbi, toHex } from "viem";
import { downloadClient } from "../net/downloads";
import { CryptoService, HttpASPDataProvider, NoteComputationService, PoseidonHashService } from "../sdk";
import { Approvals, rootInSlices } from "./approvals";
import { clientOf } from "./networkClients";
import type { Network } from "./networks";

// The list is about 0.7 MB on Sepolia (130 KB on BNB Chain), and the mixnet carries about 12 KB/s on a slow line.
const DOWNLOAD_TIMEOUT_MS = 300_000;

const registry = parseAbi(["function latestASPRoot() view returns (uint256)"]);

export const latestApprovedRoot = (network: Network) =>
  clientOf(network).readContract({
    address: network.deployment.aspRegistryAddress,
    abi: registry,
    functionName: "latestASPRoot",
  });

export const approvalsOn = (network: Network) => {
  const asp = new HttpASPDataProvider({
    aspUrl: network.aspUrl,
    chainId: network.id,
    entrypointAddress: network.deployment.entrypointAddress,
    httpClient: downloadClient(DOWNLOAD_TIMEOUT_MS),
  });
  const hashing = PoseidonHashService.create();
  return new Approvals({
    chainRoot: () => latestApprovedRoot(network),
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
