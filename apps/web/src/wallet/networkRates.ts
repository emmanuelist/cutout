import { PP_YIELD_TOKEN_ABI } from "../sdk";
import type { OpenWallet } from "./keys";
import { clientOf } from "./networkClients";
import type { Network } from "./networks";
import { Rates, type RatesSaved } from "./rates";

export const ratesOf = (network: Network, { storage }: OpenWallet) => {
  const key = `${network.key}-rates`;
  return new Rates({
    read: () => storage.get<RatesSaved>(key),
    write: (saved) => storage.set(key, saved),
  });
};

/** Reads what a share of every coin is worth, whichever one is about to move: the question must not say which. */
export async function readRates(network: Network, rates: Rates): Promise<void> {
  const shares = network.coins.filter(({ vault }) => vault);
  await Promise.all(
    shares.map(async ({ tokenId }) => {
      rates.learn(tokenId, await clientOf(network).readContract({ address: tokenId, abi: PP_YIELD_TOKEN_ABI, functionName: "exchangeRate" }));
    }),
  );
}
